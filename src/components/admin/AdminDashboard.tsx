import { BulkImportPanel } from './BulkImportPanel';
import { CalendarMonth, ViewList, UploadFile } from '@mui/icons-material';
import { UsersPanel } from './UsersPanel';
import { EventCalendar } from '../events/EventCalendar';
import React, { useEffect, useState } from 'react';
import {
    Box, Typography, Grid, Avatar, Skeleton, Tabs, Tab, Stack,
    Chip, IconButton, Dialog, DialogTitle,
    DialogContent, DialogActions, Button, CircularProgress, Alert,
    MenuItem, ToggleButtonGroup, ToggleButton,
} from '@mui/material';
import {
    Business, Groups, Event, Analytics, AdminPanelSettings,
    PendingActions, Cancel, CalendarToday, LocationOn, Edit, Delete,
    CheckCircle,
} from '@mui/icons-material';
import { isCampusEvent, venueLabel } from '../../utils/eventUtils';
import { venueRepository } from '../../repositories/venueRepository';
import { useAuth } from '../../context/AuthContext';
import { venueBookingService, VenueConflictError } from '../../services/venueBookingService';
import { EventRegistrationsDialog } from '../officer/EventRegistrationsDialog';
import { GlassCard, Badge, GradientButton, StyledInput } from '../shared/DesignSystem';
import { clubRepository } from '../../repositories/clubRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { catalogService } from '../../services/catalogService';
import { userRepository } from '../../repositories/userRepository';
import { adminService } from '../../services/adminService';
import {
    Event as ClubEvent,
    RequestStatus,
    EventType,
    UserRole,
    Venue,
} from '../../types';
import { PendingRequestsPanel } from './PendingRequestsPanel';
import { ClubManagement } from './ClubManagement';
import { useLocation, useNavigate } from 'react-router-dom';
import { Timestamp, deleteField } from 'firebase/firestore';

const CalendarImportDialog = React.lazy(() => import('./CalendarImportDialog').then((m) => ({ default: m.CalendarImportDialog })));
const AnalyticsDashboard = React.lazy(() => import('./AnalyticsDashboard').then((m) => ({ default: m.AnalyticsDashboard })));

// ─── Stat Card ───────────────────────────────────────────────────────────────
interface StatCardProps { icon: React.ReactNode; count: number; label: string; iconBg: string; iconColor: string; }
const StatCard: React.FC<StatCardProps> = ({ icon, count, label, iconBg, iconColor }) => (
    <GlassCard sx={{ p: { xs: 2, md: 2.5 }, display: 'flex', alignItems: 'center', gap: 1.8, height: '100%', boxSizing: 'border-box' }}>
        <Avatar sx={{ width: 48, height: 48, bgcolor: iconBg, color: iconColor, flexShrink: 0, '& svg': { fontSize: '1.6rem' } }}>{icon}</Avatar>
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: { xs: '1.6rem', md: '2rem' }, lineHeight: 1.05 }}>{count}</Typography>
            <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', lineHeight: 1.25 }}>{label}</Typography>
        </Box>
    </GlassCard>
);

// ─── Helper ──────────────────────────────────────────────────────────────────
const toMs = (ts: any) => ts?.toMillis?.() ?? 0;

const EVENT_TYPE_OPTIONS: { value: EventType; label: string }[] = [
    { value: EventType.WORKSHOP, label: '🛠 Workshop' },
    { value: EventType.SEMINAR, label: '🎓 Seminar' },
    { value: EventType.HACKATHON, label: '💻 Hackathon' },
    { value: EventType.COMPETITION, label: '🏆 Competition' },
    { value: EventType.SOCIAL_GATHERING, label: '🎉 Cultural / Social' },
    { value: EventType.MEETING, label: '📋 Technical / Meeting' },
];

// ─── Admin Event Card ────────────────────────────────────────────────────────
/** Edit dialog choice: a place that isn't in the venue list, so nothing is booked. */
const OTHER_PLACE = '__other';

interface AdminEventCardProps {
    event: ClubEvent;
    onEdit: (event: ClubEvent) => void;
    onDelete: (event: ClubEvent) => void;
    onRegistrations: (event: ClubEvent) => void;
}

const AdminEventCard: React.FC<AdminEventCardProps> = ({ event, onEdit, onDelete, onRegistrations }) => {
    const navigate = useNavigate();
    const now = Date.now();
    const upcoming = toMs(event.startTime) > now;
    const ongoing = !upcoming && (toMs(event.endTime) || toMs(event.startTime)) > now;
    const statusLabel = upcoming ? 'Upcoming' : ongoing ? 'Happening now' : 'Completed';
    const statusColor = upcoming ? '#2F7A52' : ongoing ? '#B42318' : '#6b7280';

    const fmtDate = (ts: any) =>
        ts?.toDate?.().toLocaleString('en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) ?? '—';

    return (
        <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
                <Box sx={{
                    width: { xs: '100%', sm: 6 },
                    minHeight: { xs: 4, sm: 'auto' },
                    background: upcoming ? 'var(--primary)' : ongoing ? '#B42318' : '#9ca3af',
                    flexShrink: 0,
                }} />
                <Box sx={{ p: 2.5, flexGrow: 1, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, alignItems: { md: 'center' }, gap: 2 }}>
                    <Box sx={{ flex: 1 }}>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 0.5 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '1rem' }}>{event.name}</Typography>
                            <Chip
                                label={statusLabel}
                                size="small"
                                sx={{ bgcolor: `${statusColor}18`, color: statusColor, fontWeight: 600, fontSize: '0.7rem', height: 20 }}
                            />
                            <Badge color="secondary">{event.type.replace('_', ' ')}</Badge>
                        </Box>
                        {(event as any).clubName && (
                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--accent-text)', fontWeight: 600, mb: 0.5 }}>
                                {(event as any).clubName}
                            </Typography>
                        )}
                        <Box sx={{ display: 'flex', gap: 2.5, flexWrap: 'wrap' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-secondary)', fontSize: '0.82rem', fontWeight: 500 }}>
                                <CalendarToday sx={{ fontSize: '1rem', color: 'var(--accent-text)' }} /> {fmtDate(event.startTime)}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-secondary)', fontSize: '0.82rem', fontWeight: 500 }}>
                                <LocationOn sx={{ fontSize: '1rem', color: 'var(--accent-text)' }} /> {venueLabel(event, 'TBD', { staff: true })}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-secondary)', fontSize: '0.82rem', fontWeight: 500 }}>
                                <Groups sx={{ fontSize: '1rem', color: 'var(--accent-text)' }} /> <strong>{event.registeredCount ?? 0}</strong> / {event.capacity} registered
                            </Box>
                        </Box>
                    </Box>
                    <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" sx={{ flexShrink: 0 }}>
                        {isCampusEvent(event) && (
                            <>
                                <Button size="small" startIcon={<Groups />} onClick={() => onRegistrations(event)} sx={{ textTransform: 'none', fontWeight: 600 }}>Registrations</Button>
                                <Button size="small" startIcon={<CheckCircle />} onClick={() => navigate(`/officer/attendance/${event.eventId}`)} sx={{ textTransform: 'none', fontWeight: 600 }}>Attendance</Button>
                            </>
                        )}
                        <IconButton onClick={() => onEdit(event)} sx={{ color: 'var(--accent-text)' }} title="Edit Event">
                            <Edit />
                        </IconButton>
                        <IconButton onClick={() => onDelete(event)} sx={{ color: '#B42318' }} title="Delete Event">
                            <Delete />
                        </IconButton>
                    </Stack>
                </Box>
            </Box>
        </GlassCard>
    );
};

// ─── Admin Events Panel ──────────────────────────────────────────────────────
interface AdminEventsPanelProps {
    events: ClubEvent[];
    onRefresh: () => void;
}

export const AdminEventsPanel: React.FC<AdminEventsPanelProps> = ({ events, onRefresh }) => {
    const now = Date.now();
    const [subTab, setSubTab] = useState(0);
    const [view, setView] = useState<'list' | 'calendar'>('list');
    const [deleteTarget, setDeleteTarget] = useState<ClubEvent | null>(null);
    const { user } = useAuth();
    const [editTarget, setEditTarget] = useState<ClubEvent | null>(null);
    const [editError, setEditError] = useState('');
    // Venue being edited: a listed venue's ID, OTHER_PLACE (typed in `place`) or '' for not decided.
    const [venuePick, setVenuePick] = useState({ venue: '', place: '' });
    const [venueStart, setVenueStart] = useState(venuePick);
    const [venues, setVenues] = useState<Venue[]>([]);
    const venueChanged = venuePick.venue !== venueStart.venue || (venuePick.venue === OTHER_PLACE && venuePick.place.trim() !== venueStart.place.trim());
    const pickedVenue = venues.find((v) => v.venueId === venuePick.venue);
    // Each open venue once by name (the list has some duplicates), always keeping the event's current one.
    const venueOptions = venues.filter((v) => v.venueId === venueStart.venue || (v.isAvailable
        && venues.find((o) => o.name === v.name && (o.isAvailable || o.venueId === venueStart.venue)) === v
        && !venues.some((o) => o.venueId === venueStart.venue && o.name === v.name)));
    const editing = !!editTarget;
    useEffect(() => {
        if (!editing) return;
        venueRepository.getAllVenues()
            .then((v) => setVenues([...v].sort((a, b) => a.name.localeCompare(b.name))))
            .catch(() => setEditError('Could not load the venue list. Close this and try again to change the venue.'));
    }, [editing]);
    const [regsTarget, setRegsTarget] = useState<ClubEvent | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [alertMsg, setAlertMsg] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

    const [editForm, setEditForm] = useState({
        name: '',
        description: '',
        type: EventType.WORKSHOP,
        capacity: 50,
        startTime: '',
        endTime: '',
        registrationDeadline: '',
        clubName: '',
    });

    const endMs = (e: ClubEvent) => toMs(e.endTime) || toMs(e.startTime);
    const live = events.filter(e => e.status !== 'CANCELLED');
    const ongoingEvents = live.filter(e => toMs(e.startTime) <= now && endMs(e) > now).sort((a, b) => endMs(a) - endMs(b));
    const upcomingEvents = live.filter(e => toMs(e.startTime) > now).sort((a, b) => toMs(a.startTime) - toMs(b.startTime));
    const completedEvents = live.filter(e => endMs(e) <= now).sort((a, b) => endMs(b) - endMs(a));
    const lists = [ongoingEvents, upcomingEvents, completedEvents];
    const listNames = ['ongoing', 'upcoming', 'completed'];
    const shown = lists[subTab] || [];

    const showAlert = (type: 'success' | 'error', msg: string) => {
        setAlertMsg({ type, msg });
        setTimeout(() => setAlertMsg(null), 4000);
    };

    /** "yyyy-mm-ddThh:mm" in the viewer's own time zone, for datetime-local inputs. */
    const localInput = (d: Date) => {
        const p = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    const handleEditOpen = (event: ClubEvent) => {
        const bookedId = event.venueId && event.venueId !== 'default-venue' && (event as any).venueStatus !== 'REJECTED' ? event.venueId : '';
        const place = bookedId ? '' : (event.location || '').trim();
        const pick = { venue: bookedId || (place ? OTHER_PLACE : ''), place };
        setVenuePick(pick); setVenueStart(pick); setEditError('');
        setEditTarget(event);
        setEditForm({
            name: event.name,
            description: event.description,
            type: event.type,
            capacity: event.capacity,
            startTime: localInput(event.startTime.toDate()),
            endTime: localInput(event.endTime.toDate()),
            registrationDeadline: event.registrationDeadline
                ? localInput(event.registrationDeadline.toDate())
                : '',
            clubName: (event as any).clubName || '',
        });
    };

    const handleSaveEdit = async () => {
        if (!editTarget || !user) return;
        setEditError('');
        const start = new Date(editForm.startTime), end = new Date(editForm.endTime);
        if (!editForm.name?.trim()) return setEditError('Add an event name.');
        if (isNaN(start.getTime()) || isNaN(end.getTime())) return setEditError('Set both the start and end time.');
        if (end <= start) return setEditError('The end time must be after the start time.');
        if (venuePick.venue === OTHER_PLACE && !venuePick.place.trim()) return setEditError('Type the place, or choose a venue.');
        setSaving(true);
        try {
            // Firestore rejects undefined: an emptied deadline is removed, an emptied club name keeps the old one.
            const details = {
                ...editForm,
                name: editForm.name.trim(),
                startTime: Timestamp.fromDate(start),
                endTime: Timestamp.fromDate(end),
                registrationDeadline: editForm.registrationDeadline
                    ? Timestamp.fromDate(new Date(editForm.registrationDeadline))
                    : (deleteField() as any),
                clubName: editForm.clubName?.trim() || editTarget.clubName || '',
            };
            await venueBookingService.saveEventAsAdmin({
                event: editTarget, details, title: details.name, start, end, adminId: user.userId,
                timeChanged: editForm.startTime !== localInput(editTarget.startTime.toDate()) || editForm.endTime !== localInput(editTarget.endTime.toDate()),
                venue: !venueChanged ? null : venuePick.venue === OTHER_PLACE ? { place: venuePick.place.trim().slice(0, 150) } : venuePick.venue ? { venueId: venuePick.venue } : { place: '' },
                expectedAttendees: Number(editForm.capacity) || undefined,
            });
            setEditTarget(null);
            catalogService.refreshShared().catch(() => undefined);
            showAlert('success', venueChanged ? 'Event updated and the venue was changed. Registered students are being notified.' : 'Event updated successfully!');
            onRefresh();
        } catch (err: any) {
            console.error(err);
            const free = err instanceof VenueConflictError ? err.alternatives.venues.slice(0, 3).map((v) => v.name).join(', ') : '';
            setEditError(`Nothing was saved. ${err?.message || 'The event could not be updated.'}${free ? ` Free at that time: ${free}.` : ''}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await eventRepository.deleteEvent(deleteTarget.eventId);
            catalogService.refreshShared().catch(() => undefined);
            setDeleteTarget(null);
            showAlert('success', `"${deleteTarget.name}" deleted.`);
            onRefresh();
        } catch (err) {
            showAlert('error', 'Failed to delete event.');
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Box>
            {alertMsg && (
                <Alert severity={alertMsg.type} sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setAlertMsg(null)}>
                    {alertMsg.msg}
                </Alert>
            )}

            {/* View switch + status tabs */}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-light)', mb: 3 }}>
                {view === 'list' ? (
                    <Tabs
                        value={subTab}
                        onChange={(_, v) => setSubTab(v)}
                        variant="scrollable"
                        sx={{
                            '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-muted)', '&.Mui-selected': { color: 'var(--accent-text)' } },
                            '& .MuiTabs-indicator': { background: 'var(--primary)', height: 2 },
                        }}
                    >
                        <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', background: '#B42318', boxShadow: '0 0 0 3px rgba(239,68,68,.2)' }} />Happening now<Chip label={ongoingEvents.length} size="small" sx={{ height: 18, fontSize: '0.7rem', fontWeight: 600, bgcolor: '#B42318', color: '#fff' }} /></Box>} />
                        <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CalendarToday sx={{ fontSize: '1rem' }} />Upcoming<Chip label={upcomingEvents.length} size="small" sx={{ height: 18, fontSize: '0.7rem', fontWeight: 600, bgcolor: 'var(--primary)', color: '#fff' }} /></Box>} />
                        <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CheckCircle sx={{ fontSize: '1rem' }} />Completed<Chip label={completedEvents.length} size="small" sx={{ height: 18, fontSize: '0.7rem', fontWeight: 600, bgcolor: '#6b7280', color: '#fff' }} /></Box>} />
                    </Tabs>
                ) : <Typography sx={{ fontWeight: 600, py: 1.5 }}>All events by date</Typography>}
                <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, v) => v && setView(v)} sx={{ mb: 1 }}>
                    <ToggleButton value="list" sx={{ textTransform: 'none', gap: 0.6, px: 1.5 }}><ViewList fontSize="small" />List</ToggleButton>
                    <ToggleButton value="calendar" sx={{ textTransform: 'none', gap: 0.6, px: 1.5 }}><CalendarMonth fontSize="small" />Calendar</ToggleButton>
                </ToggleButtonGroup>
            </Box>

            {view === 'calendar' ? <EventCalendar events={events} onEdit={(e) => handleEditOpen(e as ClubEvent)} /> : (
            <Grid container spacing={2.5}>
                {shown.length === 0 ? (
                    <Grid item xs={12}>
                        <GlassCard>
                            <Box sx={{ textAlign: 'center', py: 8 }}>
                                <Event sx={{ fontSize: '3rem', color: 'var(--text-dim)', mb: 2 }} />
                                <Typography sx={{ color: 'var(--text-muted)' }}>
                                    No {listNames[subTab]} events.
                                </Typography>
                            </Box>
                        </GlassCard>
                    </Grid>
                ) : (
                    shown.map(event => (
                        <Grid item xs={12} key={event.eventId}>
                            <AdminEventCard
                                event={event}
                                onEdit={handleEditOpen}
                                onDelete={setDeleteTarget}
                                onRegistrations={setRegsTarget}
                            />
                        </Grid>
                    ))
                )}
            </Grid>
            )}

            <EventRegistrationsDialog event={regsTarget} onClose={() => setRegsTarget(null)} showAttendance />

            {/* Edit Dialog */}
            <Dialog
                open={!!editTarget}
                onClose={() => setEditTarget(null)}
                maxWidth="md"
                fullWidth
                PaperProps={{ sx: { background: 'var(--bg-main)', border: '1px solid var(--border-glass)', borderRadius: 4, color: 'var(--text-main)' } }}
            >
                <DialogTitle sx={{ 
                    fontWeight: 600, 
                    borderBottom: '1px solid var(--border-glass)', 
                    pb: 2,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    fontSize: '1.4rem'
                }}>
                    <Box sx={{ 
                        fontSize: '1.8rem', 
                        display: 'flex', 
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 44,
                        height: 44,
                        borderRadius: '10px',
                        background: 'rgba(245,165,36,0.1)',
                        color: 'var(--accent-gold)'
                    }}>
                        ✏️
                    </Box>
                    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                        <Typography variant="h6" sx={{ fontWeight: 600, color: 'var(--text-main)', lineHeight: 1.2 }}>
                            Edit Event Details
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                            Administrative override for event information
                        </Typography>
                    </Box>
                </DialogTitle>
                <DialogContent sx={{ mt: 2 }}>
                    <Grid container spacing={2.5}>
                        <Grid item xs={12}>
                            <StyledInput fullWidth label="Event Name" value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} />
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <StyledInput select fullWidth label="Category" value={editForm.type} onChange={e => setEditForm({ ...editForm, type: e.target.value as EventType })}>
                                {EVENT_TYPE_OPTIONS.map(opt => <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>)}
                            </StyledInput>
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <StyledInput 
                                fullWidth label="Club Name (optional)" 
                                value={editForm.clubName} 
                                onChange={e => setEditForm({ ...editForm, clubName: e.target.value })}
                                placeholder="Edit organizer club name"
                            />
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <StyledInput
                                select fullWidth label="Venue"
                                value={venuePick.venue}
                                onChange={e => setVenuePick({ ...venuePick, venue: e.target.value })}
                                InputLabelProps={{ shrink: true }}
                                SelectProps={{ displayEmpty: true, MenuProps: { PaperProps: { sx: { maxHeight: 340 } } } }}
                                helperText={
                                    pickedVenue && Number(editForm.capacity) > pickedVenue.capacity ? `${pickedVenue.name} seats ${pickedVenue.capacity}, fewer than the ${editForm.capacity} participants allowed.`
                                        : venueChanged && pickedVenue ? 'It will be booked for this event when you save, and the old venue is freed.'
                                            : !venueChanged && venuePick.venue && (editTarget as any)?.venueStatus === 'PENDING' ? 'The club asked for this venue. Approve it in Requests, or choose another one here.'
                                                : undefined
                                }
                            >
                                <MenuItem value="">Not decided yet</MenuItem>
                                {venuePick.venue && venuePick.venue !== OTHER_PLACE && !pickedVenue && (
                                    <MenuItem value={venuePick.venue}>{editTarget?.location || (editTarget as any)?.requestedVenueName || 'Current venue'}</MenuItem>
                                )}
                                {venueOptions.map(v => (
                                    <MenuItem key={v.venueId} value={v.venueId}>{v.name}{v.capacity ? ` (${v.capacity} seats)` : ''}</MenuItem>
                                ))}
                                <MenuItem value={OTHER_PLACE}>Another place (type it)</MenuItem>
                            </StyledInput>
                            {venuePick.venue === OTHER_PLACE && (
                                <StyledInput fullWidth sx={{ mt: 2 }} label="Place" placeholder="e.g. Main ground" value={venuePick.place} onChange={e => setVenuePick({ ...venuePick, place: e.target.value })} inputProps={{ maxLength: 150 }} />
                            )}
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <StyledInput fullWidth type="datetime-local" label="Start Time" value={editForm.startTime} onChange={e => setEditForm({ ...editForm, startTime: e.target.value })} InputLabelProps={{ shrink: true }} />
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <StyledInput fullWidth type="datetime-local" label="End Time" value={editForm.endTime} onChange={e => setEditForm({ ...editForm, endTime: e.target.value })} InputLabelProps={{ shrink: true }} />
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <StyledInput fullWidth type="number" label="Max Participants" value={editForm.capacity} onChange={e => setEditForm({ ...editForm, capacity: Number(e.target.value) })} />
                        </Grid>
                        <Grid item xs={12} md={6}>
                            <StyledInput fullWidth type="datetime-local" label="Registration Deadline (optional)" value={editForm.registrationDeadline} onChange={e => setEditForm({ ...editForm, registrationDeadline: e.target.value })} InputLabelProps={{ shrink: true }} />
                        </Grid>
                        <Grid item xs={12}>
                            <StyledInput fullWidth multiline rows={3} label="Description" value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} />
                        </Grid>
                    </Grid>
                </DialogContent>
                {editError && <Alert severity="error" sx={{ mx: 3, mb: 2 }}>{editError}</Alert>}
                <DialogActions sx={{ p: 3, borderTop: '1px solid var(--border-glass)', gap: 1 }}>
                    <Button onClick={() => setEditTarget(null)} sx={{ color: 'var(--text-dim)', textTransform: 'none' }}>Cancel</Button>
                    <GradientButton onClick={handleSaveEdit} disabled={saving}>
                        {saving && <CircularProgress size={16} color="inherit" sx={{ mr: 1 }} />}
                        Save Changes
                    </GradientButton>
                </DialogActions>
            </Dialog>

            {/* Delete Dialog */}
            <Dialog
                open={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                PaperProps={{ sx: { background: 'var(--bg-main)', border: '1px solid var(--border-glass)', borderRadius: 4, color: 'var(--text-main)', minWidth: 340 } }}
            >
                <DialogTitle sx={{ fontWeight: 600 }}>Delete Event?</DialogTitle>
                <DialogContent>
                    <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        Are you sure you want to permanently delete <strong>"{deleteTarget?.name}"</strong>? 
                        This action is irreversible and will remove all associated RSVPs.
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ p: 2.5, gap: 1 }}>
                    <Button onClick={() => setDeleteTarget(null)} sx={{ color: 'var(--text-dim)', textTransform: 'none' }}>Cancel</Button>
                    <Button
                        variant="contained"
                        onClick={handleDelete}
                        disabled={deleting}
                        sx={{ bgcolor: '#B42318', '&:hover': { bgcolor: '#B42318' }, textTransform: 'none', fontWeight: 600, borderRadius: '8px' }}
                    >
                        {deleting && <CircularProgress size={16} color="inherit" sx={{ mr: 1 }} />}
                        Delete
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};

// Old console links (?tab=...) now open the section where that content lives.
const LEGACY_TABS: Record<string, string> = {
    requests: '/admin/requests',
    rejected: '/admin/requests?view=rejected',
    clubs: '/admin/clubs',
    events: '/admin/events',
    users: '/admin/users',
    activity: '/profile?tab=activity',
    settings: '/profile?tab=app',
    health: '/profile?tab=health',
    moderation: '/help?tab=reports',
    announcements: '/messages?tab=announcements',
};

/** Page heading used by every admin section. */
export const AdminPageHeader: React.FC<{ icon: React.ReactNode; title: string; subtitle: string; actions?: React.ReactNode }> = ({ icon, title, subtitle, actions }) => (
    <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ width: 46, height: 46, borderRadius: '14px', background: 'var(--indigo-soft)', color: 'var(--accent-text)', display: 'grid', placeItems: 'center', flexShrink: 0, border: '1.5px solid var(--border-light)' }}>
                {icon}
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="h4" sx={{ fontWeight: 600, letterSpacing: '-0.02em', fontSize: { xs: '1.5rem', sm: '2rem' } }}>{title}</Typography>
                <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>{subtitle}</Typography>
            </Box>
        </Box>
        {actions}
    </Box>
);

const QuickLink: React.FC<{ icon: React.ReactNode; title: string; detail: string; onClick: () => void; highlight?: boolean }> = ({ icon, title, detail, onClick, highlight }) => (
    <Box
        component="button"
        type="button"
        onClick={onClick}
        sx={{
            all: 'unset', boxSizing: 'border-box', cursor: 'pointer', width: '100%', p: 2.2, borderRadius: '16px',
            display: 'flex', alignItems: 'center', gap: 1.5,
            background: highlight ? 'var(--sun-soft)' : 'var(--bg-card)', border: '1px solid var(--line-strong)', boxShadow: 'var(--pop-shadow-sm)',
            transition: 'transform .15s ease, box-shadow .15s ease',
            '&:hover': { transform: 'translate(-2px,-2px)', boxShadow: 'var(--pop-shadow)' },
            '&:focus-visible': { outline: '3px solid var(--indigo)', outlineOffset: 2 },
        }}
    >
        <Box sx={{ width: 42, height: 42, borderRadius: '12px', display: 'grid', placeItems: 'center', background: 'var(--indigo-soft)', color: 'var(--accent-text)', flexShrink: 0 }}>{icon}</Box>
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 600, color: 'var(--ink)' }}>{title}</Typography>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{detail}</Typography>
        </Box>
    </Box>
);

/** Admin → Dashboard: the campus at a glance, plus shortcuts to each admin section. */
export const AdminDashboard: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const [clubCount, setClubCount] = useState(0);
    const [events, setEvents] = useState<ClubEvent[]>([]);
    const [studentCount, setStudentCount] = useState<number>(0);
    const [loading, setLoading] = useState(true);
    const [pendingCount, setPendingCount] = useState(0);
    const [error, setError] = useState<string | null>(null);

    // Old links like /admin/dashboard?tab=requests open the new section.
    useEffect(() => {
        const t = new URLSearchParams(location.search).get('tab');
        if (t && LEGACY_TABS[t]) navigate(LEGACY_TABS[t], { replace: true });
    }, [location.search, navigate]);

    useEffect(() => {
        (async () => {
            try {
                const [clubList, eventList, userCount] = await Promise.allSettled([
                    clubRepository.getAllClubs(),
                    eventRepository.getAllEvents(),
                    userRepository.countUsers(UserRole.STUDENT), // aggregation: ~1 read per 1,000 users
                ]);
                if (clubList.status === 'fulfilled') setClubCount(clubList.value.length);
                if (eventList.status === 'fulfilled') setEvents(eventList.value);
                if (userCount.status === 'fulfilled') setStudentCount(userCount.value);
                if ([clubList, eventList, userCount].some((r) => r.status === 'rejected')) setError('Some numbers could not be loaded.');
            } finally {
                setLoading(false);
            }
        })();
        adminService.getPendingOfficerRequests().then(r => setPendingCount(r.length)).catch(() => { });
    }, []);

    if (loading) {
        return (
            <Box sx={{ p: 2 }}>
                <Skeleton height={60} sx={{ mb: 2 }} />
                <Skeleton height={120} sx={{ mb: 2 }} />
                <Skeleton height={400} />
            </Box>
        );
    }

    const now = Date.now();
    const ongoing = events.filter(e => e.status !== 'CANCELLED' && toMs(e.startTime) <= now && (toMs(e.endTime) || toMs(e.startTime)) > now).length;
    const upcoming = events.filter(e => e.status !== 'CANCELLED' && toMs(e.startTime) > now).length;

    return (
        <Box>
            <AdminPageHeader
                icon={<AdminPanelSettings />}
                title="Admin dashboard"
                subtitle="The campus at a glance"
                actions={<GradientButton startIcon={<Analytics />} size="small" onClick={() => navigate('/reports')}>Reports</GradientButton>}
            />
            {error && <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert>}

            {pendingCount > 0 && (
                <Box sx={{ mb: 3 }}>
                    <QuickLink highlight icon={<PendingActions />} title={`${pendingCount} pending ${pendingCount === 1 ? 'request' : 'requests'}`} detail="Club officer applications waiting for you. Open Requests to review." onClick={() => navigate('/admin/requests')} />
                </Box>
            )}

            <Grid container spacing={2.5} sx={{ mb: 3 }}>
                <Grid item xs={6} md={3}><StatCard icon={<Business fontSize="large" />} count={clubCount} label="Clubs" iconBg="rgba(163, 19, 63,0.10)" iconColor="var(--primary)" /></Grid>
                <Grid item xs={6} md={3}><StatCard icon={<Groups fontSize="large" />} count={studentCount} label="Students" iconBg="rgba(163, 19, 63,0.10)" iconColor="#A3133F" /></Grid>
                <Grid item xs={6} md={3}><StatCard icon={<Event fontSize="large" />} count={ongoing} label="Happening now" iconBg="rgba(239,68,68,0.10)" iconColor="#B42318" /></Grid>
                <Grid item xs={6} md={3}><StatCard icon={<CalendarToday fontSize="large" />} count={upcoming} label="Upcoming events" iconBg="rgba(245,165,36,0.10)" iconColor="var(--accent-gold)" /></Grid>
            </Grid>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(2, minmax(0,1fr))', lg: 'repeat(4, minmax(0,1fr))' }, gap: 2, mb: 4 }}>
                <QuickLink icon={<PendingActions />} title="Requests" detail="Pending and rejected applications" onClick={() => navigate('/admin/requests')} />
                <QuickLink icon={<Event />} title="Events monitoring" detail="Calendar, live, upcoming, completed" onClick={() => navigate('/admin/events')} />
                <QuickLink icon={<Groups />} title="Users" detail="Filter by branch, role, club" onClick={() => navigate('/admin/users')} />
                <QuickLink icon={<Business />} title="Clubs" detail="Create clubs and import in bulk" onClick={() => navigate('/admin/clubs')} />
            </Box>

            <React.Suspense fallback={<Skeleton variant="rounded" height={240} />}>
                <AnalyticsDashboard />
            </React.Suspense>
        </Box>
    );
};

/** Admin → Requests: club officer applications, pending and rejected. */
export const AdminRequestsPage: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const view = new URLSearchParams(location.search).get('view') === 'rejected' ? 'rejected' : 'pending';
    const [pendingCount, setPendingCount] = useState(0);
    useEffect(() => { adminService.getPendingOfficerRequests().then(r => setPendingCount(r.length)).catch(() => { }); }, []);
    return (
        <Box>
            <AdminPageHeader icon={<PendingActions />} title="Requests" subtitle="Applications to become a club officer" />
            <Tabs
                value={view}
                onChange={(_, v) => navigate(v === 'rejected' ? '/admin/requests?view=rejected' : '/admin/requests', { replace: true })}
                sx={{ mb: 3, borderBottom: '2px solid var(--border-light)', '& .MuiTab-root': { textTransform: 'none', fontWeight: 600 } }}
            >
                <Tab value="pending" label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><PendingActions sx={{ fontSize: '1.1rem' }} />Pending{pendingCount > 0 && <Chip label={pendingCount} size="small" sx={{ height: 18, fontSize: '0.7rem', fontWeight: 600, bgcolor: 'var(--accent-gold)', color: '#fff' }} />}</Box>} />
                <Tab value="rejected" label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><Cancel sx={{ fontSize: '1.1rem' }} />Rejected</Box>} />
            </Tabs>
            {view === 'pending'
                ? <PendingRequestsPanel key="pending" onPendingCountChange={setPendingCount} filterStatus={RequestStatus.PENDING} />
                : <PendingRequestsPanel key="rejected" onPendingCountChange={setPendingCount} filterStatus={RequestStatus.REJECTED} />}
        </Box>
    );
};

/** Admin → Events monitoring: every club's events as a calendar or as live / upcoming / completed lists. */
export const AdminEventsMonitorPage: React.FC = () => {
    const [events, setEvents] = useState<ClubEvent[] | null>(null);
    const [importOpen, setImportOpen] = useState(false);
    const load = () => eventRepository.getAllEvents().then(setEvents).catch(() => setEvents([]));
    useEffect(() => { load(); }, []);
    return (
        <Box>
            <AdminPageHeader icon={<Event />} title="Events monitoring" subtitle="Every club's events: see, edit or remove them"
                actions={<GradientButton startIcon={<UploadFile />} onClick={() => setImportOpen(true)}>Import calendar PDF</GradientButton>} />
            {events === null ? <Skeleton variant="rounded" height={400} /> : <AdminEventsPanel events={events} onRefresh={load} />}
            {importOpen && (
                <React.Suspense fallback={null}>
                    <CalendarImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={load} existingEvents={events || []} />
                </React.Suspense>
            )}
        </Box>
    );
};

/** Admin → Clubs: add clubs one by one or import many at once. */
export const AdminClubsPage: React.FC = () => (
    <Box>
        <AdminPageHeader icon={<Business />} title="Clubs" subtitle="Create clubs, assign managers, import in bulk" />
        <ClubManagement />
        <BulkImportPanel />
    </Box>
);

/** Admin → Users: find and filter people; change roles; disable accounts. */
export const AdminUsersPage: React.FC = () => (
    <Box>
        <AdminPageHeader icon={<Groups />} title="Users" subtitle="Filter by role, branch, club or status" />
        <UsersPanel />
    </Box>
);
