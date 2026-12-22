import React, { useState } from 'react';
import { Box, Typography, Checkbox, FormControlLabel, Link, Divider } from '@mui/material';
import { GradientButton, StyledInput } from '../shared/DesignSystem';
import { PasswordField } from '../shared/PasswordField';
import { AuthShell } from './AuthShell';
import { auth } from '../../services/firebase';
import { signInWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import { formatAuthError } from '../../utils/authUtils';
import { useAuth } from '../../context/AuthContext';

import { userRepository } from '../../repositories/userRepository';

/** Sign-in. `/login/clubofficer` is the same sign-in with links to the officer application page. */
export const LoginPage: React.FC<{ mode?: 'student' | 'officer' }> = ({ mode = 'student' }) => {
    const isOfficer = mode === 'officer';
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [info, setInfo] = useState('');

    const handleForgotPassword = async (e: React.MouseEvent) => {
        e.preventDefault();
        setError('');
        setInfo('');
        const target = email.trim();
        if (!target) {
            setError('Enter your email address above, then click "Forgot Password?" again.');
            return;
        }
        try {
            await sendPasswordResetEmail(auth, target);
            // Same message whether or not the account exists (doesn't reveal registered emails)
            setInfo(`If an account exists for ${target}, a password reset link has been sent. Check your inbox and spam folder.`);
        } catch (err: any) {
            if (err?.code === 'auth/invalid-email') {
                setError(formatAuthError(err.code));
            } else if (err?.code === 'auth/too-many-requests') {
                setError(formatAuthError(err.code));
            } else {
                setInfo(`If an account exists for ${target}, a password reset link has been sent. Check your inbox and spam folder.`);
            }
        }
    };
    const { refreshUser } = useAuth();

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError('');
        try {
            const cred = await signInWithEmailAndPassword(auth, email, password);
            if (cred.user?.uid) {
                await userRepository.updateLastLogin(cred.user.uid);
            }
            await refreshUser();
            // No navigate() here: once signed in, the public-route guard redirects (to the page they were
            // heading for, or their dashboard). A second navigation raced it and left officers on a blank page.
        } catch (err: any) {
            setError(formatAuthError(err.code || err.message));
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthShell
            title={isOfficer ? <>Club officer <span className="marker">sign-in</span></> : <>Welcome <span className="marker">back</span></>}
            subtitle={isOfficer ? 'Sign in to manage your club. New officers: apply first, then wait for admin approval.' : "Sign in to see what's happening on campus today."}
        >
                    <form onSubmit={handleLogin}>
                        <StyledInput
                            fullWidth
                            label="Email Address"
                            margin="normal"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                            autoFocus
                        />
                        <PasswordField
                            fullWidth
                            label="Password"
                            autoComplete="current-password"
                            margin="normal"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />

                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', my: 1 }}>
                            <FormControlLabel
                                control={<Checkbox size="small" sx={{ color: 'var(--ink)', '&.Mui-checked': { color: 'var(--accent-text)' } }} />}
                                label={<Typography variant="body2" sx={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>Remember me</Typography>}
                            />
                            <Link component="button" type="button" onClick={handleForgotPassword} sx={{ color: 'var(--accent-text)', fontSize: '0.82rem', fontWeight: 500 }}>
                                Forgot Password?
                            </Link>
                        </Box>

                        {info && (
                            <Box sx={{ background: 'var(--mint-soft)', border: '1px solid var(--line-strong)', borderRadius: '12px', px: 2, py: 1.5, mb: 2 }}>
                                <Typography sx={{ color: 'var(--ink)', fontSize: '0.82rem' }}>{info}</Typography>
                            </Box>
                        )}

                        {error && (
                            <Box sx={{ background: 'var(--coral-soft)', border: '1px solid var(--line-strong)', borderRadius: '12px', px: 2, py: 1.5, mb: 2 }}>
                                <Typography sx={{ color: 'var(--ink)', fontWeight: 600, fontSize: '0.82rem' }}>{error}</Typography>
                            </Box>
                        )}

                        <GradientButton
                            fullWidth type="submit" disabled={loading}
                            sx={{ mt: 2, py: 1.4, fontSize: '0.95rem' }}
                        >
                            {loading ? 'Signing in...' : 'Sign In'}
                        </GradientButton>
                    </form>

                    <Divider sx={{ my: 3, borderColor: 'var(--border-light)' }} />

                    <Typography sx={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        {isOfficer ? 'Want to run a club?' : "Don't have an account?"}{' '}
                        <Link href={isOfficer ? '/register/clubofficer' : '/register'} sx={{ color: 'var(--accent-text)', fontWeight: 600, textDecorationColor: 'var(--sun)', textDecorationThickness: 3 }}>
                            {isOfficer ? 'Apply as club officer' : 'Create Account'}
                        </Link>
                    </Typography>
        </AuthShell>
    );
};
