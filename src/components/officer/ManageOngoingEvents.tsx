import React, { useEffect, useMemo, useState } from 'react';
import { Box, Button, Chip, Typography } from '@mui/material';
import { QrCodeScanner, FactCheck, Schedule, Quiz as QuizIcon, People } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { Club, Event, User } from '../../types';
import { clubRepository } from '../../repositories/clubRepository';
import { isEventCompleted, isEventStarted, venueLabel } from '../../utils/eventUtils';
import { AttendanceScannerDialog } from './AttendanceScannerDialog';
import { EventRegistrationsDialog } from './EventRegistrationsDialog';

const toDate = (t: any) => (t?.toDate ? t.toDate() : new Date(t));

/**
 * Club Manager Portal → Events: the officer's ongoing events grouped by club, each with
 * "Open scanner" (camera QR attendance) and "Manage attendance".
 */
export const ManageOngoingEvents: React.FC<{ user: User; isAdmin: boolean; events: Event[]; onChanged?: () => void }> = ({ user, isAdmin, events, onChanged }) => {
    const navigate = useNavigate();
    const [clubs, setClubs] = useState<Club[]>([]);
    const [scanEvent, setScanEvent] = useState<Event | null>(null);
    const [regsEvent, setRegsEvent] = useState<Event | null>(null);

    useEffect(() => {
        let cancelled = false;
        (isAdmin ? clubRepository.getAllClubs() : clubRepository.getClubsByOfficer(user.userId))
            .then((c) => { if (!cancelled) setClubs(c); })
            .catch(() => undefined);
        return () => { cancelled = true; };
    }, [user.userId, isAdmin]);

    const groups = useMemo(() => {
        const mine = new Set(clubs.map((c) => c.clubId));
        const ongoing = events.filter((e) => mine.has(e.clubId) && isEventStarted(e) && !isEventCompleted(e) && e.status !== 'CANCELLED');
        return clubs
            .map((c) => ({ club: c, events: ongoing.filter((e) => e.clubId === c.clubId).sort((a, b) => toDate(a.startTime).getTime() - toDate(b.startTime).getTime()) }))
            .filter((g) => g.events.length > 0);
    }, [clubs, events]);

    return (
        <Box sx={{ mb: 3, background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', boxShadow: 'var(--pop-shadow)', p: { xs: 2, sm: 2.5 } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: groups.length ? 'var(--coral)' : 'var(--text-dim)', border: '1px solid var(--line-strong)' }} />
                <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.15rem' }}>Manage my ongoing events</Typography>
            </Box>
            {groups.length === 0 ? (
                <Typography sx={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                    None of your club's events are happening right now. When one starts, it appears here with a scanner for attendance.
                </Typography>
            ) : groups.map(({ club, events: list }) => (
                <Box key={club.clubId} sx={{ mt: 1.5 }}>
                    <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', mb: 0.8 }}>{club.name}</Typography>
                    {list.map((e) => (
                        <Box key={e.eventId} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', p: 1.5, mb: 1, border: '1px solid var(--line-strong)', borderRadius: '14px', background: 'var(--coral-soft)' }}>
                            <Box sx={{ flex: 1, minWidth: 200 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                    <Typography sx={{ fontWeight: 600 }}>{e.name}</Typography>
                                    <Chip size="small" label="Happening now" sx={{ height: 20, fontSize: '0.68rem', fontWeight: 600, bgcolor: 'var(--coral)', border: '1px solid var(--line-strong)' }} />
                                    {e.attendanceSavedAt && <Chip size="small" label="Attendance saved" sx={{ height: 20, fontSize: '0.68rem', fontWeight: 600, bgcolor: 'var(--mint)', border: '1px solid var(--line-strong)' }} />}
                                </Box>
                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.3 }}>
                                    <Schedule sx={{ fontSize: '0.9rem' }} />
                                    {toDate(e.startTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} – {toDate(e.endTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {venueLabel(e, 'Not yet decided', { staff: true })}
                                </Typography>
                            </Box>
                            <Button variant="contained" size="small" startIcon={<QrCodeScanner />} onClick={() => setScanEvent(e)}>Open scanner</Button>
                            <Button variant="outlined" size="small" startIcon={<FactCheck />} onClick={() => navigate(`/officer/attendance/${e.eventId}`)}>Manage attendance</Button>
                            <Button variant="outlined" size="small" startIcon={<QuizIcon />} onClick={() => navigate(`/officer/quiz/${e.eventId}`)}>Live quiz</Button>
                            <Button variant="outlined" size="small" startIcon={<People />} onClick={() => setRegsEvent(e)}>Registrations</Button>
                        </Box>
                    ))}
                </Box>
            ))}
            <EventRegistrationsDialog event={regsEvent} onClose={() => setRegsEvent(null)} />
            <AttendanceScannerDialog event={scanEvent} officer={user} open={!!scanEvent} onClose={() => setScanEvent(null)} onSaved={onChanged} />
        </Box>
    );
};
