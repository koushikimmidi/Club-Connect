import React, { useMemo, useState } from 'react';
import { Box, Chip, Dialog, DialogContent, DialogTitle, IconButton, MenuItem, TextField, Typography } from '@mui/material';
import { Close, EmojiEvents, EventAvailable, Flag, MilitaryTech } from '@mui/icons-material';
import { PointsBreakdown, PointsKind } from '../../services/pointsService';
import { POINTS_PER_BADGE, POINTS_PER_CHALLENGE, POINTS_PER_EVENT } from '../../services/leaderboardService';

import { PageLoader } from '../shared/PageLoader';
const KIND: Record<PointsKind, { label: string; icon: React.ReactNode; rule: string; bg: string; per: number }> = {
    event: { label: 'Events', icon: <EventAvailable fontSize="small" />, rule: `+${POINTS_PER_EVENT} per event, any club`, bg: 'var(--sun-soft)', per: POINTS_PER_EVENT },
    badge: { label: 'Badges', icon: <MilitaryTech fontSize="small" />, rule: `+${POINTS_PER_BADGE} per badge`, bg: 'rgba(163, 19, 63, 0.12)', per: POINTS_PER_BADGE },
    challenge: { label: 'Challenges', icon: <Flag fontSize="small" />, rule: `+${POINTS_PER_CHALLENGE} per challenge`, bg: 'rgba(5, 150, 105, 0.12)', per: POINTS_PER_CHALLENGE },
};

const dateStr = (t: number) => (t ? new Date(t).toLocaleDateString([], { dateStyle: 'medium' }) : '');

/** Student → Dashboard → "Your Points": every point, where it came from, by type and by club. */
export const PointsBreakdownDialog: React.FC<{ open: boolean; onClose: () => void; data: PointsBreakdown | null; loading: boolean }> = ({ open, onClose, data, loading }) => {
    const [kind, setKind] = useState<'all' | PointsKind>('all');
    const [club, setClub] = useState('all');

    const clubs = useMemo(() => {
        const m = new Map<string, number>();
        (data?.items || []).forEach((it) => m.set(it.clubName, (m.get(it.clubName) || 0) + it.points));
        return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
    }, [data]);
    const shown = (data?.items || []).filter((it) => (kind === 'all' || it.kind === kind) && (club === 'all' || it.clubName === club));
    const card = { background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '14px' };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
            <DialogTitle sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1, pr: 6 }}>
                <EmojiEvents /> Your points
                <IconButton aria-label="Close" onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}><Close /></IconButton>
            </DialogTitle>
            <DialogContent dividers>
                {loading || !data ? <PageLoader inline minHeight={160} /> : (
                    <>
                        <Box sx={{ textAlign: 'center', mb: 2 }}>
                            <Typography sx={{ fontFamily: 'var(--font-display)', fontSize: '2.6rem', fontWeight: 600, lineHeight: 1 }}>{data.total}</Typography>
                            <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>total points</Typography>
                        </Box>

                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1, mb: 2 }}>
                            {(Object.keys(KIND) as PointsKind[]).map((k) => (
                                <Box key={k} role="button" tabIndex={0} onClick={() => setKind(kind === k ? 'all' : k)} onKeyDown={(e) => { if (e.key === 'Enter') setKind(kind === k ? 'all' : k); }}
                                    sx={{ ...card, p: { xs: 1, sm: 1.2 }, minWidth: 0, background: KIND[k].bg, cursor: 'pointer', outline: kind === k ? '3px solid var(--indigo)' : 'none' }}>
                                    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'flex-start', sm: 'center' }, gap: 0.5, fontWeight: 600, fontSize: { xs: '0.72rem', sm: '0.78rem' } }}>{KIND[k].icon}{KIND[k].label}</Box>
                                    <Typography sx={{ fontWeight: 600, fontSize: '1.3rem' }}>{data.byKind[k].points}</Typography>
                                    <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{data.byKind[k].count} × {KIND[k].per} pts</Typography>
                                </Box>
                            ))}
                        </Box>

                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mb: 2 }}>
                            How points work: {KIND.event.rule} (when your attendance is marked) · {KIND.badge.rule} from your club managers · {KIND.challenge.rule} completed. The leaderboard catches up within about 10 minutes.
                        </Typography>

                        {clubs.length > 0 && (
                            <Box sx={{ mb: 2 }}>
                                <Typography sx={{ fontWeight: 600, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', mb: 0.8 }}>By club</Typography>
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8 }}>
                                    {clubs.map(([name, pts]) => (
                                        <Chip key={name} label={`${name} · ${pts}`} onClick={() => setClub(club === name ? 'all' : name)}
                                            color={club === name ? 'primary' : 'default'} variant={club === name ? 'filled' : 'outlined'} sx={{ fontWeight: 600 }} />
                                    ))}
                                </Box>
                            </Box>
                        )}

                        <Box sx={{ display: 'flex', gap: 1, mb: 1.5, alignItems: 'center' }}>
                            <Typography sx={{ fontWeight: 600, flex: 1 }}>Details ({shown.length})</Typography>
                            <TextField select size="small" value={kind} onChange={(e) => setKind(e.target.value as any)} sx={{ minWidth: 150 }}>
                                <MenuItem value="all">Everything</MenuItem>
                                {(Object.keys(KIND) as PointsKind[]).map((k) => <MenuItem key={k} value={k}>{KIND[k].label}</MenuItem>)}
                            </TextField>
                        </Box>

                        {shown.length === 0 ? (
                            <Box sx={{ ...card, p: 3, textAlign: 'center', color: 'var(--text-muted)' }}>
                                {data.items.length === 0 ? `No points yet. Attend any club's event and get ${POINTS_PER_EVENT} points once your attendance is marked.` : 'Nothing here for this filter.'}
                            </Box>
                        ) : (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                {shown.map((it) => (
                                    <Box key={it.id} sx={{ ...card, borderWidth: '1.5px', p: 1.2, display: 'flex', alignItems: 'center', gap: 1.2 }}>
                                        <Box sx={{ width: 36, height: 36, borderRadius: '10px', display: 'grid', placeItems: 'center', background: KIND[it.kind].bg, border: '1px solid var(--line-strong)', flexShrink: 0 }}>{KIND[it.kind].icon}</Box>
                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                            <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{it.title}</Typography>
                                            <Typography noWrap sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{it.clubName}{it.detail ? ` · ${it.detail}` : ''}{it.at ? ` · earned ${dateStr(it.at)}` : ''}</Typography>
                                        </Box>
                                        <Typography sx={{ fontWeight: 600, color: '#2F7A52', whiteSpace: 'nowrap' }}>+{it.points}</Typography>
                                    </Box>
                                ))}
                            </Box>
                        )}
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
};
