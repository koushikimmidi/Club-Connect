import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { Campaign, Event as EventIcon, MeetingRoom, Refresh } from '@mui/icons-material';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Club } from '../../types';
import { clubRepository } from '../../repositories/clubRepository';
import { ClubApproval, decideApproval, listApprovals } from '../../services/clubApprovalService';
import { ROLE_LABELS, isClubLeader } from '../../utils/clubPermissions';
import { GradientButton } from '../shared/DesignSystem';

const ICON = { EVENT: <EventIcon />, ENGAGEMENT: <Campaign />, VENUE: <MeetingRoom /> };
const LABEL = { EVENT: 'New event', ENGAGEMENT: 'New engagement', VENUE: 'Venue booking' };
const fmt = (t: any) => (t?.toDate ? t.toDate() : new Date(t)).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** President only: approve or reject events, engagements and venue requests from the club's other officers. */
export const ClubApprovalsPage: React.FC = () => {
    const { user, isAdmin } = useAuth();
    const { showToast } = useToast();
    const [club, setClub] = useState<Club | null>(null);
    const [items, setItems] = useState<ClubApproval[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [notLeader, setNotLeader] = useState(false);

    const load = useCallback(async () => {
        if (!user) return;
        setLoading(true);
        try {
            const clubs = await clubRepository.getClubsByOfficer(user.userId);
            const mine = clubs.find((c) => isClubLeader(c, user.userId, false)) || null;
            setClub(mine);
            setNotLeader(!mine && !isAdmin);
            setItems(mine ? await listApprovals(mine.clubId) : []);
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    }, [user, isAdmin]);
    useEffect(() => { load(); }, [load]);

    const decide = async (a: ClubApproval, approve: boolean) => {
        if (!club || !user) return;
        if (!approve && !(notes[a.approvalId] || '').trim() && !window.confirm('Reject without a note?')) return;
        setBusy(a.approvalId);
        try {
            const msg = await decideApproval(a, club, user, approve, notes[a.approvalId] || '');
            showToast(msg, 'success');
            load();
        } catch (e: any) {
            showToast(e?.message || 'Could not complete this.', 'error');
        } finally {
            setBusy(null);
        }
    };

    if (notLeader) return <Alert severity="info">Approvals are handled by the club President.</Alert>;

    const pending = items.filter((i) => i.status === 'PENDING');
    const done = items.filter((i) => i.status !== 'PENDING');

    return (
        <Box sx={{ maxWidth: 900, mx: 'auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
                <Box sx={{ flex: 1 }}>
                    <Typography variant="h4" sx={{ fontWeight: 600 }}>Approvals</Typography>
                    <Typography sx={{ color: 'var(--text-muted)' }}>
                        Events, engagements and venue requests from your Vice President, Secretary and Treasurer wait here until you decide.
                    </Typography>
                </Box>
                <Button startIcon={<Refresh />} onClick={load}>Refresh</Button>
            </Box>
            {loading ? <CircularProgress /> : (
                <>
                    <Typography sx={{ fontWeight: 600, mb: 1 }}>Waiting for you ({pending.length})</Typography>
                    {pending.length === 0 && <Typography sx={{ color: 'var(--text-muted)', mb: 3 }}>Nothing to approve right now.</Typography>}
                    <Stack spacing={2} sx={{ mb: 4 }}>
                        {pending.map((a) => (
                            <Box key={a.approvalId} sx={{ background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '16px', boxShadow: 'var(--pop-shadow)', p: 2.5 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                                    {ICON[a.type]}
                                    <Chip size="small" label={LABEL[a.type]} sx={{ fontWeight: 600, bgcolor: 'var(--sun)', border: '1px solid var(--line-strong)' }} />
                                    <Typography sx={{ fontWeight: 600, fontSize: '1.05rem' }}>{a.title}</Typography>
                                </Box>
                                <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-secondary)', mb: 1 }}>
                                    Requested by <b>{a.requestedByName}</b> ({ROLE_LABELS[a.requestedByRole] || a.requestedByRole}) · {fmt(a.createdAt)}
                                </Typography>
                                <Box component="ul" sx={{ m: 0, pl: 2.5, mb: 1.5 }}>
                                    {a.details.map((d, i) => <li key={i}><Typography sx={{ fontSize: '0.88rem' }}>{d}</Typography></li>)}
                                </Box>
                                {a.type !== 'ENGAGEMENT' && (
                                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mb: 1 }}>
                                        {a.type === 'EVENT' ? 'Approving publishes the event to students; its venue (if any) then goes to the admin.' : 'Approving sends the venue request to the admin.'}
                                    </Typography>
                                )}
                                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                                    <TextField size="small" placeholder="Note to the officer (optional)" sx={{ flex: '1 1 220px' }}
                                        value={notes[a.approvalId] || ''} onChange={(e) => setNotes((n) => ({ ...n, [a.approvalId]: e.target.value }))} inputProps={{ maxLength: 300 }} />
                                    <GradientButton disabled={busy === a.approvalId} onClick={() => decide(a, true)}>
                                        {busy === a.approvalId ? 'Working…' : 'Approve'}
                                    </GradientButton>
                                    <Button variant="outlined" color="error" disabled={busy === a.approvalId} onClick={() => decide(a, false)}>Reject</Button>
                                </Box>
                            </Box>
                        ))}
                    </Stack>
                    {done.length > 0 && (
                        <>
                            <Typography sx={{ fontWeight: 600, mb: 1 }}>History</Typography>
                            <Stack spacing={1}>
                                {done.map((a) => (
                                    <Box key={a.approvalId} sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap', p: 1.2, border: '2px solid var(--border-light)', borderRadius: '12px' }}>
                                        <Box sx={{ flex: 1, minWidth: 200 }}>
                                            <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{LABEL[a.type]}: {a.title}</Typography>
                                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{a.requestedByName} · {fmt(a.createdAt)}{a.note ? ` · Note: ${a.note}` : ''}</Typography>
                                        </Box>
                                        <Chip size="small" label={a.status === 'APPROVED' ? 'Approved' : 'Rejected'} sx={{ fontWeight: 600, border: '1px solid var(--line-strong)', bgcolor: a.status === 'APPROVED' ? 'var(--mint)' : 'var(--coral-soft)' }} />
                                    </Box>
                                ))}
                            </Stack>
                        </>
                    )}
                </>
            )}
        </Box>
    );
};

/** For Vice President / Secretary / Treasurer: their requests and the President's decisions. */
export const MyApprovalRequests: React.FC<{ club: Club; userId: string }> = ({ club, userId }) => {
    const [items, setItems] = useState<ClubApproval[]>([]);
    useEffect(() => {
        import('../../services/clubApprovalService').then((m) => m.listMyRequests(club.clubId, userId)).then(setItems).catch(() => undefined);
    }, [club.clubId, userId]);
    if (items.length === 0) return null;
    return (
        <Box sx={{ mb: 3, background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '16px', p: 2 }}>
            <Typography sx={{ fontWeight: 600, mb: 1 }}>Your requests to the President</Typography>
            <Stack spacing={0.8}>
                {items.slice(0, 8).map((a) => (
                    <Box key={a.approvalId} sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Typography sx={{ flex: 1, fontSize: '0.88rem' }}>{LABEL[a.type]}: <b>{a.title}</b>{a.note ? ` · Note: ${a.note}` : ''}</Typography>
                        <Chip size="small" label={a.status === 'PENDING' ? 'Waiting for President' : a.status === 'APPROVED' ? 'Approved' : 'Rejected'}
                            sx={{ fontWeight: 600, border: '1px solid var(--line-strong)', bgcolor: a.status === 'PENDING' ? 'var(--sun)' : a.status === 'APPROVED' ? 'var(--mint)' : 'var(--coral-soft)' }} />
                    </Box>
                ))}
            </Stack>
        </Box>
    );
};
