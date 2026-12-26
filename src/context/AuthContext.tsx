import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, UserRole } from '../types';
import { auth, db } from '../services/firebase';
import { terminate, clearIndexedDbPersistence } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { Timestamp } from 'firebase/firestore';
import { userRepository } from '../repositories/userRepository';
import { dbConnectionManager } from '../services/databaseConnectionManager';
import { disablePushForThisDevice } from '../services/pushService';

interface AuthContextType {
    user: User | null;
    loading: boolean;
    isAdmin: boolean;
    isOfficer: boolean;
    signOut: () => Promise<void>;
    refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * SECURITY: roles are never granted from the client.
 * - A missing profile is always created as STUDENT (Firestore rules enforce this too).
 * - CLUB_OFFICER is granted only by an administrator approving a request (adminService).
 * - ADMINISTRATOR is granted only out-of-band (Firebase console / Admin SDK script).
 */
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);

    const fetchAndSetUser = async (firebaseUser: any) => {
        if (firebaseUser) {
            try {
                let userData = await userRepository.getUserById(firebaseUser.uid);
                // A brand-new account: the sign-up page is still saving the real profile, so wait for it
                // instead of creating a default one (which would also lock in the wrong name).
                const createdMs = Date.parse(firebaseUser.metadata?.creationTime || '') || 0;
                if (!userData && (sessionStorage.getItem('cc_signup_in_progress') === '1' || Date.now() - createdMs < 2 * 60_000)) {
                    for (let i = 0; i < 10 && !userData; i++) {
                        await new Promise((r) => setTimeout(r, 700));
                        userData = await userRepository.getUserById(firebaseUser.uid);
                    }
                }
                if (!userData) {
                    console.log('User document not found in Firestore. Creating default profile for UID:', firebaseUser.uid);
                    const nameParts = firebaseUser.displayName ? firebaseUser.displayName.split(' ') : [];
                    const firstName = nameParts[0] || firebaseUser.email?.split('@')[0] || 'User';
                    const lastName = nameParts.slice(1).join(' ') || 'Student';

                    userData = {
                        userId: firebaseUser.uid,
                        email: firebaseUser.email || '',
                        passwordHash: 'FIREBASE_AUTH',
                        role: UserRole.STUDENT,
                        profile: {
                            firstName,
                            lastName,
                            email: firebaseUser.email || '',
                            collegeId: 'AUTO-GEN',
                            branch: 'General',
                        },
                        preferences: {
                            emailNotifications: true,
                            pushNotifications: true,
                            eventReminders: true,
                            clubAnnouncements: true,
                        },
                        createdAt: Timestamp.now(),
                        lastLogin: Timestamp.now(),
                    };
                    await userRepository.createUser(userData);
                }

                if ((userData as any).disabled) {
                    // Disabled by an administrator
                    await auth.signOut();
                    dbConnectionManager.setActiveRole(null);
                    setUser(null);
                    alert('This account has been disabled. Please contact the ClubConnect administrator.');
                    return;
                }

                {
                    // Update lastLogin timestamp
                    const currentNow = Timestamp.now();
                    userRepository.updateUser(userData.userId, { lastLogin: currentNow }).catch(e => {
                        console.error('Error updating last login timestamp:', e);
                    });
                    userData.lastLogin = currentNow;

                    // Normalize legacy role spellings in memory only (no write)
                    if ((userData.role as any) === 'Admin' || (userData.role as any) === 'admin') {
                        userData.role = UserRole.ADMINISTRATOR;
                    }

                    setUser(userData);
                    dbConnectionManager.setActiveRole(userData.role);
                }
            } catch (error) {
                console.error('Error fetching user data:', error);
                dbConnectionManager.setActiveRole(null);
                setUser(null);
            }
        } else {
            dbConnectionManager.setActiveRole(null);
            setUser(null);
        }
    };

    useEffect(() => {
        const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
            setLoading(true);
            await fetchAndSetUser(firebaseUser);
            setLoading(false);
        });

        return unsubscribe;
    }, []);

    const signOut = async () => {
        if (auth.currentUser) {
            await disablePushForThisDevice(auth.currentUser.uid).catch(() => undefined);
        }
        await auth.signOut();
        dbConnectionManager.setActiveRole(null);
        setUser(null);
        // Shared campus computers: wipe this browser's offline copy of the data so the next person
        // can't see the previous user's cached chats, notifications or records. Needs a fresh page.
        try {
            await terminate(db);
            await clearIndexedDbPersistence(db);
        } catch (e) {
            console.warn('Could not clear offline cache:', e);
        }
        ['cc_catalog_v1', 'officerClubs', 'officerUpcomingEvents', 'officerCompletedEvents', 'officerNewMembersThisWeek',
            'officerEngagementRate', 'officerRecentActivities', 'clubSettings'].forEach((k) => {
            try { localStorage.removeItem(k); } catch { /* ignore */ }
        });
        // Half-filled forms are personal too.
        try { Object.keys(localStorage).filter((k) => k.startsWith('cc_form_draft_')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
        // Forget any "return to" page from this session, then reload.
        try { window.history.replaceState(null, '', '/login'); } catch { /* ignore */ }
        window.location.replace('/login');
    };

    const refreshUser = async () => {
        await fetchAndSetUser(auth.currentUser);
    };

    const isAdmin = user?.role === UserRole.ADMINISTRATOR;
    const isOfficer = user?.role === UserRole.CLUB_OFFICER || isAdmin;

    return (
        <AuthContext.Provider value={{ user, loading, isAdmin, isOfficer, signOut, refreshUser }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
