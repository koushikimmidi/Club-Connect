import React, { useState } from 'react';
import { Box, Typography, Container } from '@mui/material';
import { MarkEmailRead } from '@mui/icons-material';
import { sendEmailVerification } from 'firebase/auth';
import { GlassCard, GradientButton } from '../shared/DesignSystem';
import { auth } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { formatAuthError } from '../../utils/authUtils';

/**
 * Shown to signed-in users whose email isn't verified yet.
 * Firebase Auth sends the verification email for free.
 */
export const VerifyEmailPage: React.FC = () => {
    const { user, signOut, refreshUser } = useAuth();
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const email = auth.currentUser?.email || user?.email || 'your email';

    const resend = async () => {
        if (!auth.currentUser) return;
        setBusy(true);
        setError('');
        setMessage('');
        try {
            await sendEmailVerification(auth.currentUser);
            setMessage(`Verification link sent to ${email}. Check your inbox and spam folder.`);
        } catch (err: any) {
            setError(formatAuthError(err?.code || err?.message));
        } finally {
            setBusy(false);
        }
    };

    const checkAgain = async () => {
        if (!auth.currentUser) return;
        setBusy(true);
        setError('');
        try {
            await auth.currentUser.reload();
            if (auth.currentUser.emailVerified) {
                await auth.currentUser.getIdToken(true); // refresh token so rules see email_verified
                await refreshUser();
            } else {
                setError("Your email isn't verified yet. Open the link in the email we sent you, then try again.");
            }
        } catch (err: any) {
            setError(formatAuthError(err?.code || err?.message));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box sx={{
            minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'linear-gradient(135deg, var(--sidebar-bg) 0%, #BC2A52 100%)', p: 2,
        }}>
            <Container maxWidth="sm">
                <GlassCard sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center' }}>
                    <MarkEmailRead sx={{ fontSize: '3.2rem', color: 'var(--accent-text)', mb: 1.5 }} />
                    <Typography variant="h5" sx={{ fontWeight: 600, mb: 1 }}>Verify your email</Typography>
                    <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.92rem', mb: 3 }}>
                        We sent a verification link to <strong>{email}</strong>. Click it to activate your ClubConnect account.
                    </Typography>

                    {message && (
                        <Typography sx={{ color: '#245F40', fontSize: '0.85rem', mb: 2 }}>{message}</Typography>
                    )}
                    {error && (
                        <Typography sx={{ color: '#B42318', fontSize: '0.85rem', mb: 2 }}>{error}</Typography>
                    )}

                    <GradientButton fullWidth disabled={busy} onClick={checkAgain} sx={{ mb: 1.5 }}>
                        I've verified, continue
                    </GradientButton>
                    <GradientButton fullWidth disabled={busy} onClick={resend} sx={{ mb: 1.5, opacity: 0.9 }}>
                        Resend verification email
                    </GradientButton>
                    <Typography
                        component="button"
                        type="button"
                        onClick={() => signOut()}
                        sx={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.85rem', mt: 1 }}
                    >
                        Use a different account
                    </Typography>
                </GlassCard>
            </Container>
        </Box>
    );
};
