import React, { useEffect, useState } from 'react';
import { EventEditDialog } from '../events/EventEditDialog';
import { EventRegistrationsDialog } from './EventRegistrationsDialog';
import {
    Typography, Box, Grid, CircularProgress, IconButton, Stack,
    Dialog, DialogTitle, DialogContent, DialogActions, Button, Chip,
    Alert, LinearProgress,
} from '@mui/material';
import { 
    Add, Edit, Delete, Event as EventIcon, QrCodeScanner, 
    CalendarToday, LocationOn, People
} from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { GlassCard, Badge, GradientButton } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { clubRepository } from '../../repositories/clubRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { catalogService } from '../../services/catalogService';
import { Event, EventType } from '../../types';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { venueLabel } from '../../utils/eventUtils';


import { PageLoader } from '../shared/PageLoader';
const isUpcoming = (event: Event) =>
    (event.startTime as any)?.toMillis?.() > Date.now();

// ─── Form initial state ──────────────────────────────────────────────────────

export const EventManagement: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [events, setEvents] = useState<Event[]>([]);
    const [activeClub, setActiveClub] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [open, setOpen] = useState(false);
    const [editEvent, setEditEvent] = useState<Event | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<Event | null>(null);
    const [regsEvent, setRegsEvent] = useState<Event | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [alertMsg, setAlertMsg] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);


    const showAlert = (type: 'success' | 'error', msg: string) => {
        setAlertMsg({ type, msg });
        setTimeout(() => setAlertMsg(null), 4000);
    };

    const fetchData = async () => {
        if (!user) return;
        try {
            const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
            let clubEvents: Event[] = [];
            
            if (officerClubs.length > 0) {
                const club = officerClubs[0];
                setActiveClub(club);
                clubEvents = await eventRepository.getEventsByClub(club.clubId);
            } else {
                setActiveClub(null);
                // If not assigned to a club, show all events (or we could filter for 'unassigned' specifically)
                // The user specifically asked to make club assignment optional.
                clubEvents = await eventRepository.getEventsByClub('unassigned');
            }
            
            // sort: upcoming first, then completed
            clubEvents.sort((a, b) => {
                const aMs = (a.startTime as any)?.toMillis?.() ?? 0;
                const bMs = (b.startTime as any)?.toMillis?.() ?? 0;
                return bMs - aMs;
            });
            setEvents(clubEvents);
        } catch (error) {
            console.error('Error fetching events:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!user) return;

        let unsubscribeEvents = () => {};

        const setupListener = async () => {
            try {
                const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
                if (officerClubs.length > 0) {
                    const club = officerClubs[0];
                    setActiveClub(club);

                    const q = query(
                        collection(db, 'events'),
                        where('clubId', '==', club.clubId)
                    );

                    unsubscribeEvents = onSnapshot(q, (querySnapshot) => {
                        const clubEvents = querySnapshot.docs.map(doc => ({
                            ...doc.data(),
                            eventId: doc.id,
                        } as Event));

                        clubEvents.sort((a, b) => {
                            const aMs = (a.startTime as any)?.toMillis?.() ?? 0;
                            const bMs = (b.startTime as any)?.toMillis?.() ?? 0;
                            return bMs - aMs;
                        });
                        setEvents(clubEvents);
                        setLoading(false);
                    });
                } else {
                    setActiveClub(null);
                    // Fallback to static fetch for unassigned events
                    setEvents(await eventRepository.getEventsByClub('unassigned'));
                    setLoading(false);
                }
            } catch (error) {
                console.error('Error setting up event listener:', error);
                setLoading(false);
            }
        };

        setupListener();

        return () => {
            unsubscribeEvents();
        };
    }, [user]);


    const openEdit = (event: Event) => {
        setEditEvent(event);
        setOpen(true);
    };


    const handleDeleteConfirm = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            await eventRepository.deleteEvent(deleteTarget.eventId);
            catalogService.refreshShared().catch(() => undefined);
            setDeleteTarget(null);
            showAlert('success', `"${deleteTarget.name}" deleted.`);
            await fetchData();
        } catch (err) {
            console.error('Delete error:', err);
            showAlert('error', 'Failed to delete event.');
        } finally {
            setDeleting(false);
        }
    };

    if (loading) return <PageLoader />;

    return (
        <Box>
            {/* Header */}
            <Box sx={{ mb: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
                <Box>
                    <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5 }}>Event Management</Typography>
                    <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
                        Schedule and manage events for <strong>{activeClub?.name ?? '—'}</strong>
                    </Typography>
                </Box>
                <GradientButton startIcon={<Add />} onClick={() => navigate('/officer/create-content', { state: { tab: 1 } })} id="add-event-btn">
                    Add Event
                </GradientButton>
            </Box>

            {/* Alert */}
            {alertMsg && (
                <Alert severity={alertMsg.type} sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setAlertMsg(null)}>
                    {alertMsg.msg}
                </Alert>
            )}

            {!activeClub && events.length === 0 ? (
                <GlassCard>
                    <Box sx={{ textAlign: 'center', py: 8 }}>
                        <EventIcon sx={{ fontSize: '3rem', color: 'var(--text-dim)', mb: 2 }} />
                        <Typography sx={{ color: 'var(--text-muted)' }}>
                            You are not assigned to any club yet. Create an unassigned event to get started.
                        </Typography>
                    </Box>
                </GlassCard>
            ) : events.length === 0 ? (
                <GlassCard>
                    <Box sx={{ textAlign: 'center', py: 8 }}>
                        <EventIcon sx={{ fontSize: '3rem', color: 'var(--text-dim)', mb: 2 }} />
                        <Typography sx={{ color: 'var(--text-muted)', mb: 2 }}>
                            No events yet for {activeClub.name}.
                        </Typography>
                        <GradientButton startIcon={<Add />} onClick={() => navigate('/officer/create-content', { state: { tab: 1 } })}>
                            Create Your First Event
                        </GradientButton>
                    </Box>
                </GlassCard>
            ) : (
                <Grid container spacing={3}>
                    {events.map((event) => {
                        const upcoming = isUpcoming(event);
                        
                        // Pick gradient colors based on event type
                        let bannerGradient = 'linear-gradient(135deg, #A3133F 0%, #BC2A52 100%)';
                        if (event.type === EventType.WORKSHOP) bannerGradient = 'linear-gradient(135deg, #2F7A52 0%, #3E8F64 100%)';
                        else if (event.type === EventType.SEMINAR) bannerGradient = 'linear-gradient(135deg, #A3133F 0%, #A3133F 100%)';
                        else if (event.type === EventType.COMPETITION) bannerGradient = 'linear-gradient(135deg, #9A6A0E 0%, #B07A12 100%)';
                        else if (event.type === EventType.SOCIAL_GATHERING) bannerGradient = 'linear-gradient(135deg, #BC2A52 0%, #D5587A 100%)';
                        else if (event.type === EventType.MEETING) bannerGradient = 'linear-gradient(135deg, var(--text-secondary) 0%, var(--text-muted) 100%)';

                        const formattedDate = event.startTime?.toDate 
                            ? event.startTime.toDate().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
                            : new Date(event.startTime as any).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

                        const fillPercent = Math.min(100, Math.round(((event.registeredCount || 0) / (event.capacity || 50)) * 100));

                        return (
                            <Grid item xs={12} sm={6} md={4} key={event.eventId}>
                                <GlassCard sx={{ 
                                    p: 0, 
                                    overflow: 'hidden', 
                                    height: '100%', 
                                    display: 'flex', 
                                    flexDirection: 'column',
                                    border: '1px solid var(--border-glass)',
                                    transition: 'all 0.25s ease',
                                    '&:hover': {
                                        transform: 'translateY(-4px)',
                                        boxShadow: '0 8px 24px rgba(0,0,0,0.12)'
                                    }
                                }}>
                                    {/* Event Banner */}
                                    <Box sx={{ 
                                        height: 80, 
                                        background: bannerGradient, 
                                        p: 2, 
                                        display: 'flex', 
                                        alignItems: 'flex-start', 
                                        justifyContent: 'space-between' 
                                    }}>
                                        <Badge color="primary" sx={{ bgcolor: 'rgba(255,255,255,0.2)', color: 'white', fontWeight: 600 }}>
                                            {event.type.replace('_', ' ')}
                                        </Badge>
                                        <Chip 
                                            label={upcoming ? 'Upcoming' : 'Completed'} 
                                            size="small" 
                                            sx={{ 
                                                bgcolor: upcoming ? '#4CAF50' : '#718096', 
                                                color: 'white', 
                                                fontWeight: 600,
                                                fontSize: '0.65rem',
                                                height: 20
                                            }} 
                                        />
                                    </Box>

                                    {/* Event Details */}
                                    <Box sx={{ p: 2.5, flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                                        <Typography variant="h6" sx={{ fontWeight: 600, fontSize: '1.05rem', color: 'var(--text-main)', lineHeight: 1.3 }}>
                                            {event.name}
                                        </Typography>

                                        <Stack spacing={1}>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'var(--text-secondary)' }}>
                                                <CalendarToday sx={{ fontSize: '1rem', color: 'var(--accent-text)' }} />
                                                <Typography variant="body2" sx={{ fontSize: '0.8rem', fontWeight: 500 }}>
                                                    {formattedDate}
                                                </Typography>
                                            </Box>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'var(--text-secondary)' }}>
                                                <LocationOn sx={{ fontSize: '1rem', color: 'var(--accent-text)' }} />
                                                <Typography variant="body2" sx={{ fontSize: '0.8rem', fontWeight: 500 }}>
                                                    {venueLabel(event, 'Online / TBA', { staff: true })}
                                                </Typography>
                                            </Box>
                                        </Stack>

                                        {/* Capacity progress */}
                                        <Box sx={{ mt: 'auto', pt: 1.5 }}>
                                            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)' }}>
                                                    <People sx={{ fontSize: '0.9rem' }} />
                                                    <Typography variant="caption" sx={{ fontWeight: 600 }}>Capacity</Typography>
                                                </Box>
                                                <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--text-main)' }}>
                                                    {event.registeredCount || 0} / {event.capacity || 50} ({fillPercent}%)
                                                </Typography>
                                            </Box>
                                            <LinearProgress 
                                                variant="determinate" 
                                                value={fillPercent} 
                                                sx={{ 
                                                    height: 6, 
                                                    borderRadius: 3, 
                                                    bgcolor: 'rgba(0,0,0,0.05)',
                                                    '& .MuiLinearProgress-bar': {
                                                        bgcolor: upcoming ? 'var(--primary)' : '#9ca3af'
                                                    }
                                                }}
                                            />
                                            <Button
                                                fullWidth
                                                size="small"
                                                variant="contained"
                                                startIcon={<People />}
                                                onClick={() => setRegsEvent(event)}
                                                sx={{ mt: 1.5, textTransform: 'none', fontWeight: 600, whiteSpace: 'nowrap' }}
                                            >
                                                View registered students
                                            </Button>
                                        </Box>
                                    </Box>

                                    {/* Action Buttons Footer */}
                                    <Box sx={{ 
                                        p: 1.5, 
                                        borderTop: '1px solid var(--border-glass)', 
                                        bgcolor: 'rgba(0,0,0,0.01)',
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center'
                                    }}>
                                        <Button
                                            size="small"
                                            variant="outlined"
                                            startIcon={<QrCodeScanner />}
                                            onClick={() => window.location.href = `/officer/attendance/${event.eventId}`}
                                            sx={{ 
                                                textTransform: 'none', 
                                                borderRadius: '6px', 
                                                fontSize: '0.75rem',
                                                fontWeight: 600,
                                                borderColor: 'var(--accent-gold)',
                                                color: 'var(--accent-gold)',
                                                '&:hover': {
                                                    borderColor: 'var(--accent-gold)',
                                                    bgcolor: 'rgba(245,165,36,0.05)'
                                                }
                                            }}
                                        >
                                            Attendance
                                        </Button>

                                        <Stack direction="row" spacing={0.5}>
                                            <IconButton 
                                                size="small" 
                                                onClick={() => openEdit(event)} 
                                                sx={{ color: 'var(--accent-text)', bgcolor: 'rgba(30,60,114,0.05)', '&:hover': { bgcolor: 'rgba(30,60,114,0.1)' } }} 
                                                title="Edit Event"
                                            >
                                                <Edit fontSize="small" />
                                            </IconButton>
                                            <IconButton 
                                                size="small" 
                                                onClick={() => setDeleteTarget(event)} 
                                                sx={{ color: '#B42318', bgcolor: 'rgba(239,68,68,0.05)', '&:hover': { bgcolor: 'rgba(239,68,68,0.1)' } }} 
                                                title="Delete Event"
                                            >
                                                <Delete fontSize="small" />
                                            </IconButton>
                                        </Stack>
                                    </Box>
                                </GlassCard>
                            </Grid>
                        );
                    })}
                </Grid>
            )}

            <EventRegistrationsDialog event={regsEvent} onClose={() => setRegsEvent(null)} />

            {/* ── Create / Edit Dialog ──────────────────────────────────────── */}
            <EventEditDialog
                open={open}
                event={editEvent}
                onClose={() => { setOpen(false); setEditEvent(null); }}
                onSaved={async (msg) => { showAlert('success', msg); await fetchData(); }}
            />

            {/* ── Delete Confirmation Dialog ─────────────────────────────── */}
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
        </Box>
    );
};
