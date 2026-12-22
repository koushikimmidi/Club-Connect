import React, { useState } from 'react';
import { Typography, Link, MenuItem, Grid, Alert, Avatar, Button } from '@mui/material';
import { GradientButton, StyledInput } from '../shared/DesignSystem';
import { PasswordField } from '../shared/PasswordField';
import { CLUB_CATEGORIES } from '../../utils/clubCategories';
import { AuthShell } from './AuthShell';
import { auth } from '../../services/firebase';
import { uploadImage } from '../../services/uploadService';
import { ensureStudentQrToken } from '../../services/checkInService';
import { createUserWithEmailAndPassword, updateProfile, sendEmailVerification } from 'firebase/auth';
import { isAllowedCampusEmail, campusEmailHint } from '../../utils/authConfig';
import { userRepository } from '../../repositories/userRepository';
import { clubOfficerRequestRepository } from '../../repositories/clubOfficerRequestRepository';
import { UserRole, User, RequestStatus } from '../../types';
import { useNavigate } from 'react-router-dom';
import { Timestamp } from 'firebase/firestore';
import { formatAuthError } from '../../utils/authUtils';
import { useAuth } from '../../context/AuthContext';

/**
 * Sign-up. `/register` is for students only. Club officers apply at `/register/clubofficer` (not linked from the
 * student page on purpose, to keep casual requests away from admins): it creates a normal student account plus a
 * pending request that an admin approves.
 */
export const RegisterPage: React.FC<{ mode?: 'student' | 'officer' }> = ({ mode = 'student' }) => {
    const { refreshUser } = useAuth();
    const [formData, setFormData] = useState({
        firstName: '',
        lastName: '',
        email: '',
        password: '',
        confirmPassword: '',
        clubName: '',
        clubType: '',
        collegeId: '',
        branch: '',
        phoneNumber: '',
        bio: '',
    });
    const [profilePhoto, setProfilePhoto] = useState<File | null>(null);
    const [photoPreview, setPhotoPreview] = useState<string | null>(null);
    const [successMsg, setSuccessMsg] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [loadingStep, setLoadingStep] = useState('');
    const navigate = useNavigate();

    const isOfficerApplicant = mode === 'officer';

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setLoadingStep('Creating credentials...');
        setError('');
        setSuccessMsg('');

        // Form validation
        if (!isAllowedCampusEmail(formData.email)) {
            setError(campusEmailHint() || 'Please use your college email address.');
            setLoading(false);
            return;
        }
        if (!formData.collegeId.trim()) {
            setError('Student College ID is required');
            setLoading(false);
            return;
        }
        if (!formData.branch) {
            setError('Branch/Department is required');
            setLoading(false);
            return;
        }
        if (formData.password.length < 6) {
            setError('Password must be at least 6 characters.');
            setLoading(false);
            return;
        }
        if (formData.password !== formData.confirmPassword) {
            setError('The two passwords do not match.');
            setLoading(false);
            return;
        }
        if (isOfficerApplicant && (!formData.clubName.trim() || !formData.clubType)) {
            setError('Enter the club name and choose the type of club.');
            setLoading(false);
            return;
        }

        // Keep the sign-up page open until the profile is saved (see PublicRoute / AuthContext).
        sessionStorage.setItem('cc_signup_in_progress', '1');
        try {
            const { user } = await createUserWithEmailAndPassword(auth, formData.email.trim().toLowerCase(), formData.password);

            // Send the verification email right away (free, sent by Firebase Auth)
            sendEmailVerification(user).catch((verifyErr) => {
                console.error('Failed to send verification email:', verifyErr);
            });

            let photoURL = '';
            if (profilePhoto) {
                setLoadingStep('Uploading profile photo...');
                try {
                    // Race the upload against a 15 second timeout so sign-up never hangs
                    const uploaded = await Promise.race([
                        uploadImage(profilePhoto, `users/${user.uid}`, { maxDimension: 512 }),
                        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Upload timeout')), 15000))
                    ]);
                    photoURL = uploaded.url;
                } catch (storageErr: any) {
                    console.error('Error uploading profile photo:', storageErr);
                    // Do not block sign-up; continue with empty photoURL
                }
            }

            if (photoURL) {
                setLoadingStep('Setting up profile photo...');
                try {
                    await Promise.race([
                        updateProfile(user, { photoURL }),
                        new Promise((_, reject) => setTimeout(() => reject(new Error('Auth profile update timeout')), 4000))
                    ]);
                } catch (authErr) {
                    console.error('Error updating auth profile photoURL:', authErr);
                }
            }

            setLoadingStep('Saving profile to database...');
            const newUser: User = {
                userId: user.uid,
                email: formData.email.trim().toLowerCase(),
                passwordHash: 'FIREBASE_AUTH',
                role: UserRole.STUDENT,
                profile: {
                    firstName: formData.firstName.trim(),
                    lastName: formData.lastName.trim(),
                    email: formData.email.trim().toLowerCase(),
                    collegeId: formData.collegeId.trim(),
                    branch: formData.branch,
                    major: formData.branch, // Map to major for backward compatibility
                    phoneNumber: formData.phoneNumber.trim(),
                    bio: formData.bio.trim(),
                    photoUrl: photoURL || '',
                },
                preferences: {
                    emailNotifications: true,
                    pushNotifications: true,
                    eventReminders: true,
                    clubAnnouncements: true
                },
                privacySettings: {
                    showProfileInLeaderboard: true,
                    showBadgesPublicly: true,
                    showEventParticipation: true
                },
                createdAt: Timestamp.now(),
                lastLogin: Timestamp.now(),
                photoURL: photoURL || ''
            };

            // Race the Firestore write against a 6 seconds timeout to prevent hanging offline
            await Promise.race([
                userRepository.createUser(newUser),
                new Promise((_, reject) => setTimeout(() => reject(new Error('Database write timeout')), 6000))
            ]);

            // Permanent attendance QR for this account (retried on the dashboard if this fails)
            ensureStudentQrToken(user.uid).catch((qrErr) => console.error('QR setup will retry later:', qrErr));

            setLoadingStep('Syncing session...');
            await refreshUser();

            setLoadingStep('Redirecting...');

            // If student applied for Club Officer, create a pending request
            if (isOfficerApplicant) {
                await clubOfficerRequestRepository.createRequest({
                    studentId: user.uid,
                    studentName: `${formData.firstName} ${formData.lastName}`,
                    email: formData.email.trim().toLowerCase(),
                    clubName: formData.clubName.trim(),
                    clubType: formData.clubType,
                    status: RequestStatus.PENDING,
                    requestedAt: Timestamp.now(),
                });
                sessionStorage.removeItem('cc_signup_in_progress');
                setSuccessMsg(
                    'Your account has been created and your club officer application has been sent to the admin. Verify your email, then sign in. Your officer tools appear once the admin approves.'
                );
                setLoading(false);
                return;
            }

            sessionStorage.removeItem('cc_signup_in_progress');
            navigate('/dashboard');
        } catch (err: any) {
            sessionStorage.removeItem('cc_signup_in_progress');
            setError(formatAuthError(err.code || err.message));
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthShell
            wide
            title={isOfficerApplicant ? <>Club officer <span className="marker">sign-up</span></> : <>Join the <span className="marker">fun</span></>}
            subtitle={isOfficerApplicant
                ? 'Create your account and apply to run a club. An admin reviews every application.'
                : 'Create your student account with your college email. It takes a minute.'}
        >
                    <form onSubmit={handleRegister}>
                        <Grid container spacing={2}>
                            <Grid item xs={12} sm={6}>
                                <StyledInput
                                    fullWidth
                                    label="First Name"
                                    value={formData.firstName}
                                    onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                                    required
                                />
                            </Grid>
                            <Grid item xs={12} sm={6}>
                                <StyledInput
                                    fullWidth
                                    label="Last Name"
                                    value={formData.lastName}
                                    onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                                    required
                                />
                            </Grid>
                            <Grid item xs={12}>
                                <StyledInput
                                    fullWidth
                                    label="College Email Address"
                                    type="email"
                                    value={formData.email}
                                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                    helperText={campusEmailHint() || undefined}
                                    required
                                />
                            </Grid>
                            <Grid item xs={12} sm={6}>
                                <PasswordField
                                    fullWidth
                                    label="Password"
                                    value={formData.password}
                                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                    helperText="At least 6 characters"
                                    autoComplete="new-password"
                                    required
                                />
                            </Grid>
                            <Grid item xs={12} sm={6}>
                                <PasswordField
                                    fullWidth
                                    label="Confirm Password"
                                    value={formData.confirmPassword}
                                    onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                                    error={!!formData.confirmPassword && formData.confirmPassword !== formData.password}
                                    helperText={formData.confirmPassword && formData.confirmPassword !== formData.password ? 'Passwords do not match' : ' '}
                                    autoComplete="new-password"
                                    required
                                />
                            </Grid>
                            <Grid item xs={12} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', my: 1 }}>
                                <Avatar
                                    src={photoPreview || undefined}
                                    sx={{ width: 80, height: 80, mb: 1, border: '2px solid var(--primary)' }}
                                />
                                <input
                                    type="file"
                                    id="profilePhotoInput"
                                    accept="image/*"
                                    style={{ display: 'none' }}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                            if (!file.type.startsWith('image/')) {
                                                setError('Please select an image file');
                                                return;
                                            }
                                            if (file.size > 5 * 1024 * 1024) {
                                                setError('Image size should be under 5MB');
                                                return;
                                            }
                                            setProfilePhoto(file);
                                            setPhotoPreview(URL.createObjectURL(file));
                                            setError('');
                                        }
                                    }}
                                />
                                <Button
                                    variant="outlined"
                                    size="small"
                                    onClick={() => document.getElementById('profilePhotoInput')?.click()}
                                    sx={{
                                        borderColor: 'var(--border-light)',
                                        color: 'var(--text-secondary)',
                                        borderRadius: '8px',
                                        textTransform: 'none',
                                    }}
                                >
                                    Upload Profile Photo
                                </Button>
                            </Grid>
                            <Grid item xs={12} sm={6}>
                                <StyledInput
                                    fullWidth
                                    label="Student College ID"
                                    value={formData.collegeId}
                                    onChange={(e) => setFormData({ ...formData, collegeId: e.target.value })}
                                    required
                                    placeholder="e.g. STU12345"
                                />
                            </Grid>
                            <Grid item xs={12} sm={6}>
                                <StyledInput
                                    select
                                    fullWidth
                                    label="Branch/Department"
                                    value={formData.branch}
                                    onChange={(e) => setFormData({ ...formData, branch: e.target.value })}
                                    required
                                >
                                    <MenuItem value="">Select Branch</MenuItem>
                                    <MenuItem value="Computer Science">Computer Science</MenuItem>
                                    <MenuItem value="Electrical Engineering">Electrical Engineering</MenuItem>
                                    <MenuItem value="Mechanical Engineering">Mechanical Engineering</MenuItem>
                                    <MenuItem value="Business Administration">Business Administration</MenuItem>
                                    <MenuItem value="Civil Engineering">Civil Engineering</MenuItem>
                                    <MenuItem value="Other">Other</MenuItem>
                                </StyledInput>
                            </Grid>
                            <Grid item xs={12}>
                                <StyledInput
                                    fullWidth
                                    label="Phone Number"
                                    value={formData.phoneNumber}
                                    onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                                    placeholder="+1 (555) 000-0000"
                                />
                            </Grid>
                            <Grid item xs={12}>
                                <StyledInput
                                    fullWidth
                                    label="Bio / Profile Description"
                                    multiline
                                    rows={3}
                                    value={formData.bio}
                                    onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                                    placeholder="Brief description about yourself"
                                />
                            </Grid>
                            {isOfficerApplicant && (
                                <>
                                    <Grid item xs={12} sm={7}>
                                        <StyledInput
                                            fullWidth
                                            label="Club name"
                                            value={formData.clubName}
                                            onChange={(e) => setFormData({ ...formData, clubName: e.target.value })}
                                            required
                                            helperText="The club you want to run (new or existing)"
                                        />
                                    </Grid>
                                    <Grid item xs={12} sm={5}>
                                        <StyledInput
                                            select
                                            fullWidth
                                            label="Type of club"
                                            value={formData.clubType}
                                            onChange={(e) => setFormData({ ...formData, clubType: e.target.value })}
                                            required
                                        >
                                            {CLUB_CATEGORIES.map((c) => <MenuItem key={c} value={c}>{c} club</MenuItem>)}
                                        </StyledInput>
                                    </Grid>
                                </>
                            )}
                        </Grid>

                        {error && (
                            <Alert severity="error" sx={{ mt: 2, borderRadius: '8px' }}>{error}</Alert>
                        )}
                        {successMsg && (
                            <Alert severity="success" sx={{ mt: 2, borderRadius: '8px' }}>{successMsg}</Alert>
                        )}

                        {!successMsg && (
                            <GradientButton
                                fullWidth
                                type="submit"
                                disabled={loading}
                                sx={{ mt: 4, py: 1.5 }}
                            >
                                {loading
                                    ? loadingStep
                                    : isOfficerApplicant
                                        ? 'Submit Application'
                                        : 'Sign Up'}
                            </GradientButton>
                        )}
                        {successMsg && (
                            <GradientButton
                                fullWidth
                                onClick={() => navigate(isOfficerApplicant ? '/login/clubofficer' : '/login')}
                                sx={{ mt: 2, py: 1.5 }}
                            >
                                Go to Login
                            </GradientButton>
                        )}
                    </form>

                    <Typography variant="body2" sx={{ mt: 4, color: 'var(--text-muted)' }}>
                        Already have an account? {' '}
                        <Link href={isOfficerApplicant ? '/login/clubofficer' : '/login'} sx={{ color: 'var(--accent-text)', fontWeight: 600 }}>
                            Sign In
                        </Link>
                    </Typography>
        </AuthShell>
    );
};
