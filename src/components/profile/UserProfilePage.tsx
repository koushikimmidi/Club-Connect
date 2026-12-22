import React, { useState, useEffect } from 'react';
import {
    Typography,
    Box,
    Switch,
    Stack,
    Divider,
    Button,
    IconButton,
    InputAdornment,
    Select,
    MenuItem,
    FormControl,
    InputLabel,
    CircularProgress,
    Avatar,
    Tabs,
    Tab
} from '@mui/material';
import {
    Notifications,
    Save,
    CameraAlt,
    Visibility,
    VisibilityOff,
    Lock,
    Shield,
    Person,
    Key,
    AccessTime,
    CalendarToday,
} from '@mui/icons-material';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword as firebaseUpdatePassword, updateProfile } from 'firebase/auth';
import { GlassCard, GradientButton, StyledInput } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ClubSettings } from '../officer/ClubSettings';
import { useSearchParams } from 'react-router-dom';
type SettingsTab = 'personal' | 'club' | 'app' | 'health' | 'activity';
const SettingsPanel = React.lazy(() => import('../admin/SettingsPanel').then((m) => ({ default: m.SettingsPanel })));
const SystemHealthPanel = React.lazy(() => import('../admin/SystemHealthPanel').then((m) => ({ default: m.SystemHealthPanel })));
const ActivityLogPanel = React.lazy(() => import('../admin/ActivityLogPanel').then((m) => ({ default: m.ActivityLogPanel })));
import { UserRole } from '../../types';
import { userRepository } from '../../repositories/userRepository';
import { auth } from '../../services/firebase';
import { uploadImage } from '../../services/uploadService';
import { useDarkMode } from '../shared/ThemeSync';

import { PageLoader } from '../shared/PageLoader';
export const UserProfilePage: React.FC = () => {
    const { user, refreshUser } = useAuth();
    const { showToast } = useToast();

    // Profile state
    const [fullName, setFullName] = useState('');
    const [collegeId, setCollegeId] = useState('');
    const [branch, setBranch] = useState('');
    const [phoneNumber, setPhoneNumber] = useState('');
    const [bio, setBio] = useState('');

    // Security state
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showNewPassword, setShowNewPassword] = useState(false);

    // Loader states
    const [savingProfile, setSavingProfile] = useState(false);
    const [changingPassword, setChangingPassword] = useState(false);
    // Club managers and admins are students too: Personal settings + Club settings.
    const [searchParams, setSearchParams] = useSearchParams();
    const tabParam = searchParams.get('tab');
    const settingsTab = (['club', 'app', 'health', 'activity'].includes(tabParam || '') ? tabParam : 'personal') as SettingsTab;
    const setSettingsTab = (v: SettingsTab) => setSearchParams(v === 'personal' ? {} : { tab: v }, { replace: true });
    const [isDark, setDark] = useDarkMode();
    const [uploadingAvatar, setUploadingAvatar] = useState(false);

    // Sync profile state with user from context
    useEffect(() => {
        if (user) {
            const first = user.profile?.firstName || '';
            const last = user.profile?.lastName || '';
            setFullName(`${first} ${last}`.trim());
            setCollegeId(user.profile?.collegeId || '');
            setBranch(user.profile?.branch || user.profile?.major || '');
            setPhoneNumber(user.profile?.phoneNumber || '');
            setBio(user.profile?.bio || '');
        }
    }, [user]);

    if (!user) return null;

    const isStaff = user.role === UserRole.CLUB_OFFICER || user.role === UserRole.ADMINISTRATOR;
    const isAdminUser = user.role === UserRole.ADMINISTRATOR;
    const staffTabs = isStaff ? (
        <Tabs
            value={isAdminUser || !['app', 'health', 'activity'].includes(settingsTab) ? settingsTab : 'personal'}
            onChange={(_, v) => setSettingsTab(v)}
            variant="scrollable"
            allowScrollButtonsMobile
            sx={{ mb: 3, '& .MuiTab-root': { fontWeight: 600, textTransform: 'none', fontSize: '0.95rem' } }}
        >
            <Tab value="personal" label="Personal settings" />
            {!isAdminUser && <Tab value="club" label="Club settings" />}
            {isAdminUser && <Tab value="app" label="App settings" />}
            {isAdminUser && <Tab value="health" label="System health" />}
            {isAdminUser && <Tab value="activity" label="Activity log" />}
        </Tabs>
    ) : null;
    if (isStaff && settingsTab !== 'personal' && (isAdminUser ? settingsTab !== 'club' : settingsTab === 'club')) {
        return (
            <Box>
                <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
                    <Typography variant="h3" sx={{ fontWeight: 600, mb: 1 }}>Settings</Typography>
                    {staffTabs}
                </Box>
                {settingsTab === 'club' && <ClubSettings />}
                {settingsTab !== 'club' && (
                    <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
                        <React.Suspense fallback={<PageLoader inline minHeight={240} />}>
                            {settingsTab === 'app' && <SettingsPanel />}
                            {settingsTab === 'health' && <SystemHealthPanel />}
                            {settingsTab === 'activity' && <ActivityLogPanel />}
                        </React.Suspense>
                    </Box>
                )}
            </Box>
        );
    }

    const handleProfileSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        // Name and college ID are set at sign-up and cannot be changed (also enforced by Firestore rules).
        if (!branch && user.role !== UserRole.ADMINISTRATOR) {
            showToast('Branch/Department is required', 'error');
            return;
        }

        try {
            setSavingProfile(true);
            const updatedProfile = {
                ...user.profile,
                branch,
                major: branch, // sync major for backward compatibility
                phoneNumber: phoneNumber.trim(),
                bio: bio.trim()
            };

            await userRepository.updateUser(user.userId, { profile: updatedProfile });
            await refreshUser();
            showToast('Profile information saved successfully', 'success');
        } catch (err: any) {
            console.error('Error saving profile:', err);
            showToast(err.message || 'Failed to update profile information', 'error');
        } finally {
            setSavingProfile(false);
        }
    };

    const handlePasswordChange = async (e: React.FormEvent) => {
        e.preventDefault();

        if (newPassword !== confirmPassword) {
            showToast('New passwords do not match', 'error');
            return;
        }

        if (newPassword.length < 8) {
            showToast('Password must be at least 8 characters', 'error');
            return;
        }

        try {
            setChangingPassword(true);
            const currentUser = auth.currentUser;
            if (!currentUser || !currentUser.email) {
                showToast('Current authenticated user session not found', 'error');
                return;
            }

            // Reauthenticate
            const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
            await reauthenticateWithCredential(currentUser, credential);

            // Update password
            await firebaseUpdatePassword(currentUser, newPassword);

            showToast('Password updated successfully', 'success');
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
        } catch (err: any) {
            console.error('Error changing password:', err);
            let errMsg = 'Failed to change password';
            if (err.code === 'auth/wrong-password') {
                errMsg = 'Incorrect current password';
            } else if (err.code === 'auth/requires-recent-login') {
                errMsg = 'Please log out and log back in to perform this action';
            } else if (err.message) {
                errMsg = err.message;
            }
            showToast(errMsg, 'error');
        } finally {
            setChangingPassword(false);
        }
    };

    const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            showToast('Please select an image file', 'error');
            return;
        }

        try {
            setUploadingAvatar(true);
            const { url: downloadURL } = await uploadImage(file, `users/${user.userId}`, { maxDimension: 512 });

            await userRepository.updateUser(user.userId, { 
                photoURL: downloadURL,
                profile: {
                    ...user.profile,
                    photoUrl: downloadURL
                }
            });

            if (auth.currentUser) {
                try {
                    await updateProfile(auth.currentUser, { photoURL: downloadURL });
                } catch (e) {
                    console.error('Auth profile update error:', e);
                }
            }

            await refreshUser();
            showToast('Profile photo updated successfully', 'success');
        } catch (err: any) {
            console.error('Error uploading avatar:', err);
            showToast(err.message || 'Failed to upload photo', 'error');
        } finally {
            setUploadingAvatar(false);
        }
    };

    const handleNotificationToggle = async (settingKey: string, newValue: boolean) => {
        try {
            const updatedPrefs = {
                ...user.preferences,
                [settingKey]: newValue
            };
            await userRepository.updateUser(user.userId, { preferences: updatedPrefs });
            await refreshUser();
            showToast('Notification preference updated successfully', 'success');
        } catch (err: any) {
            console.error('Error updating notification prefs:', err);
            showToast(err.message || 'Failed to update preferences', 'error');
        }
    };

    const handlePrivacyToggle = async (settingKey: string, newValue: boolean) => {
        try {
            const updatedPrivacy = {
                showProfileInLeaderboard: user.privacySettings?.showProfileInLeaderboard ?? true,
                showBadgesPublicly: user.privacySettings?.showBadgesPublicly ?? true,
                showEventParticipation: user.privacySettings?.showEventParticipation ?? true,
                ...(user.privacySettings || {}),
                [settingKey]: newValue
            };
            await userRepository.updateUser(user.userId, { privacySettings: updatedPrivacy } as any);
            await refreshUser();
            showToast('Privacy setting updated successfully', 'success');
        } catch (err: any) {
            console.error('Error updating privacy settings:', err);
            showToast(err.message || 'Failed to update privacy settings', 'error');
        }
    };

    const photo = user.photoURL || user.profile?.photoUrl || '';
    const initials = `${user.profile?.firstName?.[0] || ''}${user.profile?.lastName?.[0] || ''}`.toUpperCase() || '?';

    return (
        <Box sx={{ maxWidth: 800, mx: 'auto', py: 2 }}>
            <Box sx={{ mb: 4 }}>
                <Typography variant="h3" sx={{ fontWeight: 600, mb: 1 }}>Settings</Typography>
                {staffTabs}
            </Box>

            <Stack spacing={4}>
                {/* Profile Section */}
                <GlassCard>
                    <Typography variant="h5" sx={{ fontWeight: 600, mb: 4, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Person sx={{ color: 'var(--accent-text)' }} />
                        Profile Information
                    </Typography>

                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', mb: 4 }}>
                        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                            <Avatar
                                src={photo || undefined}
                                alt={`${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`}
                                sx={{
                                    width: 100,
                                    height: 100,
                                    mb: 1.5,
                                    border: '1px solid var(--line-strong)',
                                    bgcolor: 'var(--coral)',
                                    color: 'var(--ink)',
                                    fontFamily: 'var(--font-display)',
                                    fontWeight: 600,
                                    fontSize: '2rem',
                                }}
                            >
                                {!photo && initials}
                            </Avatar>
                            <input
                                type="file"
                                id="avatarInput"
                                accept="image/*"
                                style={{ display: 'none' }}
                                onChange={handleAvatarChange}
                            />
                            <Button
                                variant="outlined"
                                size="small"
                                startIcon={uploadingAvatar ? <CircularProgress size={14} /> : <CameraAlt />}
                                onClick={() => document.getElementById('avatarInput')?.click()}
                                disabled={uploadingAvatar}
                                sx={{
                                    borderColor: 'var(--border-light)',
                                    color: 'var(--text-secondary)',
                                    borderRadius: '8px',
                                    textTransform: 'none',
                                    fontSize: '0.82rem',
                                    fontWeight: 600,
                                    '&:hover': {
                                        borderColor: 'var(--primary)',
                                        color: 'var(--accent-text)',
                                        background: 'rgba(163, 19, 63,0.04)',
                                    }
                                }}
                            >
                                {uploadingAvatar ? 'Uploading...' : photo ? 'Change Photo' : 'Add Photo'}
                            </Button>
                        </Box>

                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                            <Typography variant="h5" sx={{ fontWeight: 600 }}>
                                {user.profile?.firstName || ''} {user.profile?.lastName || ''}
                            </Typography>
                            {user.profile?.collegeId && (
                                <Typography variant="body2" sx={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                                    ID: {user.profile.collegeId}
                                </Typography>
                            )}
                            <Typography variant="body1" sx={{ color: 'var(--accent-gold)', fontWeight: 600 }}>
                                {user.role === UserRole.ADMINISTRATOR
                                    ? `Faculty administrator${user.profile?.branch ? ` · ${user.profile.branch}` : ''}`
                                    : user.profile?.branch || user.profile?.major ? `${user.profile.branch || user.profile.major}` : 'Branch not specified'}
                            </Typography>
                            <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
                                {user.email}
                            </Typography>

                            {/* Account Activity Timestamps */}
                            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mt: 1 }}>
                                {user.createdAt && (
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, fontSize: '0.75rem', color: 'var(--text-muted)', bgcolor: 'rgba(0,0,0,0.03)', px: 1.2, py: 0.4, borderRadius: '6px' }}>
                                        <CalendarToday sx={{ fontSize: '0.85rem', color: 'var(--accent-text)' }} />
                                        <span>Joined: {user.createdAt.toDate ? user.createdAt.toDate().toLocaleDateString() : new Date(user.createdAt as any).toLocaleDateString()}</span>
                                    </Box>
                                )}
                                {user.lastLogin && (
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, fontSize: '0.75rem', color: 'var(--text-muted)', bgcolor: 'rgba(0,0,0,0.03)', px: 1.2, py: 0.4, borderRadius: '6px' }}>
                                        <AccessTime sx={{ fontSize: '0.85rem', color: '#2F7A52' }} />
                                        <span>Last Signed In: {user.lastLogin.toDate ? user.lastLogin.toDate().toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : new Date(user.lastLogin as any).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                                    </Box>
                                )}
                            </Box>
                        </Box>
                    </Box>

                    <form onSubmit={handleProfileSubmit}>
                        <Stack spacing={3}>
                            <StyledInput
                                label="Full Name"
                                fullWidth
                                disabled
                                value={fullName}
                                helperText="Set at sign-up. Ask an admin if it needs correcting."
                            />

                            <StyledInput
                                label="Email Address"
                                fullWidth
                                disabled
                                value={user.email}
                            />

                            {user.role !== UserRole.ADMINISTRATOR && (
                            <StyledInput
                                label="Student College ID"
                                fullWidth
                                disabled
                                value={collegeId}
                                helperText="Set at sign-up and can't be changed."
                            />
                            )}

                            {user.role === UserRole.ADMINISTRATOR ? (
                            <StyledInput
                                label="Department (optional)"
                                fullWidth
                                value={branch}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBranch(e.target.value.slice(0, 80))}
                                placeholder="e.g. Student Affairs"
                            />
                            ) : (
                            <FormControl fullWidth>
                                <InputLabel id="branch-select-label" sx={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Branch/Department</InputLabel>
                                <Select
                                    labelId="branch-select-label"
                                    value={branch}
                                    onChange={e => setBranch(e.target.value)}
                                    label="Branch/Department"
                                    required
                                    sx={{
                                        backgroundColor: 'var(--bg-card)',
                                        borderRadius: '8px',
                                        color: 'var(--text-main)',
                                        fontSize: '0.9rem',
                                        '& .MuiOutlinedInput-notchedOutline': {
                                            borderColor: 'var(--border-light)',
                                        },
                                        '&:hover .MuiOutlinedInput-notchedOutline': {
                                            borderColor: 'var(--text-dim)',
                                        },
                                        '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                                            borderColor: 'var(--primary)',
                                            borderWidth: '2px',
                                        }
                                    }}
                                >
                                    <MenuItem value="">Select Branch</MenuItem>
                                    <MenuItem value="Computer Science">Computer Science</MenuItem>
                                    <MenuItem value="Electrical Engineering">Electrical Engineering</MenuItem>
                                    <MenuItem value="Mechanical Engineering">Mechanical Engineering</MenuItem>
                                    <MenuItem value="Business Administration">Business Administration</MenuItem>
                                    <MenuItem value="Civil Engineering">Civil Engineering</MenuItem>
                                    <MenuItem value="Other">Other</MenuItem>
                                </Select>
                            </FormControl>
                            )}

                            <StyledInput
                                label="Phone Number"
                                fullWidth
                                value={phoneNumber}
                                onChange={e => setPhoneNumber(e.target.value)}
                                placeholder="+1 (555) 000-0000"
                            />

                            <StyledInput
                                label="Bio"
                                placeholder="Tell us about yourself"
                                multiline
                                rows={4}
                                fullWidth
                                value={bio}
                                onChange={e => setBio(e.target.value)}
                            />

                            <Box>
                                <GradientButton
                                    type="submit"
                                    disabled={savingProfile}
                                    startIcon={savingProfile ? <CircularProgress size={18} color="inherit" /> : <Save />}
                                >
                                    Save Changes
                                </GradientButton>
                            </Box>
                        </Stack>
                    </form>
                </GlassCard>

                {/* Account Security */}
                <GlassCard>
                    <Typography variant="h5" sx={{ fontWeight: 600, mb: 4, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Lock sx={{ color: 'var(--accent-text)' }} />
                        Account Security
                    </Typography>

                    <form onSubmit={handlePasswordChange}>
                        <Stack spacing={3}>
                            <StyledInput
                                label="Current Password"
                                type="password"
                                required
                                fullWidth
                                value={currentPassword}
                                onChange={e => setCurrentPassword(e.target.value)}
                            />

                            <StyledInput
                                label="New Password"
                                type={showNewPassword ? 'text' : 'password'}
                                required
                                fullWidth
                                value={newPassword}
                                onChange={e => setNewPassword(e.target.value)}
                                inputProps={{ minLength: 8 }}
                                helperText="Password must be at least 8 characters"
                                InputProps={{
                                    endAdornment: (
                                        <InputAdornment position="end">
                                            <IconButton onClick={() => setShowNewPassword(!showNewPassword)} edge="end">
                                                {showNewPassword ? <VisibilityOff /> : <Visibility />}
                                            </IconButton>
                                        </InputAdornment>
                                    )
                                }}
                            />

                            <StyledInput
                                label="Confirm New Password"
                                type="password"
                                required
                                fullWidth
                                value={confirmPassword}
                                onChange={e => setConfirmPassword(e.target.value)}
                                inputProps={{ minLength: 8 }}
                            />

                            <Box>
                                <GradientButton
                                    type="submit"
                                    disabled={changingPassword}
                                    startIcon={changingPassword ? <CircularProgress size={18} color="inherit" /> : <Key />}
                                >
                                    Change Password
                                </GradientButton>
                            </Box>
                        </Stack>
                    </form>
                </GlassCard>

                {/* Appearance */}
                <GlassCard>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
                        <Box>
                            <Typography variant="h5" sx={{ fontWeight: 600 }}>Appearance</Typography>
                            <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>Dark mode for the whole site. Saved to your account, so it follows you to other devices.</Typography>
                        </Box>
                        <Switch checked={isDark} onChange={(e) => setDark(e.target.checked)} inputProps={{ 'aria-label': 'Dark mode' }} />
                    </Box>
                </GlassCard>

                {/* Notification Preferences */}
                <GlassCard>
                    <Typography variant="h5" sx={{ fontWeight: 600, mb: 3, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Notifications sx={{ color: 'var(--accent-text)' }} />
                        Notification Preferences
                    </Typography>

                    <Typography variant="body2" sx={{ color: 'var(--text-muted)', mb: 1 }}>
                        Switched-off notifications won't appear in your notifications, on your phone, or in your email.
                    </Typography>
                    <Stack divider={<Divider sx={{ borderColor: 'var(--border-light)' }} />} spacing={1}>
                        {((user.role === UserRole.ADMINISTRATOR ? [
                            ['adminVenueRequests', 'Venue requests', 'When a club or student asks to book a venue', true],
                            ['clubAnnouncements', 'Club activity', 'When clubs create events or post announcements', true],
                            ['pushNotifications', 'Phone notifications', 'Allow pop-up notifications on this device (also turn them on in your browser)', true],
                        ] : user.role === UserRole.CLUB_OFFICER ? [
                            ['managerApprovals', 'Approval requests', 'When your officers submit an event, engagement or venue for approval, and the decisions on yours', true],
                            ['managerVenue', 'Venue decisions', 'When the admin approves or declines your venue requests', true],
                            ['managerMembers', 'New members', 'When a student joins your club', true],
                            ['pushNotifications', 'Phone notifications', 'Allow pop-up notifications on this device (also turn them on in your browser)', true],
                            ['emailNotifications', 'Email', 'Approval-request and venue-decision emails', true],
                        ] : [
                            ['eventReminders', 'Event reminders', 'A day and an hour before events you registered for', true],
                            ['clubAnnouncements', 'Club announcements', 'New events and announcements from your clubs', true],
                            ['certificateIssued', 'Certificate issued', 'When a certificate for an event you attended is ready', true],
                            ['badgeEarned', 'Badge earned', 'When you earn a new badge', true],
                            ['pushNotifications', 'Phone notifications', 'Allow pop-up notifications on this device (also turn them on in your browser)', true],
                            ['emailNotifications', 'Email', 'Reminder and certificate emails', true],
                        ]) as [string, string, string, boolean][]).map(([key, label, hint, def]) => (
                            <Box key={key} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.5, gap: 2 }}>
                                <Box>
                                    <Typography sx={{ fontWeight: 600 }}>{label}</Typography>
                                    <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>{hint}</Typography>
                                </Box>
                                <Switch
                                    checked={(user.preferences as any)?.[key] ?? def}
                                    onChange={e => handleNotificationToggle(key, e.target.checked)}
                                    color="primary"
                                    inputProps={{ 'aria-label': label }}
                                />
                            </Box>
                        ))}
                    </Stack>
                </GlassCard>

                {/* Privacy Settings */}
                <GlassCard>
                    <Typography variant="h5" sx={{ fontWeight: 600, mb: 3, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Shield sx={{ color: 'var(--accent-text)' }} />
                        Privacy Settings
                    </Typography>

                    {user.role === UserRole.ADMINISTRATOR || user.role === UserRole.CLUB_OFFICER ? (
                    <Stack divider={<Divider sx={{ borderColor: 'var(--border-light)' }} />} spacing={1}>
                        {((user.role === UserRole.ADMINISTRATOR ? [
                            ['allowManagerMessages', 'Club managers can message me', 'Club managers see you in their Direct Chat list', true],
                            ['allowStudentMessages', 'Students can message me directly', 'When on, students see you in their Direct Chat list. You can always message any student.', false],
                        ] : [
                            ['showOnClubPage', 'Show me on my club\'s page', 'Listed under Executive Officers on the club page students see', true],
                            ['showPhotoToStudents', 'Show my photo to students', 'When off, students see your initials instead of your photo', true],
                            ['allowStudentMessages', 'Students can message me directly', 'When off, students no longer see you in their Direct Chat list (people already talking to you still can). You can always message your members.', true],
                        ]) as [string, string, string, boolean][]).map(([key, label, hint, def]) => (
                            <Box key={key} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.5, gap: 2 }}>
                                <Box>
                                    <Typography sx={{ fontWeight: 600 }}>{label}</Typography>
                                    <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>{hint}</Typography>
                                </Box>
                                <Switch
                                    checked={(user.privacySettings as any)?.[key] ?? def}
                                    onChange={e => handlePrivacyToggle(key, e.target.checked)}
                                    color="primary"
                                    inputProps={{ 'aria-label': label }}
                                />
                            </Box>
                        ))}
                    </Stack>
                    ) : (
                    <Stack divider={<Divider sx={{ borderColor: 'var(--border-light)' }} />} spacing={1}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.5 }}>
                            <Box>
                                <Typography sx={{ fontWeight: 600 }}>Show Profile in Leaderboard</Typography>
                                <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>When off, you appear as "Anonymous student" with no photo</Typography>
                            </Box>
                            <Switch
                                checked={user.privacySettings?.showProfileInLeaderboard ?? true}
                                onChange={e => handlePrivacyToggle('showProfileInLeaderboard', e.target.checked)}
                                color="primary"
                            />
                        </Box>

                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.5 }}>
                            <Box>
                                <Typography sx={{ fontWeight: 600 }}>Show Badges Publicly</Typography>
                                <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>Show how many badges you have on the leaderboard</Typography>
                            </Box>
                            <Switch
                                checked={user.privacySettings?.showBadgesPublicly ?? true}
                                onChange={e => handlePrivacyToggle('showBadgesPublicly', e.target.checked)}
                                color="primary"
                            />
                        </Box>

                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.5 }}>
                            <Box>
                                <Typography sx={{ fontWeight: 600 }}>Show Event Participation</Typography>
                                <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>Show how many events you've attended on the leaderboard</Typography>
                            </Box>
                            <Switch
                                checked={user.privacySettings?.showEventParticipation ?? true}
                                onChange={e => handlePrivacyToggle('showEventParticipation', e.target.checked)}
                                color="primary"
                            />
                        </Box>
                    </Stack>
                    )}
                </GlassCard>
            </Stack>
        </Box>
    );
};
