import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import { CheckCircle, Groups, HighlightOff } from '@mui/icons-material';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GradientButton } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { ClubInvite } from '../../types';
import { getInvite, InviteError, respondToInvite } from '../../services/clubInviteService';
import { OFFICER_ROLES, ROLE_LABELS } from '../../utils/clubPermissions';

/**
 * Accept / decline a club role invitation. Opened from the email links (?action=accept|decline) or a
 * notification. The student must be signed in as the invited account; the choice always needs one click
 * here, so email link-scanners can't accept on someone's behalf.
 */
export const InviteResponsePage: React.FC = () => {
    const { inviteId = '' } = useParams();
    const [params] = useSearchParams();
    const intended = params.get('action');
    const { user, refreshUser } = useAuth();
    const navigate = useNavigate();
    const [invite, setInvite] = useState<ClubInvite | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState<'accepted' | 'declined' | null>(null);

    useEffect(() => {
        let cancelled = false;
        getInvite(inviteId)
            .then((inv) => { if (!cancelled) { setInvite(inv); if (!inv) setError('This invitation was not found.'); } })
            .catch((e) => { if (!cancelled) setError(e?.code === 'permission-denied' ? 'This invitation belongs to another account. Sign in with the email it was sent to.' : 'Could not load the invitation.'); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [inviteId]);

    const respond = async (accept: boolean) => {
        if (!invite || !user) return;
        setBusy(true);
        setError('');
        try {
            await respondToInvite(invite, user, accept);
            setDone(accept ? 'accepted' : 'declined');
            if (accept) await refreshUser();
        } catch (e: any) {
            setError(e instanceof InviteError ? e.message : e?.code === 'permission-denied'
                ? 'This invitation can no longer be accepted (it may have been cancelled or already answered).'
                : e?.message || 'Something went wrong. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    const isOfficer = invite ? OFFICER_ROLES.includes(invite.role) : false;

    return (
        <Box sx={{ maxWidth: 560, mx: 'auto', mt: { xs: 1, md: 4 } }}>
            <Box sx={{ background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '20px', boxShadow: 'var(--pop-shadow-lg)', p: { xs: 3, sm: 4 }, textAlign: 'center' }}>
                <Box sx={{ width: 64, height: 64, mx: 'auto', mb: 2, borderRadius: '18px', border: '1px solid var(--line-strong)', background: 'var(--sun)', display: 'grid', placeItems: 'center' }}>
                    <Groups sx={{ fontSize: 34 }} />
                </Box>
                {loading ? <CircularProgress /> : !invite ? (
                    <Alert severity="error">{error}</Alert>
                ) : done ? (
                    <>
                        {done === 'accepted' ? <CheckCircle sx={{ fontSize: 48, color: '#2F7A52' }} /> : <HighlightOff sx={{ fontSize: 48, color: 'var(--coral-ink)' }} />}
                        <Typography variant="h5" sx={{ fontWeight: 600, mt: 1 }}>
                            {done === 'accepted' ? `You're now ${ROLE_LABELS[invite.role]} of ${invite.clubName}` : 'Invitation declined'}
                        </Typography>
                        <Typography sx={{ color: 'var(--text-muted)', mt: 1, mb: 3 }}>
                            {done === 'accepted'
                                ? isOfficer ? 'Your account now opens the Club Manager Portal with your role.' : 'The club now appears in your clubs and community chat.'
                                : `We've let ${invite.invitedByName} know.`}
                        </Typography>
                        <GradientButton onClick={() => navigate(done === 'accepted' && isOfficer ? '/officer/dashboard' : '/dashboard')}>
                            {done === 'accepted' && isOfficer ? 'Open Club Manager Portal' : 'Go to dashboard'}
                        </GradientButton>
                    </>
                ) : (
                    <>
                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>Club invitation</Typography>
                        <Typography variant="h5" sx={{ fontWeight: 600, mt: 0.5 }}>
                            {ROLE_LABELS[invite.role]} of {invite.clubName}
                        </Typography>
                        <Typography sx={{ color: 'var(--text-secondary)', mt: 1 }}>
                            {invite.invitedByName} invited you{invite.status === 'PENDING' ? '.' : ''}
                        </Typography>
                        {isOfficer && invite.status === 'PENDING' && (
                            <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mt: 1 }}>
                                Accepting makes you a club officer: your account switches to the Club Manager Portal for {invite.clubName}.
                            </Typography>
                        )}
                        {invite.status !== 'PENDING' ? (
                            <Alert severity="info" sx={{ mt: 3 }}>This invitation was already {invite.status.toLowerCase()}.</Alert>
                        ) : (
                            <Box sx={{ display: 'flex', gap: 1.5, justifyContent: 'center', mt: 3, flexWrap: 'wrap' }}>
                                <GradientButton disabled={busy} onClick={() => respond(true)} sx={{ background: intended === 'decline' ? undefined : 'var(--indigo)', minWidth: 140 }}>
                                    {busy ? 'Saving…' : 'Accept'}
                                </GradientButton>
                                <Button variant="outlined" disabled={busy} onClick={() => respond(false)} sx={{ minWidth: 140 }}>
                                    Decline
                                </Button>
                            </Box>
                        )}
                        {intended && invite.status === 'PENDING' && (
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 2 }}>
                                You opened the "{intended}" link from your email. Confirm your choice above.
                            </Typography>
                        )}
                        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
                    </>
                )}
            </Box>
        </Box>
    );
};
