import { registrationService } from '../../services/registrationService';
import React, { useEffect, useState, useCallback } from 'react';
import {
    Box, Typography, Grid, Skeleton, Tabs, Tab, Chip, Stack,
    Dialog, DialogTitle, DialogContent, DialogActions, Button,
    CircularProgress, Alert, InputAdornment, TextField, IconButton,
} from '@mui/material';
import {
    CalendarToday, AccessTime, Groups, CheckCircle, Cancel as CancelIcon,
    Event as EventIcon, HowToReg, Feedback, LocationOn, Search, Add,
    Edit, Delete,
} from '@mui/icons-material';
import { GlassCard, Badge, GradientButton } from '../shared/DesignSystem';
import { eventRepository } from '../../repositories/eventRepository';
import { rsvpRepository } from '../../repositories/rsvpRepository';
import { Event, RSVP, RSVPStatus, UserRole, EventStatus, ClubRole } from '../../types';
import { clubService } from '../../services/clubService';
import { useAuth } from '../../context/AuthContext';
import { Timestamp } from 'firebase/firestore';
import { catalogService } from '../../services/catalogService';
import { EventCalendar } from './EventCalendar';
import { EventEditDialog } from './EventEditDialog';
import { usePendingVenues } from '../../hooks/usePendingVenues';
import { ManageOngoingEvents } from '../officer/ManageOngoingEvents';
import { ViewList, CalendarMonth } from '@mui/icons-material';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { isEventStarted, isEventCompleted, isRegistrationClosed, venueLabel, isCampusEvent, isYearlyCalendarEvent } from '../../utils/eventUtils';

// ─── Types ───────────────────────────────────────────────────────────────────
type TabId = 0 | 1 | 2 | 3 | 4; // 0=Upcoming, 3=Ongoing, 1=Registered, 2=Completed, 4=Event calendar (all events)

const TYPE_COLORS: Record<string, string> = {
    WORKSHOP: '#A3133F',
    HACKATHON: '#A3133F',
    SEMINAR: '#2F7A52',
    SOCIAL_GATHERING: '#D5587A',
    MEETING: '#B07A12',
    COMPETITION: '#B42318',
    CULTURAL: '#f97316',
    TECHNICAL: '#0891b2',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────
const toMs = (ts: Timestamp | any) => ts?.toMillis?.() ?? 0;

const fmt = (ts: Timestamp, opts: Intl.DateTimeFormatOptions) =>
    ts.toDate().toLocaleString('en-US', opts);

const fmtDate = (ts: Timestamp) =>
    fmt(ts, { day: 'numeric', month: 'short', year: 'numeric' });

const fmtTime = (ts: Timestamp) =>
    fmt(ts, { hour: '2-digit', minute: '2-digit' });

const remaining = (event: Event) =>
    Math.max(0, event.capacity - (event.registeredCount ?? 0));

// ─── Event Card (Upcoming) ──────────────────────────────────────────────────
interface UpcomingCardProps {
    event: Event;
    registeredIds: Set<string>;
    onRegister: (event: Event) => void;
    registering: string | null;
    userRole?: UserRole;
    onEdit?: (event: Event) => void;
    onDelete?: (event: Event) => void;
    onCancel?: (rsvp: RSVP, event: Event) => void;
    onGetRSVP?: (eventId: string) => RSVP | undefined;
    joinedClubIds: Set<string>;
    onJoinClub: (clubId: string) => void;
    joiningClubId: string | null;
}

const UpcomingCard: React.FC<UpcomingCardProps> = ({ event, registeredIds, onRegister, registering, userRole, onEdit, onDelete, onCancel, onGetRSVP, joinedClubIds, onJoinClub, joiningClubId }) => {
    const typeColor = TYPE_COLORS[event.type] || '#A3133F';
    const seats = remaining(event);
    const isRegistered = registeredIds.has(event.eventId);
    const isFull = seats === 0 && !isRegistered;
    const isLoading = registering === event.eventId;
    const campus = isCampusEvent(event);
    const hasJoined = campus || joinedClubIds.has(event.clubId); // campus events have no club to join
    const isStudent = userRole === UserRole.STUDENT;
    const isJoining = joiningClubId === event.clubId;

    return (
        <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
                {/* Poster / date block */}
                {event.imageUrl ? (
                    <Box
                        component="img"
                        src={event.imageUrl}
                        alt={event.name}
                        sx={{
                            width: { xs: '100%', sm: 160 },
                            height: { xs: 140, sm: 'auto' },
                            objectFit: 'cover',
                            flexShrink: 0,
                        }}
                    />
                ) : (
                    <Box sx={{
                        width: { xs: '100%', sm: 100 },
                        minHeight: { xs: 70, sm: 'auto' },
                        background: `linear-gradient(160deg, ${typeColor} 0%, ${typeColor}cc 100%)`,
                        display: 'flex', flexDirection: 'column',
                        alignItems: 'center', justifyContent: 'center',
                        py: 2, flexShrink: 0, color: 'white',
                    }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '2rem', lineHeight: 1 }}>
                            {event.startTime.toDate().getDate()}
                        </Typography>
                        <Typography sx={{ fontWeight: 600, fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '1px' }}>
                            {event.startTime.toDate().toLocaleString('default', { month: 'short' })}
                        </Typography>
                    </Box>
                )}

                {/* Content */}
                <Box sx={{ p: 2.5, flexGrow: 1, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, alignItems: { md: 'flex-start' } }}>
                    <Box sx={{ flex: 1 }}>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 0.8 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '1rem', color: 'var(--text-main)' }}>
                                {event.name}
                            </Typography>
                            <Badge color="secondary">{event.type.replace('_', ' ')}</Badge>
                            {isFull && <Badge color="primary">FULL</Badge>}
                        </Box>

                        {event.clubName && (
                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--accent-text)', fontWeight: 600, mb: 0.8 }}>
                                {event.clubName}
                            </Typography>
                        )}

                        <Box sx={{ display: 'flex', gap: 2.5, mb: 1, flexWrap: 'wrap' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                <CalendarToday sx={{ fontSize: '0.9rem' }} /> {fmtDate(event.startTime)}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                <AccessTime sx={{ fontSize: '0.9rem' }} /> {fmtTime(event.startTime)}
                                {event.endTime && ` – ${fmtTime(event.endTime)}`}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                <LocationOn sx={{ fontSize: '0.9rem' }} /> {venueLabel(event, 'TBD')}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: seats > 10 ? '#2F7A52' : seats > 0 ? '#9A6A0E' : '#B42318', fontSize: '0.8rem', fontWeight: 600 }}>
                                <Groups sx={{ fontSize: '0.9rem' }} />
                                {seats > 0 ? `${seats} seats left` : 'No seats available'} / {event.capacity} max
                            </Box>
                        </Box>

                        <Typography sx={{
                            color: 'var(--text-secondary)', fontSize: '0.83rem',
                            display: '-webkit-box', WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}>
                            {event.description}
                        </Typography>
                    </Box>

                    <Box sx={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: { xs: 'flex-start', md: 'flex-end' }, gap: 1.5, mt: { xs: 1, md: 0 } }}>
                        {/* Management Actions for Officers/Admins */}
                        {((userRole === UserRole.CLUB_OFFICER && !campus) || userRole === UserRole.ADMINISTRATOR) && (
                            <Stack direction="row" spacing={1}>
                                <IconButton 
                                    size="small" 
                                    onClick={() => onEdit?.(event)} 
                                    sx={{ color: 'var(--accent-text)', bgcolor: 'rgba(163, 19, 63,0.05)', '&:hover': { bgcolor: 'rgba(163, 19, 63,0.1)' } }}
                                    title="Edit Event"
                                >
                                    <Edit sx={{ fontSize: '1.2rem' }} />
                                </IconButton>
                                <IconButton 
                                    size="small" 
                                    onClick={() => onDelete?.(event)} 
                                    sx={{ color: '#B42318', bgcolor: 'rgba(239,68,68,0.05)', '&:hover': { bgcolor: 'rgba(239,68,68,0.1)' } }}
                                    title="Delete Event"
                                >
                                    <Delete sx={{ fontSize: '1.2rem' }} />
                                </IconButton>
                            </Stack>
                        )}

                        {isRegistered ? (
                            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 1 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, color: '#2F7A52', fontSize: '0.85rem', fontWeight: 600 }}>
                                    <CheckCircle sx={{ fontSize: '1.1rem' }} /> Registered
                                </Box>
                                <Button
                                    size="small"
                                    color="error"
                                    onClick={() => {
                                        const rsvp = registeredIds.has(event.eventId) ? onGetRSVP?.(event.eventId) : null;
                                        if (rsvp) onCancel?.(rsvp, event);
                                    }}
                                    disabled={isLoading}
                                    sx={{ 
                                        textTransform: 'none', 
                                        fontSize: '0.75rem', 
                                        p: 0, 
                                        minWidth: 0,
                                        '&:hover': { background: 'transparent', textDecoration: 'underline' }
                                    }}
                                >
                                    Cancel Registration?
                                </Button>
                            </Box>
                        ) : (
                            !(userRole === UserRole.CLUB_OFFICER || userRole === UserRole.ADMINISTRATOR) && (
                                <>
                                    {isRegistrationClosed(event) ? (
                                        <Button
                                            size="small"
                                            disabled
                                            variant="outlined"
                                            sx={{
                                                textTransform: 'none',
                                                fontWeight: 600,
                                                fontSize: '0.78rem',
                                                borderColor: 'var(--border-light)',
                                                color: 'var(--text-muted)'
                                            }}
                                        >
                                            Registration Closed (Event Started)
                                        </Button>
                                    ) : (!isStudent || hasJoined) ? (
                                        <GradientButton
                                            startIcon={isLoading ? <CircularProgress size={14} color="inherit" /> : <HowToReg />}
                                            onClick={() => onRegister(event)}
                                            disabled={isFull || isLoading}
                                            size="small"
                                        >
                                            {isLoading ? 'Registering…' : 'Register'}
                                        </GradientButton>
                                    ) : (
                                        <Stack direction="row" spacing={1}>
                                            <Button
                                                size="small"
                                                variant="contained"
                                                onClick={() => onJoinClub(event.clubId)}
                                                disabled={isJoining}
                                                sx={{ 
                                                    textTransform: 'none', 
                                                    fontWeight: 600, 
                                                    fontSize: '0.75rem',
                                                    bgcolor: 'var(--primary)',
                                                    '&:hover': { bgcolor: 'var(--primary-dark)' }
                                                }}
                                            >
                                                {isJoining ? 'Joining...' : 'Join Club'}
                                            </Button>
                                            <Button
                                                size="small"
                                                disabled
                                                sx={{ textTransform: 'none', fontWeight: 600, fontSize: '0.75rem' }}
                                            >
                                                Register (Join club first)
                                            </Button>
                                        </Stack>
                                    )}
                                </>
                            )
                        )}
                    </Box>
                </Box>
            </Box>
        </GlassCard>
    );
};

// ─── Event Card (Registered) ────────────────────────────────────────────────
interface RegisteredCardProps {
    event: Event;
    rsvp: RSVP;
    onCancel: (rsvp: RSVP, event: Event) => void;
    cancelling: string | null;
}

const RegisteredCard: React.FC<RegisteredCardProps> = ({ event, rsvp, onCancel, cancelling }) => {
    const typeColor = TYPE_COLORS[event.type] || '#A3133F';
    const isLoading = cancelling === rsvp.rsvpId;

    const statusColor = rsvp.status === RSVPStatus.CONFIRMED ? '#2F7A52' : rsvp.status === RSVPStatus.WAITLISTED ? '#9A6A0E' : '#B42318';
    const statusLabel = rsvp.status === RSVPStatus.CONFIRMED ? 'Confirmed' : rsvp.status === RSVPStatus.WAITLISTED ? 'Waitlisted' : 'Cancelled';

    return (
        <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
                <Box sx={{
                    width: { xs: '100%', sm: 8 }, minHeight: { xs: 6, sm: 'auto' },
                    background: typeColor, flexShrink: 0,
                }} />
                <Box sx={{ p: 2.5, flexGrow: 1, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, alignItems: { md: 'center' } }}>
                    <Box sx={{ flex: 1 }}>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 0.6 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '1rem' }}>{event.name}</Typography>
                            <Chip
                                label={statusLabel}
                                size="small"
                                sx={{ bgcolor: `${statusColor}18`, color: statusColor, fontWeight: 600, fontSize: '0.72rem', height: 22 }}
                            />
                        </Box>
                        {event.clubName && (
                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--accent-text)', fontWeight: 600, mb: 0.6 }}>
                                {event.clubName}
                            </Typography>
                        )}
                        <Box sx={{ display: 'flex', gap: 2.5, flexWrap: 'wrap' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                <CalendarToday sx={{ fontSize: '0.9rem' }} /> {fmtDate(event.startTime)}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                <AccessTime sx={{ fontSize: '0.9rem' }} /> {fmtTime(event.startTime)}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                <LocationOn sx={{ fontSize: '0.9rem' }} /> {venueLabel(event, 'TBD')}
                            </Box>
                        </Box>
                    </Box>
                    <Box sx={{ flexShrink: 0 }}>
                        <Button
                            variant="outlined"
                            startIcon={isLoading ? <CircularProgress size={14} /> : <CancelIcon />}
                            onClick={() => onCancel(rsvp, event)}
                            disabled={isLoading || rsvp.status === RSVPStatus.CANCELLED}
                            size="small"
                            sx={{
                                borderColor: '#B42318', color: '#B42318', borderRadius: '8px',
                                textTransform: 'none', fontWeight: 600,
                                '&:hover': { bgcolor: '#dc262610', borderColor: '#B42318' },
                            }}
                        >
                            {isLoading ? 'Cancelling…' : 'Cancel Registration'}
                        </Button>
                    </Box>
                </Box>
            </Box>
        </GlassCard>
    );
};

// ─── Event Card (Completed) ─────────────────────────────────────────────────
/** Card for events that are happening now (`ongoing`) or have ended (`completed`). */
const CompletedCard: React.FC<{ event: Event; ongoing?: boolean }> = ({ event, ongoing }) => {
    const navigate = useNavigate();

    return (
        <GlassCard sx={{ p: 0, overflow: 'hidden', opacity: ongoing ? 1 : 0.85 }}>
            <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
                <Box sx={{
                    width: { xs: '100%', sm: 100 },
                    minHeight: { xs: 60, sm: 'auto' },
                    background: ongoing ? 'var(--coral)' : `linear-gradient(160deg, #9ca3af 0%, #6b7280 100%)`,
                    borderRight: ongoing ? '1px solid var(--line-strong)' : undefined,
                    display: 'flex', flexDirection: 'column',
                    alignItems: 'center', justifyContent: 'center',
                    py: 2, flexShrink: 0, color: 'white',
                }}>
                    <Typography sx={{ fontWeight: 600, fontSize: '2rem', lineHeight: 1 }}>
                        {event.startTime.toDate().getDate()}
                    </Typography>
                    <Typography sx={{ fontWeight: 600, fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '1px' }}>
                        {event.startTime.toDate().toLocaleString('default', { month: 'short' })}
                    </Typography>
                </Box>

                <Box sx={{ p: 2.5, flexGrow: 1, display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 2, alignItems: { md: 'center' } }}>
                    <Box sx={{ flex: 1 }}>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 0.6 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '1rem', color: 'var(--text-main)' }}>{event.name}</Typography>
                            <Badge>{event.type.replace('_', ' ')}</Badge>
                            {ongoing ? <Badge color="accent">Happening now</Badge> : <Badge color="primary">Completed</Badge>}
                        </Box>
                        {event.clubName && (
                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--accent-text)', fontWeight: 600, mb: 0.6 }}>
                                {event.clubName}
                            </Typography>
                        )}
                        <Box sx={{ display: 'flex', gap: 2.5, flexWrap: 'wrap' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                <CalendarToday sx={{ fontSize: '0.9rem' }} /> {fmtDate(event.startTime)}
                            </Box>
                            {ongoing && event.endTime && (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                    Ends {event.endTime.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                                </Box>
                            )}
                            {ongoing && venueLabel(event, '') && (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                                    {venueLabel(event, '')}
                                </Box>
                            )}
                        </Box>
                    </Box>
                    {ongoing ? (
                        <GradientButton size="small" sx={{ flexShrink: 0 }} onClick={() => navigate(`/events/${event.eventId}`)}>
                            View details
                        </GradientButton>
                    ) : (
                        <GradientButton
                            startIcon={<Feedback />}
                            size="small"
                            sx={{ opacity: 0.75, flexShrink: 0 }}
                            onClick={() => navigate('/feedback')}
                        >
                            Give Feedback
                        </GradientButton>
                    )}
                </Box>
            </Box>
        </GlassCard>
    );
};

// ─── Empty State ────────────────────────────────────────────────────────────
const EmptyState: React.FC<{ icon: React.ReactNode; message: string }> = ({ icon, message }) => (
    <Grid item xs={12}>
        <GlassCard>
            <Box sx={{ textAlign: 'center', py: 6 }}>
                <Box sx={{ fontSize: '3rem', color: 'var(--text-dim)', mb: 2 }}>{icon}</Box>
                <Typography sx={{ color: 'var(--text-muted)' }}>{message}</Typography>
            </Box>
        </GlassCard>
    </Grid>
);


// ─── Main Component ──────────────────────────────────────────────────────────
export const EventDiscovery: React.FC = () => {
    usePendingVenues();
    const { user, refreshUser } = useAuth();
    const [allEvents, setAllEvents] = useState<Event[]>([]);
    const [myRSVPs, setMyRSVPs] = useState<RSVP[]>([]);
    const [loading, setLoading] = useState(true);
    const [tab, setTab] = useState<TabId>(0);
    // Re-evaluate Upcoming / Ongoing / Completed every minute so events move at their start and end times.
    const [, setClock] = useState(0);
    useEffect(() => {
        const t = setInterval(() => setClock((c) => c + 1), 60_000);
        return () => clearInterval(t);
    }, []);
    const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
    const [registering, setRegistering] = useState<string | null>(null);
    const [cancelling, setCancelling] = useState<string | null>(null);
    const [alert, setAlert] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
    const [showCreateDialog, setShowCreateDialog] = useState(false);
    const navigate = useNavigate();
    const [confirmCancel, setConfirmCancel] = useState<{ rsvp: RSVP; event: Event } | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [editEvent, setEditEvent] = useState<Event | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<Event | null>(null);
    const [deleting, setDeleting] = useState(false);

    const [joinedClubIds, setJoinedClubIds] = useState<Set<string>>(new Set());
    const [joiningClubId, setJoiningClubId] = useState<string | null>(null);

    const handleJoinClub = async (clubId: string) => {
        if (!user) return;
        setJoiningClubId(clubId);
        try {
            await clubService.addMember(clubId, user.userId, ClubRole.MEMBER);
            await refreshUser();
            setJoinedClubIds(prev => {
                const next = new Set(prev);
                next.add(clubId);
                return next;
            });
            showAlert('success', 'Successfully joined the club!');
        } catch (error: any) {
            console.error('Error joining club:', error);
            showAlert('error', error.message || 'Failed to join club');
        } finally {
            setJoiningClubId(null);
        }
    };

    const showAlert = (type: 'success' | 'error', msg: string) => {
        setAlert({ type, msg });
        setTimeout(() => setAlert(null), 4000);
    };

    const loadEvents = useCallback(async (force = false) => {
        try {
            // Re-check the shared list after a minute, so events other managers just created show up.
            setAllEvents(await catalogService.getEvents(force, 60_000));
        } catch (error) {
            console.error('Error loading events:', error);
        } finally {
            setLoading(false);
        }
    }, []);

    /** After this user changes an event or RSVP: drop the cached catalog and reload. */
    const refreshAfterWrite = async () => {
        catalogService.invalidate();
        await Promise.all([fetchData(), loadEvents(true)]);
    };

    const fetchData = useCallback(async () => {
        if (!user) return;
        try {
            const rsvpsRes = await rsvpRepository.getRSVPsByStudent(user.userId);
            setMyRSVPs(rsvpsRes);
            if (user?.joinedClubs) {
                setJoinedClubIds(new Set(user.joinedClubs));
            }
        } catch (err) {
            console.error('Error fetching RSVPs:', err);
        }
    }, [user]);

    useEffect(() => {
        if (!user) return;

        setLoading(true);
        fetchData();
        loadEvents();

        // Refresh when the student comes back to the tab (cached for 10 minutes, so this is
        // usually free). Replaces a live listener on the whole events collection, which cost
        // one read per connected student for every change to any event.
        const onFocus = () => { if (document.visibilityState === 'visible') loadEvents(); };
        document.addEventListener('visibilitychange', onFocus);
        return () => document.removeEventListener('visibilitychange', onFocus);
    }, [user, fetchData, loadEvents]);


    // IDs the user is actively registered for (CONFIRMED or WAITLISTED)
    const activeRSVPs = myRSVPs.filter(r => {
        const s = r.status?.toString().toUpperCase();
        return s === RSVPStatus.CONFIRMED || s === RSVPStatus.WAITLISTED;
    });
    const registeredEventIds = new Set(activeRSVPs.map(r => r.eventId));

    const isAdmin = user?.role === UserRole.ADMINISTRATOR;
    const isOfficer = user?.role === UserRole.CLUB_OFFICER;
    // Hide registered tab for officers and admins
    const hideRegisteredTab = isAdmin || isOfficer;

    // Search filter helper
    const matchesSearch = (e: Event) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return e.name.toLowerCase().includes(q) || (e.clubName ?? '').toLowerCase().includes(q);
    };

    // Events created by clubs (every club's, for students and managers alike). Events from the admin's
    // yearly calendar PDF are shown only in the Event calendar tab.
    const clubEvents = allEvents.filter(e => !isYearlyCalendarEvent(e));

    // Upcoming: events that haven't started yet and are active
    const upcomingEvents = clubEvents
        .filter(e => !isEventStarted(e) && e.status !== EventStatus.CANCELLED && matchesSearch(e))
        .sort((a, b) => toMs(a.startTime) - toMs(b.startTime));

    // Registered: events user is signed up for that haven't ended yet
    const registeredEvents = clubEvents
        .filter(e => registeredEventIds.has(e.eventId) && !isEventCompleted(e) && matchesSearch(e));

    // Ongoing: started but not yet ended (moves here automatically at the start time)
    const ongoingEvents = clubEvents
        .filter(e => isEventStarted(e) && !isEventCompleted(e) && e.status !== EventStatus.CANCELLED && matchesSearch(e))
        .sort((a, b) => toMs(a.startTime) - toMs(b.startTime));

    // Completed: events that have ended
    const completedEvents = clubEvents
        .filter(e => isEventCompleted(e) && e.status !== EventStatus.CANCELLED && matchesSearch(e))
        .sort((a, b) => toMs(b.startTime) - toMs(a.startTime));

    // Event calendar: every club's events plus the admin's yearly calendar, whatever their state (cancelled ones left out).
    const calendarEvents = allEvents.filter(e => e.status !== EventStatus.CANCELLED && matchesSearch(e));

    const getRSVPForEvent = (eventId: string) =>
        myRSVPs.find(r => {
            const s = r.status?.toString().toUpperCase();
            return r.eventId === eventId && (s === RSVPStatus.CONFIRMED || s === RSVPStatus.WAITLISTED);
        });

    const handleRegister = async (event: Event) => {
        if (!user) return;
        if (isRegistrationClosed(event)) {
            showAlert('error', 'Registrations are closed because the event has already started.');
            return;
        }
        setRegistering(event.eventId);
        try {
            const result = await registrationService.register(user.userId, event.eventId);
            showAlert(
                'success',
                result.status === RSVPStatus.CONFIRMED
                    ? `You're registered for "${event.name}"!`
                    : `You're on the waitlist for "${event.name}" (position ${result.waitlistPosition}).`
            );
            await refreshAfterWrite();
            setTab(1); // go to Registered tab
        } catch (err: any) {
            console.error('Registration error:', err);
            showAlert('error', err?.name === 'RegistrationError' ? err.message : 'Failed to register. Please try again.');
        } finally {
            setRegistering(null);
        }
    };

    const handleCancelConfirm = async () => {
        if (!confirmCancel) return;
        const { rsvp, event } = confirmCancel;
        setConfirmCancel(null);
        setCancelling(rsvp.rsvpId);
        try {
            await registrationService.cancel(rsvp.studentId, event.eventId, rsvp.rsvpId);
            showAlert('success', `Registration for "${event.name}" cancelled.`);
            await refreshAfterWrite();
        } catch (err) {
            console.error('Cancel error:', err);
            showAlert('error', 'Failed to cancel. Please try again.');
        } finally {
            setCancelling(null);
        }
    };

    const handleEdit = (event: Event) => {
        setEditEvent(event);
        setShowCreateDialog(true);
    };

    const handleDeleteConfirm = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await eventRepository.deleteEvent(deleteTarget.eventId);
            catalogService.refreshShared().catch(() => undefined);
            showAlert('success', 'Event deleted successfully.');
            setDeleteTarget(null);
            await refreshAfterWrite();
        } catch (err) {
            console.error('Delete error:', err);
            showAlert('error', 'Failed to delete event.');
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Box>
            {/* Header */}
            <Box sx={{ mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
                <Box>
                    <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5 }}>Events</Typography>
                    <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        {isAdmin ? 'Monitor all events across all clubs.' : isOfficer ? 'Manage your club events.' : 'Discover, register, and track events around campus.'}
                    </Typography>
                </Box>
                {/* Add Event button — visible only to Officers */}
                {isOfficer && (
                    <GradientButton
                        startIcon={<Add />}
                        // One way to create events: the New Event form (club fixed, venue goes to the admin for approval).
                        onClick={() => navigate('/officer/create-content?tab=event')}
                        id="events-page-add-event-btn"
                    >
                        Add Event
                    </GradientButton>
                )}
            </Box>

            {/* Alert */}
            {alert && (
                <Alert severity={alert.type} sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setAlert(null)}>
                    {alert.msg}
                </Alert>
            )}

            {user && (isOfficer || isAdmin) && (
                <ManageOngoingEvents user={user} isAdmin={isAdmin} events={allEvents} onChanged={refreshAfterWrite} />
            )}

            {/* Tabs — Registered Events hidden for admins and officers */}
            <Box sx={{ borderBottom: '2px solid var(--border-light)', mb: 0 }}>
                <Tabs
                    value={tab}
                    onChange={(_, v) => setTab(v as TabId)}
                    sx={{
                        '& .MuiTab-root': {
                            textTransform: 'none', fontWeight: 600, fontSize: '0.9rem',
                            color: 'var(--text-muted)', minHeight: 46,
                            '&.Mui-selected': { color: 'var(--accent-text)' },
                        },
                        '& .MuiTabs-indicator': { background: 'var(--primary)', height: 3, borderRadius: '3px 3px 0 0' },
                    }}
                >
                    <Tab
                        value={0}
                        label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <EventIcon sx={{ fontSize: '1.1rem' }} />
                                Upcoming Events
                                {!loading && upcomingEvents.length > 0 && (
                                    <Chip label={upcomingEvents.length} size="small" sx={{ height: 18, fontSize: '0.7rem', fontWeight: 600, bgcolor: 'var(--primary)', color: '#fff' }} />
                                )}
                            </Box>
                        }
                        id="events-tab-0"
                    />
                    <Tab
                        value={3}
                        label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <Box component="span" sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: ongoingEvents.length ? 'var(--coral)' : 'var(--text-dim)', border: '1px solid var(--line-strong)', animation: ongoingEvents.length ? 'wiggle 1.2s ease infinite' : 'none' }} />
                                Ongoing Events
                                {!loading && ongoingEvents.length > 0 && (
                                    <Chip label={ongoingEvents.length} size="small" sx={{ height: 18, fontSize: '0.7rem', fontWeight: 600, bgcolor: 'var(--coral)', color: 'var(--ink)' }} />
                                )}
                            </Box>
                        }
                        id="events-tab-3"
                    />
                    {/* Registered Events - hidden for admins and officers */}
                    {!hideRegisteredTab && (
                        <Tab
                            value={1}
                            label={
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                    <HowToReg sx={{ fontSize: '1.1rem' }} />
                                    Registered Events
                                    {!loading && registeredEvents.length > 0 && (
                                        <Chip label={registeredEvents.length} size="small" sx={{ height: 18, fontSize: '0.7rem', fontWeight: 600, bgcolor: '#2F7A52', color: '#fff' }} />
                                    )}
                                </Box>
                            }
                            id="events-tab-1"
                        />
                    )}
                    <Tab
                        value={2}
                        label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <CheckCircle sx={{ fontSize: '1.1rem' }} />
                                Completed Events
                            </Box>
                        }
                        id="events-tab-2"
                    />
                    <Tab
                        value={4}
                        label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <CalendarMonth sx={{ fontSize: '1.1rem' }} />
                                Event calendar
                            </Box>
                        }
                        id="events-tab-4"
                    />
                </Tabs>
            </Box>

            {/* Search Bar and View Toggle */}
            <Box sx={{ mb: 4, display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
                <TextField
                    placeholder="Search events, clubs..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    fullWidth
                    size="small"
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                <Search sx={{ color: 'var(--text-muted)', fontSize: '1.1rem' }} />
                            </InputAdornment>
                        ),
                    }}
                    sx={{
                        flex: 1,
                        minWidth: '250px',
                        '& .MuiOutlinedInput-root': {
                            borderRadius: '10px',
                            background: 'var(--bg-card)',
                            fontSize: '0.9rem',
                            '& fieldset': { borderColor: 'var(--border-light)' },
                            '&:hover fieldset': { borderColor: 'var(--text-dim)' },
                            '&.Mui-focused fieldset': { borderColor: 'var(--primary)' },
                        },
                    }}
                />

                {tab !== 4 && <ToggleButtonGroup
                    value={viewMode}
                    exclusive
                    onChange={(_, val) => val && setViewMode(val)}
                    size="small"
                    sx={{
                        background: 'var(--bg-card)',
                        borderRadius: '10px',
                        border: '1px solid var(--border-light)',
                        '& .MuiToggleButton-root': {
                            border: 'none',
                            px: 2,
                            py: 1,
                            textTransform: 'none',
                            fontWeight: 600,
                            gap: 1,
                            color: 'var(--text-muted)',
                            '&.Mui-selected': {
                                background: 'var(--primary)',
                                color: '#fff',
                                '&:hover': { background: 'var(--primary-dark)' }
                            }
                        }
                    }}
                >
                    <ToggleButton value="list">
                        <ViewList sx={{ fontSize: '1.2rem' }} />
                        ListView
                    </ToggleButton>
                    <ToggleButton value="calendar">
                        <CalendarMonth sx={{ fontSize: '1.2rem' }} />
                        CalendarView
                    </ToggleButton>
                </ToggleButtonGroup>}
            </Box>

            {/* Loading */}
            {loading ? (
                <Grid container spacing={2.5}>
                    {[1, 2, 3].map(i => (
                        <Grid item xs={12} key={i}>
                            <Skeleton variant="rectangular" height={120} sx={{ borderRadius: '12px' }} />
                        </Grid>
                    ))}
                </Grid>
            ) : tab === 4 ? (
                /* Every club's events in one calendar: past, happening now and coming up. */
                <Box sx={{ mt: 2 }}>
                    <EventCalendar events={calendarEvents} />
                </Box>
            ) : viewMode === 'calendar' ? (
                <Box sx={{ mt: 2 }}>
                    <EventCalendar 
                        events={tab === 0 ? upcomingEvents : tab === 3 ? ongoingEvents : tab === 1 ? registeredEvents : completedEvents} 
                    />
                </Box>
            ) : (
                <>
                    {/* TAB 0: Upcoming */}
                    {tab === 0 && (
                        <Grid container spacing={2.5}>
                            {upcomingEvents.length === 0 ? (
                                <EmptyState icon={<EventIcon sx={{ fontSize: 'inherit' }} />} message="No upcoming events right now. Check back soon!" />
                            ) : (
                                upcomingEvents.map(event => (
                                    <Grid item xs={12} key={event.eventId}>
                                        <UpcomingCard
                                            event={event}
                                            registeredIds={registeredEventIds}
                                            onRegister={handleRegister}
                                            registering={registering}
                                            userRole={user?.role}
                                            onEdit={handleEdit}
                                            onDelete={(e) => setDeleteTarget(e)}
                                            onCancel={(rsvp, event) => setConfirmCancel({ rsvp, event })}
                                            onGetRSVP={getRSVPForEvent}
                                            joinedClubIds={joinedClubIds}
                                            onJoinClub={handleJoinClub}
                                            joiningClubId={joiningClubId}
                                        />
                                    </Grid>
                                ))
                            )}
                        </Grid>
                    )}

                    {/* TAB 1: Registered (students only, hidden for admin/officer) */}
                    {tab === 1 && !hideRegisteredTab && (
                        <Grid container spacing={2.5}>
                            {registeredEvents.length === 0 ? (
                                <EmptyState icon={<HowToReg sx={{ fontSize: 'inherit' }} />} message="You haven't registered for any upcoming events yet." />
                            ) : (
                                registeredEvents.map(event => {
                                    const rsvp = getRSVPForEvent(event.eventId);
                                    if (!rsvp) return null;
                                    return (
                                        <Grid item xs={12} key={event.eventId}>
                                            <RegisteredCard
                                                event={event}
                                                rsvp={rsvp}
                                                onCancel={(r, e) => setConfirmCancel({ rsvp: r, event: e })}
                                                cancelling={cancelling}
                                            />
                                        </Grid>
                                    );
                                })
                            )}
                        </Grid>
                    )}

                    {tab === 3 && (
                        <Grid container spacing={2.5}>
                            {ongoingEvents.length === 0 ? (
                                <EmptyState icon={<EventIcon sx={{ fontSize: 'inherit' }} />} message="Nothing is happening right now. Events show up here as soon as they start." />
                            ) : (
                                ongoingEvents.map(event => (
                                    <Grid item xs={12} key={event.eventId}>
                                        <CompletedCard event={event} ongoing />
                                    </Grid>
                                ))
                            )}
                        </Grid>
                    )}

                    {tab === 2 && (
                        <Grid container spacing={2.5}>
                            {completedEvents.length === 0 ? (
                                <EmptyState icon={<CheckCircle sx={{ fontSize: 'inherit' }} />} message="No completed events to show yet." />
                            ) : (
                                completedEvents.map(event => (
                                    <Grid item xs={12} key={event.eventId}>
                                        <CompletedCard event={event} />
                                    </Grid>
                                ))
                            )}
                        </Grid>
                    )}
                </>
            )}

            {/* Delete Confirmation Dialog */}
            <Dialog
                open={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                PaperProps={{ sx: { background: 'var(--bg-main)', border: '1px solid var(--border-glass)', borderRadius: 4, color: 'var(--text-main)', minWidth: 340 } }}
            >
                <DialogTitle sx={{ fontWeight: 600 }}>Delete Event?</DialogTitle>
                <DialogContent>
                    <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        Are you sure you want to permanently delete <strong>"{deleteTarget?.name}"</strong>?
                        This cannot be undone.
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ p: 2.5, gap: 1 }}>
                    <Button onClick={() => setDeleteTarget(null)} sx={{ color: 'var(--text-dim)', textTransform: 'none' }}>Cancel</Button>
                    <Button
                        variant="contained"
                        onClick={handleDeleteConfirm}
                        disabled={deleting}
                        sx={{ bgcolor: '#B42318', '&:hover': { bgcolor: '#B42318' }, textTransform: 'none', fontWeight: 600, borderRadius: '8px' }}
                    >
                        {deleting ? <CircularProgress size={16} color="inherit" sx={{ mr: 1 }} /> : null}
                        Delete
                    </Button>
                </DialogActions>
            </Dialog>

            {/* Cancel Confirmation Dialog */}
            <Dialog
                open={!!confirmCancel}
                onClose={() => setConfirmCancel(null)}
                PaperProps={{ sx: { background: 'var(--bg-main)', border: '1px solid var(--border-glass)', borderRadius: 4, color: 'var(--text-main)', minWidth: 340 } }}
            >
                <DialogTitle sx={{ fontWeight: 600 }}>Cancel Registration?</DialogTitle>
                <DialogContent>
                    <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        Are you sure you want to cancel your registration for <strong>{confirmCancel?.event.name}</strong>?
                        This action cannot be undone.
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ p: 2.5, gap: 1 }}>
                    <Button onClick={() => setConfirmCancel(null)} sx={{ color: 'var(--text-dim)', textTransform: 'none' }}>
                        Keep Registration
                    </Button>
                    <Button
                        variant="contained"
                        onClick={handleCancelConfirm}
                        sx={{ bgcolor: '#B42318', '&:hover': { bgcolor: '#B42318' }, textTransform: 'none', fontWeight: 600, borderRadius: '8px' }}
                    >
                        Yes, Cancel
                    </Button>
                </DialogActions>
            </Dialog>

            {/* ── Create Event Dialog (inline for officers) ────────────────── */}
            <EventEditDialog
                open={showCreateDialog}
                event={editEvent}
                onClose={() => { setShowCreateDialog(false); setEditEvent(null); }}
                onSaved={async (msg) => { showAlert('success', msg); await refreshAfterWrite(); }}
            />
        </Box>
    );
};
