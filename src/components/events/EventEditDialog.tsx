import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton,
    MenuItem, TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { Close, Edit, Event as EventIcon, LocationOn, Notes, Schedule } from '@mui/icons-material';
import { Timestamp, collection, doc, getDoc, writeBatch } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { Event, EventType, RSVPStatus, Venue } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { eventRepository } from '../../repositories/eventRepository';
import { venueRepository } from '../../repositories/venueRepository';
import { rsvpRepository } from '../../repositories/rsvpRepository';
import { venueBookingService, VenueConflictError } from '../../services/venueBookingService';
import { catalogService } from '../../services/catalogService';

const TYPES: { value: EventType; label: string }[] = [
    { value: EventType.WORKSHOP, label: 'Workshop' },
    { value: EventType.HACKATHON, label: 'Hackathon' },
    { value: EventType.SEMINAR, label: 'Seminar' },
    { value: EventType.SOCIAL_GATHERING, label: 'Social' },
    { value: EventType.MEETING, label: 'Meeting' },
    { value: EventType.COMPETITION, label: 'Competition' },
];
const OTHER = '__other';

/** Timestamp → value for <input type="datetime-local"> in the viewer's own time zone (not UTC). */
const toLocalInput = (t: any): string => {
    const d: Date | null = t?.toDate ? t.toDate() : t ? new Date(t) : null;
    if (!d || isNaN(d.getTime())) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (v: string): Date | null => (v ? new Date(v) : null);

let venueCache: Promise<Venue[]> | null = null;
const loadVenues = () => (venueCache ||= venueRepository.getAllVenues().catch(() => { venueCache = null; return [] as Venue[]; }));

interface Props { open: boolean; event: Event | null; onClose: () => void; onSaved: (message: string) => void }

/**
 * Edit an event (club managers / officers, admins). Venues come from a dropdown; picking a different venue
 * sends a new request to the admin (students see "Not yet decided" until it's approved), while keeping the same
 * venue keeps the current approval. Registered students and club members are told what changed.
 */
export const EventEditDialog: React.FC<Props> = ({ open, event, onClose, onSaved }) => {
    const { user } = useAuth();
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [venues, setVenues] = useState<Venue[]>([]);
    const [f, setF] = useState({ name: '', type: EventType.WORKSHOP as EventType, description: '', start: '', end: '', deadline: '', capacity: 50, imageUrl: '', venue: '', otherPlace: '' });
    const [initial, setInitial] = useState(f);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

    useEffect(() => { if (open) loadVenues().then((v) => setVenues(v.sort((a, b) => a.name.localeCompare(b.name)))); }, [open]);

    useEffect(() => {
        if (!open || !event) return;
        const bookedId = event.venueId && event.venueId !== 'default-venue' ? event.venueId : '';
        const status = (event as any).venueStatus as string | undefined;
        const venueChoice = bookedId && status !== 'REJECTED' ? bookedId : !bookedId && (event.location || '').trim() ? OTHER : '';
        const next = {
            name: event.name || '', type: event.type || EventType.WORKSHOP, description: event.description || '',
            start: toLocalInput(event.startTime), end: toLocalInput(event.endTime), deadline: toLocalInput(event.registrationDeadline),
            capacity: Number(event.capacity) || 1, imageUrl: event.imageUrl || '',
            venue: venueChoice, otherPlace: venueChoice === OTHER ? event.location || '' : '',
        };
        setF(next); setInitial(next); setError('');
    }, [open, event]);

    const status = (event as any)?.venueStatus as string | undefined;
    const venueChanged = f.venue !== initial.venue || (f.venue === OTHER && f.otherPlace.trim() !== initial.otherPlace.trim());
    const chosenVenue = venues.find((v) => v.venueId === f.venue);

    const changes = useMemo(() => {
        const out: string[] = [];
        if (f.name.trim() !== initial.name) out.push('name');
        if (f.type !== initial.type) out.push('category');
        if (f.start !== initial.start || f.end !== initial.end) out.push('time');
        if (f.deadline !== initial.deadline) out.push('registration deadline');
        if (Number(f.capacity) !== Number(initial.capacity)) out.push('seats');
        if (venueChanged) out.push('venue');
        if (f.description.trim() !== initial.description.trim()) out.push('description');
        if (f.imageUrl.trim() !== initial.imageUrl.trim()) out.push('poster');
        return out;
    }, [f, initial, venueChanged]);

    const validate = (): string => {
        const s = fromLocalInput(f.start), e = fromLocalInput(f.end), d = fromLocalInput(f.deadline);
        if (!f.name.trim()) return 'Give the event a name.';
        if (!s || !e) return 'Set the start and end time.';
        if (e.getTime() <= s.getTime()) return 'The end time must be after the start time.';
        if (d && d.getTime() > s.getTime()) return 'The registration deadline must be before the event starts.';
        if (!(Number(f.capacity) >= 1)) return 'Seats must be at least 1.';
        if (f.venue === OTHER && !f.otherPlace.trim()) return 'Type where it happens, or choose a venue.';
        if (chosenVenue && Number(f.capacity) > Number(chosenVenue.capacity || 0) && chosenVenue.capacity) return `${chosenVenue.name} seats ${chosenVenue.capacity}. Lower the seats or pick a bigger venue.`;
        return '';
    };

    const notifyStudents = async (ev: Event, what: string[]) => {
        try {
            const [rsvps, clubSnap] = await Promise.all([
                rsvpRepository.getRSVPsByEvent(ev.eventId).catch(() => []),
                getDoc(doc(db, 'clubs', ev.clubId)).catch(() => null),
            ]);
            const ids = new Set<string>();
            rsvps.filter((r) => r.status === RSVPStatus.CONFIRMED || r.status === RSVPStatus.WAITLISTED).forEach((r) => ids.add(r.studentId));
            ((clubSnap?.data() as any)?.memberIds || []).forEach((id: string) => ids.add(id));
            if (user) ids.delete(user.userId);
            const list = Array.from(ids);
            const message = `${(ev.clubName || '').trim() || 'The club'} updated ${what.join(', ')}.${what.includes('venue') ? ' The new venue is shown once the admin approves it.' : ''} Open the event for the latest details.`;
            for (let i = 0; i < list.length; i += 450) {
                const batch = writeBatch(db);
                list.slice(i, i + 450).forEach((uid) => batch.set(doc(collection(db, 'notifications')), {
                    userId: uid, type: 'EVENT_UPDATED', title: `Event updated: ${ev.name}`, message,
                    data: { link: `/events/${ev.eventId}`, eventId: ev.eventId, clubId: ev.clubId },
                    isRead: false, createdAt: Timestamp.now(), retryCount: 0,
                }));
                await batch.commit();
            }
            return list.length;
        } catch (e) {
            console.warn('Could not notify students:', e);
            return 0;
        }
    };

    const save = async () => {
        if (!event || !user) return;
        const problem = validate();
        if (problem) { setError(problem); return; }
        setSaving(true); setError('');
        const start = fromLocalInput(f.start)!, end = fromLocalInput(f.end)!, deadline = fromLocalInput(f.deadline);
        try {
            // 1) Details (never the venue fields: those follow the approval rules below)
            await eventRepository.updateEvent(event.eventId, {
                name: f.name.trim().slice(0, 150), type: f.type, description: f.description.trim(),
                startTime: Timestamp.fromDate(start), endTime: Timestamp.fromDate(end),
                registrationDeadline: deadline ? Timestamp.fromDate(deadline) : null,
                capacity: Number(f.capacity), imageUrl: f.imageUrl.trim() || null,
            } as any);

            // 2) Venue: unchanged keeps the approval; a new venue goes back to the admin
            let venueNote = '';
            if (venueChanged) {
                const old = await venueBookingService.getBookingsForEvent(event.eventId).catch(() => []);
                if (f.venue && f.venue !== OTHER) {
                    try {
                        await venueBookingService.requestBooking({
                            venueId: f.venue, eventId: event.eventId, clubId: event.clubId, title: f.name.trim(),
                            start, end, requestedBy: user.userId, expectedAttendees: Number(f.capacity), kind: 'EVENT',
                        });
                        await eventRepository.updateEvent(event.eventId, { venueId: f.venue } as any);
                        venueNote = ` ${chosenVenue?.name || 'The venue'} was sent to the admin for approval.`;
                    } catch (e: any) {
                        const alt = e instanceof VenueConflictError && e.alternatives?.venues?.length ? ` Free at that time: ${e.alternatives.venues.slice(0, 3).map((v) => v.name).join(', ')}.` : '';
                        setError(`Details saved, but the venue wasn't changed: ${e?.message || 'request failed'}.${alt}`);
                        setSaving(false);
                        catalogService.invalidate();
                        return;
                    }
                } else {
                    await eventRepository.updateEvent(event.eventId, {
                        venueId: '', venueStatus: 'NONE', requestedVenueName: '', location: f.venue === OTHER ? f.otherPlace.trim().slice(0, 150) : '',
                    } as any);
                }
                // The previous request no longer applies.
                await Promise.all(old.filter((b: any) => ['PENDING', 'CONFIRMED'].includes(b.status)).map((b: any) => venueBookingService.cancel(b.bookingId).catch(() => undefined)));
            }

            catalogService.refreshShared().catch(() => undefined);
            const told = changes.length ? await notifyStudents({ ...event, name: f.name.trim() }, changes) : 0;
            onSaved(`Event updated.${venueNote}${told ? ` ${told} student${told === 1 ? '' : 's'} notified.` : ''}`);
            onClose();
        } catch (e: any) {
            console.error(e);
            setError(e?.message || 'Could not save the event.');
        } finally {
            setSaving(false);
        }
    };

    const section = (icon: React.ReactNode, title: string) => (
        <Typography sx={{ display: 'flex', alignItems: 'center', gap: 0.8, fontWeight: 600, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', mb: 1.5 }}>
            {icon}{title}
        </Typography>
    );
    const statusChip = !venueChanged && f.venue && f.venue !== OTHER
        ? status === 'APPROVED' ? <Chip size="small" color="success" label="Approved by admin" />
            : status === 'PENDING' ? <Chip size="small" color="warning" label="Waiting for admin approval" />
                : status === 'REJECTED' ? <Chip size="small" color="error" label="Declined: pick another venue" /> : null
        : null;

    return (
        <Dialog open={open} onClose={() => !saving && onClose()} maxWidth="md" fullWidth fullScreen={phone} scroll="paper"
            PaperProps={{ sx: { borderRadius: phone ? 0 : '20px', border: phone ? 'none' : '1px solid var(--line-strong)', boxShadow: 'var(--pop-shadow)' } }}>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pr: 7 }}>
                <Box sx={{ width: 42, height: 42, borderRadius: '12px', display: 'grid', placeItems: 'center', background: 'var(--sun-soft)', border: '1px solid var(--line-strong)', flexShrink: 0 }}><Edit /></Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600, fontSize: '1.2rem', lineHeight: 1.2 }}>Edit event</Typography>
                    <Typography noWrap sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{event?.clubName || ''}{event ? ` · ${event.name}` : ''}</Typography>
                </Box>
                <IconButton aria-label="Close" onClick={onClose} disabled={saving} sx={{ position: 'absolute', right: 14, top: 14 }}><Close /></IconButton>
            </DialogTitle>

            <DialogContent dividers sx={{ pt: 3, pb: 2 }}>
                {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}

                {section(<EventIcon sx={{ fontSize: 16 }} />, 'Basics')}
                <Grid container spacing={2} sx={{ mb: 3 }}>
                    <Grid item xs={12} md={8}><TextField fullWidth label="Event name" value={f.name} onChange={(e) => set({ name: e.target.value })} inputProps={{ maxLength: 150 }} /></Grid>
                    <Grid item xs={12} md={4}>
                        <TextField select fullWidth label="Category" value={f.type} onChange={(e) => set({ type: e.target.value as EventType })}>
                            {TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
                        </TextField>
                    </Grid>
                </Grid>

                {section(<Schedule sx={{ fontSize: 16 }} />, 'When')}
                <Grid container spacing={2} sx={{ mb: 3 }}>
                    <Grid item xs={12} sm={6}><TextField fullWidth type="datetime-local" label="Starts" value={f.start} onChange={(e) => set({ start: e.target.value })} InputLabelProps={{ shrink: true }} /></Grid>
                    <Grid item xs={12} sm={6}><TextField fullWidth type="datetime-local" label="Ends" value={f.end} onChange={(e) => set({ end: e.target.value })} InputLabelProps={{ shrink: true }} inputProps={{ min: f.start || undefined }} /></Grid>
                    <Grid item xs={12} sm={6}><TextField fullWidth type="datetime-local" label="Registration deadline (optional)" value={f.deadline} onChange={(e) => set({ deadline: e.target.value })} InputLabelProps={{ shrink: true }} inputProps={{ max: f.start || undefined }} /></Grid>
                    <Grid item xs={12} sm={6}><TextField fullWidth type="number" label="Seats" value={f.capacity} onChange={(e) => set({ capacity: Number(e.target.value) })} inputProps={{ min: 1 }} /></Grid>
                </Grid>

                {section(<LocationOn sx={{ fontSize: 16 }} />, 'Where')}
                <Box sx={{ mb: 3 }}>
                    <TextField select fullWidth label="Venue" value={f.venue} onChange={(e) => set({ venue: e.target.value })}
                        SelectProps={{ MenuProps: { PaperProps: { sx: { maxHeight: 340 } } } }}>
                        <MenuItem value=""><em>No venue yet</em></MenuItem>
                        {venues.filter((v) => v.isAvailable || v.venueId === initial.venue).map((v) => (
                            <MenuItem key={v.venueId} value={v.venueId}>
                                <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 2 }}>
                                    <span>{v.name}</span>
                                    <Box component="span" sx={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>{v.location ? `${v.location} · ` : ''}{v.capacity} seats</Box>
                                </Box>
                            </MenuItem>
                        ))}
                        <MenuItem value={OTHER}>Somewhere else (online, outdoor…): no booking needed</MenuItem>
                    </TextField>
                    {f.venue === OTHER && (
                        <TextField fullWidth sx={{ mt: 1.5 }} label="Where?" placeholder="e.g. Online (Google Meet) or Main lawn" value={f.otherPlace} onChange={(e) => set({ otherPlace: e.target.value })} inputProps={{ maxLength: 150 }} />
                    )}
                    <Box sx={{ mt: 1.2, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        {statusChip}
                        {venueChanged && f.venue && f.venue !== OTHER && (
                            <Alert severity="info" sx={{ py: 0, width: '100%' }}>A new venue needs the admin's approval. Students see "Not yet decided" until then.</Alert>
                        )}
                        {!venueChanged && status === 'APPROVED' && (
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Keep this venue and the approval stays.</Typography>
                        )}
                    </Box>
                </Box>

                {section(<Notes sx={{ fontSize: 16 }} />, 'Details')}
                <TextField fullWidth multiline minRows={3} label="Description" value={f.description} onChange={(e) => set({ description: e.target.value })} sx={{ mb: 2 }} />
                <TextField fullWidth label="Poster image URL (optional)" value={f.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })} />
            </DialogContent>

            <DialogActions sx={{ px: 3, py: 2, gap: 1, flexWrap: 'wrap' }}>
                <Typography sx={{ flex: 1, fontSize: '0.8rem', color: 'var(--text-muted)', minWidth: 180 }}>
                    {changes.length ? `Changed: ${changes.join(', ')}. Registered students and members will be notified.` : 'No changes yet.'}
                </Typography>
                <Button onClick={onClose} disabled={saving} sx={{ textTransform: 'none' }}>Cancel</Button>
                <Button variant="contained" onClick={save} disabled={saving || changes.length === 0} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
                    sx={{ textTransform: 'none', fontWeight: 600, borderRadius: '12px', px: 3 }}>
                    {saving ? 'Saving…' : 'Save changes'}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
