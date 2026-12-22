import React, { useEffect, useState } from 'react';
import { Box, Typography, Button, Chip, Alert, TextField } from '@mui/material';
import { EventAvailable, CheckCircle, Cancel, Refresh } from '@mui/icons-material';
import { GlassCard } from '../shared/DesignSystem';
import { Booking, Venue } from '../../types';
import { venueBookingService } from '../../services/venueBookingService';
import { conflictDetectionService } from '../../services/conflictDetectionService';
import { useAuth } from '../../context/AuthContext';

import { PageLoader } from '../shared/PageLoader';
const fmt = (d: Date) => d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Admin queue of venue requests: approve or decline, with overlap warnings. */
export const BookingRequestsPanel: React.FC<{ venues: Venue[]; onChanged?: () => void }> = ({ venues, onChanged }) => {
    const { user } = useAuth();
    const [requests, setRequests] = useState<Booking[]>([]);
    const [overlaps, setOverlaps] = useState<Record<string, number>>({});
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [error, setError] = useState('');

    const venueName = (id: string) => venues.find((v) => v.venueId === id)?.name || 'Unknown venue';

    const load = async () => {
        setLoading(true);
        try {
            const list = await venueBookingService.getPendingRequests();
            setRequests(list);
            const counts: Record<string, number> = {};
            await Promise.all(
                list.map(async (b) => {
                    const c = await conflictDetectionService.detectConflicts(b.venueId, b.startTime.toDate(), b.endTime.toDate(), b.bookingId);
                    counts[b.bookingId] = c.length;
                })
            );
            setOverlaps(counts);
        } catch (e: any) {
            console.error(e);
            setError('Could not load venue requests.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load();
    }, []);

    const act = async (b: Booking, approve: boolean) => {
        if (!user) return;
        setBusy(b.bookingId);
        setError('');
        try {
            if (approve) await venueBookingService.approve(b.bookingId, user.userId, notes[b.bookingId]);
            else await venueBookingService.reject(b.bookingId, user.userId, notes[b.bookingId]);
            setRequests((prev) => prev.filter((x) => x.bookingId !== b.bookingId));
            onChanged?.();
        } catch (e: any) {
            setError(e?.message || 'Action failed.');
        } finally {
            setBusy(null);
        }
    };

    return (
        <GlassCard sx={{ p: 3, mb: 3 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography variant="h6" sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <EventAvailable sx={{ color: 'var(--accent-text)' }} /> Venue requests
                    {requests.length > 0 && <Chip size="small" color="warning" label={requests.length} />}
                </Typography>
                <Button size="small" startIcon={<Refresh />} onClick={load} sx={{ textTransform: 'none' }}>Refresh</Button>
            </Box>
            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
            {loading ? (
                <PageLoader inline minHeight={160} />
            ) : requests.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)' }}>No pending requests. 🎉</Typography>
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    {requests.map((b) => (
                        <Box key={b.bookingId} sx={{ p: 2, borderRadius: '12px', border: '1px solid var(--border-light)' }}>
                            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
                                <Box>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                        <Typography sx={{ fontWeight: 750 }}>{b.title || 'Untitled event'}</Typography>
                                        <Chip size="small" label={b.kind === 'CLUB' || !b.eventId ? 'Club meeting' : 'Event'} sx={{ height: 20, fontSize: '0.7rem', fontWeight: 600, bgcolor: b.kind === 'CLUB' || !b.eventId ? 'var(--mint-soft)' : 'var(--indigo-soft)', border: '1px solid var(--line-strong)' }} />
                                    </Box>
                                    <Typography sx={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                                        {venueName(b.venueId)} · {fmt(b.startTime.toDate())} – {b.endTime.toDate().toLocaleTimeString([], { timeStyle: 'short' })}
                                        {b.expectedAttendees ? ` · ${b.expectedAttendees} expected` : ''}
                                    </Typography>
                                </Box>
                                {overlaps[b.bookingId] > 0 && (
                                    <Chip size="small" color="warning" label={`${overlaps[b.bookingId]} overlapping request${overlaps[b.bookingId] > 1 ? 's' : ''}`} />
                                )}
                            </Box>
                            <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                                <TextField
                                    size="small" placeholder="Note to the club (optional)" sx={{ flex: '1 1 200px' }}
                                    value={notes[b.bookingId] || ''} onChange={(e) => setNotes((n) => ({ ...n, [b.bookingId]: e.target.value }))}
                                />
                                <Button
                                    variant="contained" color="success" size="small" startIcon={<CheckCircle />}
                                    disabled={busy === b.bookingId} onClick={() => act(b, true)} sx={{ textTransform: 'none' }}
                                >
                                    Approve
                                </Button>
                                <Button
                                    variant="outlined" color="error" size="small" startIcon={<Cancel />}
                                    disabled={busy === b.bookingId} onClick={() => act(b, false)} sx={{ textTransform: 'none' }}
                                >
                                    Decline
                                </Button>
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}
        </GlassCard>
    );
};
