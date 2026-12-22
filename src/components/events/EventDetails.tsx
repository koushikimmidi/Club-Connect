import { getLiveCounts, getWaitlistPosition } from '../../services/registrationService';
import { AddToCalendar } from './AddToCalendar';
import { catalogService } from '../../services/catalogService';
import { registrationService } from '../../services/registrationService';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Typography, Box, Grid, Alert, Divider, Avatar, Chip, Link, Stack, Button } from '@mui/material';
import { Groups, Payments, EmojiEvents, Info } from '@mui/icons-material';
import { GlassCard, Badge, GradientButton } from '../shared/DesignSystem';
import { eventRepository } from '../../repositories/eventRepository';
import { clubRepository } from '../../repositories/clubRepository';
import { rsvpRepository } from '../../repositories/rsvpRepository';
import { useAuth } from '../../context/AuthContext';
import { usePendingVenues } from '../../hooks/usePendingVenues';
import { LiveQuizBanner } from './LiveQuizBanner';
import { PageLoader } from '../shared/PageLoader';
import { useToast } from '../../context/ToastContext';
import { Event, Club, RSVP, RSVPStatus, ClubRole, UserRole } from '../../types';
import { clubService } from '../../services/clubService';
import { clubLogo, isCampusEvent, isRegistrationClosed, venueLabel } from '../../utils/eventUtils';

export const EventDetails: React.FC = () => {
    const { eventId } = useParams<{ eventId: string }>();
    const { user, refreshUser } = useAuth();
    const navigate = useNavigate();
    usePendingVenues();
    const { showToast } = useToast();

    const [event, setEvent] = useState<Event | null>(null);
    const [club, setClub] = useState<Club | null>(null);
    const [rsvp, setRsvp] = useState<RSVP | null>(null);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const [live, setLive] = useState<{ confirmed: number; waitlisted: number } | null>(null);
    const [position, setPosition] = useState<number | null>(null);

    // Live seat counts and waitlist position (cheap aggregation queries)
    const refreshLive = async (current: RSVP | null) => {
        if (!eventId) return;
        try {
            setLive(await getLiveCounts(eventId));
            if (current && current.status === RSVPStatus.WAITLISTED && current.registeredAt) {
                setPosition(await getWaitlistPosition(eventId, current.registeredAt));
            } else {
                setPosition(null);
            }
        } catch (e) {
            console.error('Live counts unavailable:', e);
        }
    };

    useEffect(() => {
        const fetchDetails = async () => {
            if (!eventId) return;
            try {
                const eventData = await eventRepository.getEventById(eventId);
                if (!eventData) {
                    setLoading(false);
                    return;
                }
                setEvent(eventData);

                const clubData = await clubRepository.getClubById(eventData.clubId);
                setClub(clubData);

                if (user) {
                    const userRsvp = await rsvpRepository.getRSVPByStudentAndEvent(user.userId, eventId);
                    setRsvp(userRsvp);
                    refreshLive(userRsvp);
                } else {
                    refreshLive(null);
                }
            } catch (error) {
                console.error('Error fetching event details:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchDetails();
    }, [eventId, user]);

    const handleRSVP = async () => {
        if (!user || !eventId || !event) return;
        if (isRegistrationClosed(event)) {
            showToast('Registrations are closed because the event has already started.', 'error');
            return;
        }
        setActionLoading(true);
        try {
            const result = await registrationService.register(user.userId, eventId);
            const fresh = await rsvpRepository.getRSVPByStudentAndEvent(user.userId, eventId);
            setRsvp(fresh);
            refreshLive(fresh);
            const updated = await eventRepository.getEventById(eventId);
            if (updated) setEvent(updated);
            catalogService.invalidate();
            showToast(
                result.status === RSVPStatus.WAITLISTED
                    ? `You're on the waitlist (position ${result.waitlistPosition}). We'll notify you if a seat opens.`
                    : 'RSVP successful!',
                'success'
            );
        } catch (error: any) {
            console.error('Error creating RSVP:', error);
            const msg = error.message || 'Failed to create RSVP. Please try again.';
            showToast(msg, 'error');
        } finally {
            setActionLoading(false);
        }
    };

    const handleCancelRSVP = async () => {
        if (!rsvp || !event) return;
        setActionLoading(true);
        try {
            await registrationService.cancel(rsvp.studentId, event.eventId, rsvp.rsvpId);
            setRsvp(null);
            refreshLive(null);
            const updated = await eventRepository.getEventById(event.eventId);
            if (updated) setEvent(updated);
            catalogService.invalidate();
            showToast('Your RSVP has been cancelled successfully', 'success');
        } catch (error) {
            console.error('Error cancelling RSVP:', error);
            showToast('Failed to cancel RSVP. Please try again.', 'error');
        } finally {
            setActionLoading(false);
        }
    };

    const handleJoinClub = async () => {
        if (!user || !event) return;
        setActionLoading(true);
        try {
            await clubService.addMember(event.clubId, user.userId, ClubRole.MEMBER);
            await refreshUser();
            showToast('Successfully joined the club!', 'success');
        } catch (error: any) {
            console.error('Error joining club:', error);
            showToast(error.message || 'Failed to join club', 'error');
        } finally {
            setActionLoading(false);
        }
    };

    if (loading) return <PageLoader label="Loading the event" />;
    if (!event) return <Alert severity="error">Event not found.</Alert>;

    const nowMs = Date.now();
    const ongoingNow = (event.startTime?.toMillis?.() || 0) <= nowMs && nowMs < (event.endTime?.toMillis?.() || 0);
    const canHostQuiz = !!user && (user.role === UserRole.ADMINISTRATOR || (club?.officerIds || []).includes(user.userId) || club?.managerId === user.userId);

    return (
        <Box>
            <LiveQuizBanner eventId={event.eventId} canHost={canHostQuiz} ongoing={ongoingNow} />
            <Grid container spacing={4}>
                <Grid item xs={12} md={8}>
                    <Box sx={{ mb: 4 }}>
                        {(() => {
                            const toD = (t: any): Date | null => (t?.toDate ? t.toDate() : t ? new Date(t) : null);
                            const st = toD(event.startTime), en = toD(event.endTime), cr = toD(event.createdAt);
                            const dateStr = (d: Date | null) => (d ? d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '-');
                            const timeStr = (d: Date | null) => (d ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '-');
                            const now = Date.now();
                            const status = !st ? null : en && now > en.getTime() ? { label: 'Completed', bg: 'var(--paper-deep)' } : now >= st.getTime() ? { label: 'Happening now', bg: 'var(--coral)' } : { label: 'Upcoming', bg: 'var(--mint)' };
                            const mins = st && en ? Math.max(0, Math.round((en.getTime() - st.getTime()) / 60000)) : 0;
                            const duration = !mins ? '' : mins < 60 ? `${mins} min` : mins % 60 === 0 ? `${mins / 60} hr${mins >= 120 ? 's' : ''}` : `${Math.floor(mins / 60)} hr ${mins % 60} min`;
                            const cell = (label: string, main: string, sub?: string) => (
                                <Box sx={{ p: 2, border: '1px solid var(--line-strong)', borderRadius: '14px', background: 'var(--bg-card)', height: '100%' }}>
                                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', mb: 0.5 }}>{label}</Typography>
                                    <Typography sx={{ fontWeight: 600, fontSize: '1.05rem' }}>{main}</Typography>
                                    {sub && <Typography sx={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 600 }}>{sub}</Typography>}
                                </Box>
                            );
                            return (
                                <>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
                                        <Badge color="secondary">{event.type}</Badge>
                                        {status && <Chip size="small" label={status.label} sx={{ fontWeight: 600, bgcolor: status.bg, border: '1px solid var(--line-strong)', color: 'var(--ink)' }} />}
                                    </Box>
                                    <Typography variant="h2" sx={{ fontWeight: 600, mb: 3, wordBreak: 'break-word' }}>{event.name}</Typography>
                                    <Grid container spacing={2} sx={{ mb: 4 }}>
                                        <Grid item xs={12} sm={6}>{cell('Starts', dateStr(st), timeStr(st))}</Grid>
                                        <Grid item xs={12} sm={6}>{cell('Ends', dateStr(en), timeStr(en) + (duration ? ` · ${duration}` : ''))}</Grid>
                                        <Grid item xs={12} sm={6}>{cell('Venue', venueLabel(event, 'Not yet decided', { staff: !!user && user.role !== UserRole.STUDENT }))}</Grid>
                                        <Grid item xs={12} sm={6}>{cell('Organised by', (event.scheduleSource === 'CALENDAR_PDF' && event.clubName) || club?.name || event.clubName || '-', cr ? `Posted ${dateStr(cr)}, ${timeStr(cr)}` : undefined)}</Grid>
                                    </Grid>
                                </>
                            );
                        })()}
                    </Box>

                    <GlassCard sx={{ p: 4, mb: 4 }}>
                        <Typography variant="h5" sx={{ fontWeight: 600, mb: 3 }}>About this Event</Typography>
                        <Typography variant="body1" sx={{ color: 'var(--text-muted)', lineHeight: 1.8, mb: 4 }}>
                            {event.description}
                        </Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                            {(event.tags || []).map(tag => (
                                <Chip
                                    key={tag}
                                    label={`#${tag}`}
                                    sx={{ background: 'var(--primary-glow)', color: 'var(--accent-text)', fontWeight: 600, border: '1px solid var(--primary)' }}
                                />
                            ))}
                        </Box>
                    </GlassCard>

                    <GlassCard sx={{ p: 4 }}>
                        <Typography variant="h5" sx={{ fontWeight: 600, mb: 3 }}>Organizer</Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                            <Avatar
                                src={clubLogo(club)}
                                alt={club?.name}
                                onClick={() => club && navigate(`/clubs/${club.clubId}`)}
                                sx={{ width: 80, height: 80, fontSize: '2rem', bgcolor: 'var(--primary)', color: '#fff', cursor: club ? 'pointer' : 'default', border: '1px solid var(--line-strong)' }}
                            >
                                {(club?.name || event.clubName || '?')[0]}
                            </Avatar>
                            <Box>
                                <Typography
                                    variant="h5"
                                    onClick={() => club && navigate(`/clubs/${club.clubId}`)}
                                    sx={{ fontWeight: 600, cursor: 'pointer', '&:hover': { color: 'var(--accent-text)' } }}
                                >
                                    {club?.name || event.clubName}
                                </Typography>
                                <Typography variant="body2" color="var(--text-muted)">{isCampusEvent(event) ? 'Campus event, open to all students' : 'Official University Club'}</Typography>
                            </Box>
                        </Box>
                    </GlassCard>
                </Grid>

                <Grid item xs={12} md={4}>
                    <GlassCard sx={{ p: 4, position: 'sticky', top: 24 }}>
                        <Box sx={{ mb: 4 }}>
                            <Typography variant="subtitle2" color="var(--text-dim)" sx={{ mb: 1 }}>ENTRY</Typography>
                            <Typography variant="h3" sx={{ fontWeight: 600, color: 'var(--accent-text)' }}>
                                FREE
                            </Typography>
                        </Box>

                        <Divider sx={{ mb: 4, borderColor: 'var(--border-glass)' }} />

                        <Grid container spacing={2} sx={{ mb: 4 }}>
                            <Grid item xs={12}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                                    <Groups sx={{ color: 'var(--secondary)' }} />
                                    <Box>
                                        <Typography variant="body2" color="var(--text-muted)">Capacity</Typography>
                                        <Typography variant="h6" sx={{ fontWeight: 600 }}>{live ? live.confirmed : event.registeredCount} / {event.capacity}</Typography>
                                        {((live ? live.waitlisted : (event as any).waitlistCount) || 0) > 0 && (
                                            <Typography variant="caption" color="var(--text-muted)">{live ? live.waitlisted : (event as any).waitlistCount} on the waitlist</Typography>
                                        )}
                                    </Box>
                                </Box>
                            </Grid>
                            <Grid item xs={12}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                                    <Payments sx={{ color: 'var(--accent)' }} />
                                    <Box>
                                        <Typography variant="body2" color="var(--text-muted)">Format</Typography>
                                        <Typography variant="h6" sx={{ fontWeight: 600 }}>Open Attendance</Typography>
                                    </Box>
                                </Box>
                            </Grid>
                        </Grid>

                        <Box sx={{ mb: 3 }}>
                            <Typography variant="body2" color="var(--text-muted)" sx={{ mb: 1 }}>Add to your calendar</Typography>
                            <AddToCalendar event={event} />
                        </Box>

                        {user?.role === UserRole.ADMINISTRATOR ? (
                            <Box sx={{ p: 2.5, borderRadius: '14px', border: '1px solid var(--line-strong)', background: 'var(--indigo-soft)' }}>
                                <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Admin view</Typography>
                                <Typography variant="body2" sx={{ color: 'var(--text-secondary)', mb: 2 }}>
                                    {isCampusEvent(event)
                                        ? 'This is a Student Affairs event. See who registered, take attendance or edit it from Events monitoring.'
                                        : "Admins don't RSVP to club events. You can follow registrations here and edit or remove the event from Events monitoring."}
                                </Typography>
                                <GradientButton fullWidth onClick={() => navigate('/admin/events')}>Open Events monitoring</GradientButton>
                            </Box>
                        ) : user?.role === UserRole.CLUB_OFFICER ? (
                            /* Club managers run events; they don't register for them (same as admins). */
                            <Box sx={{ p: 2.5, borderRadius: '14px', border: '1px solid var(--line-strong)', background: 'var(--indigo-soft)' }}>
                                <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Club manager view</Typography>
                                <Typography variant="body2" sx={{ color: 'var(--text-secondary)', mb: rsvp ? 1.5 : 2 }}>
                                    Club managers don't register for events. You can follow registrations and attendance from your Events page.
                                </Typography>
                                {rsvp && (
                                    <Link component="button" variant="body2" sx={{ display: 'block', mb: 2, color: 'var(--text-dim)' }} onClick={handleCancelRSVP} disabled={actionLoading}>
                                        Remove my earlier registration
                                    </Link>
                                )}
                                <GradientButton fullWidth onClick={() => navigate('/events')}>Open Events</GradientButton>
                            </Box>
                        ) : !rsvp ? (
                            <>
                                {isRegistrationClosed(event) ? (
                                    <Button
                                        fullWidth
                                        variant="outlined"
                                        size="large"
                                        disabled
                                        sx={{ textTransform: 'none', fontWeight: 600, borderColor: 'var(--border-glass)', color: 'var(--text-muted)' }}
                                    >
                                        Registration Closed (Event Started)
                                    </Button>
                                ) : (!user || !club || user.role !== UserRole.STUDENT || user.joinedClubs?.includes(event.clubId)) ? (
                                    <GradientButton
                                        fullWidth
                                        size="large"
                                        onClick={handleRSVP}
                                        disabled={actionLoading}
                                    >
                                        {actionLoading ? 'Processing...' : ((live ? live.confirmed : event.registeredCount) >= event.capacity && event.capacity > 0 ? 'Join Waitlist' : 'RSVP Now')}
                                    </GradientButton>
                                ) : (
                                    <Stack spacing={2}>
                                        <GradientButton
                                            fullWidth
                                            size="large"
                                            onClick={handleJoinClub}
                                            disabled={actionLoading}
                                        >
                                            {actionLoading ? 'Joining...' : 'Join Club'}
                                        </GradientButton>
                                        <Button
                                            fullWidth
                                            variant="outlined"
                                            size="large"
                                            disabled
                                            sx={{ textTransform: 'none', fontWeight: 600 }}
                                        >
                                            RSVP (Join club first)
                                        </Button>
                                    </Stack>
                                )}
                            </>
                        ) : (
                            <Box sx={{ textAlign: 'center' }}>
                                <Box
                                    sx={{
                                        p: 3,
                                        borderRadius: 3,
                                        background: rsvp.status === RSVPStatus.CONFIRMED ? 'var(--secondary-glow)' : 'var(--primary-glow)',
                                        color: rsvp.status === RSVPStatus.CONFIRMED ? 'var(--secondary)' : 'var(--primary)',
                                        border: '1px solid currentColor',
                                        mb: 3
                                    }}
                                >
                                    <EmojiEvents sx={{ fontSize: 40, mb: 1 }} />
                                    <Typography variant="h6" sx={{ fontWeight: 600 }}>
                                        {rsvp.status === RSVPStatus.CONFIRMED ? 'Spot Confirmed!' : 'Waitlisted'}
                                    </Typography>
                                    <Typography variant="body2">
                                        {rsvp.status === RSVPStatus.CONFIRMED ? 'You are all set to attend.' : (position ? `You are #${position} on the waitlist.` : 'You are on the waitlist.')}
                                    </Typography>
                                </Box>
                                <Link
                                    component="button"
                                    variant="body2"
                                    sx={{ color: 'var(--text-dim)' }}
                                    onClick={handleCancelRSVP}
                                    disabled={actionLoading}
                                >
                                    Cancel RSVP
                                </Link>
                                {rsvp.status === RSVPStatus.CONFIRMED && user && (
                                    <Typography sx={{ mt: 2, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                        At the event, show <strong>My attendance QR</strong> from your dashboard {isCampusEvent(event) ? 'to the organisers' : 'to the club officer'} to get checked in.
                                    </Typography>
                                )}
                            </Box>
                        )}

                        <Box sx={{ mt: 4, p: 2, borderRadius: 2, background: 'rgba(255,255,255,0.02)', display: 'flex', alignItems: 'center', gap: 2 }}>
                            <Info fontSize="small" sx={{ color: 'var(--accent-text)' }} />
                            <Typography variant="caption" color="var(--text-dim)">
                                {user?.role === UserRole.ADMINISTRATOR || user?.role === UserRole.CLUB_OFFICER
                                    ? `${live ? live.confirmed : event.registeredCount} of ${event.capacity} seats taken${isRegistrationClosed(event) ? ' · registrations closed' : ''}.`
                                    : isRegistrationClosed(event) ? 'Registrations for this event are officially closed.' : 'RSVP closing soon. Early bird benefits may apply.'}
                            </Typography>
                        </Box>
                    </GlassCard>
                </Grid>
            </Grid>
        </Box>
    );
};
