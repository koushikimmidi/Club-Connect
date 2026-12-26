import { CampusAnnouncements } from './CampusAnnouncements';
import { FormsNotice } from '../forms/FormsNotice';
import { ChallengeProgress } from './ChallengeProgress';
import { PushOptIn } from '../notifications/PushOptIn';
import { RecommendedEvents } from './RecommendedEvents';
import { MyAttendanceQR } from './MyAttendanceQR';
import { LiveQuizNow } from './LiveQuizNow';
import { registrationService } from '../../services/registrationService';
import { leaderboardService, POINTS_PER_BADGE, POINTS_PER_EVENT } from '../../services/leaderboardService';
import { getPointsBreakdown, PointsBreakdown } from '../../services/pointsService';
import { PointsBreakdownDialog } from './PointsBreakdownDialog';
import { catalogService } from '../../services/catalogService';
import React, { useEffect, useState, useCallback } from 'react';
import { Grid, Typography, Box, Skeleton, Divider, Chip, Button, Radio, RadioGroup, FormControlLabel, FormControl, TextField, CircularProgress, Stack } from '@mui/material';
import {
    EmojiEvents as TrophyIcon,
    CalendarMonth as CalendarIcon,
    MilitaryTech as BadgeIcon,
    Leaderboard as LeaderboardIcon,
    Event as EventIcon,
    Poll as PollIcon,
} from '@mui/icons-material';
import { GlassCard, GradientButton, StatIconBox } from '../shared/DesignSystem';
import { eventRepository } from '../../repositories/eventRepository';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { rsvpRepository } from '../../repositories/rsvpRepository';
import { engagementRepository, isEngagementExpired } from '../../repositories/engagementRepository';
import { listStudentBadges, monthLabel } from '../../services/clubBadgeService';
import { clubService } from '../../services/clubService';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Event, UserRole, Badge, RSVPStatus, ClubRole, RSVP, Engagement, EngagementResponse, EngagementType } from '../../types';
import { useNavigate } from 'react-router-dom';
import { isCampusEvent, isEventCompleted, isEventStarted, toMs } from '../../utils/eventUtils';

const greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

interface StatCardProps {
    icon: React.ReactNode;
    label: string;
    value: string | number;
    variant: 'points' | 'events' | 'badges' | 'rank';
    onClick?: () => void;
    hint?: string;
}

const StatCard: React.FC<StatCardProps> = ({ icon, label, value, variant, onClick, hint }) => (
    <GlassCard
        {...(onClick ? { role: 'button', tabIndex: 0, onClick, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } } : {})}
        sx={{
        cursor: onClick ? 'pointer' : 'default',
        p: { xs: 2, sm: 3 },
        display: 'flex',
        flexDirection: { xs: 'column', sm: 'row' },
        alignItems: { xs: 'flex-start', sm: 'center' },
        gap: { xs: 1.5, sm: 2.5 },
        height: '100%',
        minWidth: 0,
    }}>
        <StatIconBox variant={variant}>
            {icon}
        </StatIconBox>
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 500, mb: 0.4, lineHeight: 1.25 }}>
                {label}
            </Typography>
            <Typography sx={{ fontSize: { xs: '1.75rem', sm: '2.25rem' }, fontWeight: 600, color: 'var(--ink)', lineHeight: 1, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums' }}>
                {value}
            </Typography>
            {hint && <Typography sx={{ fontSize: '0.74rem', color: 'var(--accent-text)', fontWeight: 500, mt: 0.6, lineHeight: 1.3 }}>{hint}{'\u00a0→'}</Typography>}
        </Box>
    </GlassCard>
);

export const Dashboard: React.FC = () => {
    const { user, refreshUser } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();
    const [events, setEvents] = useState<Event[]>([]);
    const [loading, setLoading] = useState(true);
    const [points, setPoints] = useState(0);
    const [breakdown, setBreakdown] = useState<PointsBreakdown | null>(null);
    const [pointsOpen, setPointsOpen] = useState(false);
    const [eventsAttended, setEventsAttended] = useState(0);
    const [badgesCount, setBadgesCount] = useState(0);
    const [rank, setRank] = useState<string | number>('N/A');
    const [recentBadge, setRecentBadge] = useState<Badge | null>(null);

    // Dynamic membership and registration states
    const [myJoinedClubs, setMyJoinedClubs] = useState<string[]>([]);
    const [registeredEvents, setRegisteredEvents] = useState<Record<string, RSVPStatus>>({});
    const [registeredUpcomingEvents, setRegisteredUpcomingEvents] = useState<Event[]>([]);
    const [actionLoadingMap, setActionLoadingMap] = useState<Record<string, boolean>>({});

    // Engagement states
    const [engagements, setEngagements] = useState<Engagement[]>([]);
    const [myResponses, setMyResponses] = useState<Record<string, EngagementResponse>>({});
    const [allResponsesMap, setAllResponsesMap] = useState<Record<string, EngagementResponse[]>>({});
    const [loadingEngagements, setLoadingEngagements] = useState(true);
    const [submittingResponseMap, setSubmittingResponseMap] = useState<Record<string, boolean>>({});
    const [responseTextMap, setResponseTextMap] = useState<Record<string, string>>({});

    const fetchData = useCallback(async () => {
        if (!user) return;
        try {
            setLoading(true);
            
            // 1. Fetch upcoming events
            setEvents(await catalogService.getUpcomingEvents(5)); // cached catalog: usually 0 reads

            // 2. Fetch user's joined clubs & RSVPs for events
            setMyJoinedClubs(user.joinedClubs || []);
            let studentRsvps: RSVP[] = [];
            try {
                studentRsvps = await rsvpRepository.getRSVPsByStudent(user.userId);
                const rsvpsMap: Record<string, RSVPStatus> = {};
                studentRsvps.forEach(r => {
                    rsvpsMap[r.eventId] = r.status;
                });
                setRegisteredEvents(rsvpsMap);
            } catch (e) {
                console.error('Error fetching student RSVPs:', e);
            }

            // Fetch user's upcoming registered events details
            try {
                const registeredEventsList: Event[] = [];
                for (const rsvp of studentRsvps) {
                    if (rsvp.status === RSVPStatus.CONFIRMED || rsvp.status === RSVPStatus.WAITLISTED) {
                        const ev = await eventRepository.getEventById(rsvp.eventId);
                        if (ev) {
                            registeredEventsList.push(ev);
                        }
                    }
                }
                const upcomingRegistered = registeredEventsList.filter(e => {
                    return !isEventCompleted(e) && !isEventStarted(e);
                }).sort((a, b) => {
                    return toMs(a.startTime) - toMs(b.startTime);
                });
                setRegisteredUpcomingEvents(upcomingRegistered);
            } catch (e) {
                console.error('Error loading registered events details:', e);
            }

            // 3. Fetch attendance
            const attendance = await attendanceRepository.getAttendanceByUser(user.userId);
            const attCount = attendance?.length || 0;
            setEventsAttended(attCount);

            // 4. Badges awarded by club managers (older automatic badges aren't counted)
            const clubAwards = await listStudentBadges(user.userId).catch(() => []);
            const bCount = clubAwards.length;
            setBadgesCount(bCount);

            // 5. Points, item by item (10 per attended event in any club, badges, challenges)
            try {
                const bd = await getPointsBreakdown(user.userId);
                setBreakdown(bd);
                setPoints(bd.total);
            } catch (e) {
                console.error('Error loading points:', e);
                setPoints(attCount * POINTS_PER_EVENT + bCount * POINTS_PER_BADGE);
            }

            // 6. Most recent badge
            if (clubAwards[0]) {
                const a = clubAwards[0];
                setRecentBadge({ badgeId: a.badgeId, name: a.badgeName, description: `${a.clubName}${a.period ? ` · ${monthLabel(a.period)}` : ''}`, iconUrl: a.design?.mode === 'image' ? a.design.imageUrl || '' : '' } as any);
            }

            // 7. Rank from the precomputed leaderboard (1–3 reads instead of scanning every
            //    student, badge and attendance record)
            try {
                const { rank: myRank } = await leaderboardService.getRankForUser(user.userId);
                setRank(myRank ?? 'N/A');
            } catch (e) {
                console.error('Error loading rank:', e);
                setRank('N/A');
            }

            // 8. Fetch Engagements and student's responses
            try {
                setLoadingEngagements(true);
                const joinedClubs = user.joinedClubs || [];
                if (joinedClubs.length > 0) {
                    const clubEngs = await engagementRepository.getEngagementsForClubs(joinedClubs);
                    // Engagements show on the dashboard for 24 hours after they're posted.
                    const DAY = 24 * 60 * 60 * 1000;
                    const postedMs = (t: any) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : t ? new Date(t).getTime() : 0);
                    const activeEngs = clubEngs.filter(e => e.status === 'ACTIVE' && !isEngagementExpired(e) && Date.now() - postedMs(e.createdAt) < DAY);
                    setEngagements(activeEngs);

                    const responsesMap: Record<string, EngagementResponse> = {};
                    const allRespsMap: Record<string, EngagementResponse[]> = {};
                    await Promise.all(activeEngs.map(async (eng) => {
                        const responses = await engagementRepository.getEngagementResponses(eng.engagementId);
                        allRespsMap[eng.engagementId] = responses;
                        const myResp = responses.find(r => r.studentId === user.userId);
                        if (myResp) {
                            responsesMap[eng.engagementId] = myResp;
                        }
                    }));
                    setMyResponses(responsesMap);
                    setAllResponsesMap(allRespsMap);
                } else {
                    setEngagements([]);
                    setMyResponses({});
                    setAllResponsesMap({});
                }
            } catch (err) {
                console.error('Error fetching engagements/responses:', err);
            } finally {
                setLoadingEngagements(false);
            }

        } catch (error) {
            console.error('Error fetching dashboard data:', error);
        } finally {
            setLoading(false);
        }
    }, [user]);

    const handleJoinClub = async (clubId: string) => {
        if (!user) return;
        try {
            setActionLoadingMap(prev => ({ ...prev, [clubId]: true }));
            await clubService.addMember(clubId, user.userId, ClubRole.MEMBER);
            await refreshUser();
            setMyJoinedClubs(prev => [...prev, clubId]);
            showToast('Successfully joined the club!', 'success');
            await fetchData();
        } catch (error: any) {
            console.error('Error joining club:', error);
            showToast(error.message || 'Failed to join club', 'error');
        } finally {
            setActionLoadingMap(prev => ({ ...prev, [clubId]: false }));
        }
    };

    const handleRegisterEvent = async (event: Event) => {
        if (!user) return;
        const eventId = event.eventId;
        try {
            setActionLoadingMap(prev => ({ ...prev, [eventId]: true }));
            const result = await registrationService.register(user.userId, eventId);
            catalogService.invalidate();
            showToast(
                result.status === RSVPStatus.WAITLISTED
                    ? `Added to the waitlist (position ${result.waitlistPosition}).`
                    : 'Successfully registered for the event!',
                'success'
            );
            await fetchData();
        } catch (error: any) {
            console.error('Error registering for event:', error);
            showToast(error.message || 'Failed to register', 'error');
        } finally {
            setActionLoadingMap(prev => ({ ...prev, [eventId]: false }));
        }
    };

    const handleEngagementResponseSubmit = async (engagement: Engagement) => {
        if (!user) return;
        const engId = engagement.engagementId;

        // Check if deadline has passed
        if (isEngagementExpired(engagement)) {
            showToast('The deadline for this activity has passed. Responses are no longer accepted.', 'error');
            return;
        }

        const responseValue = responseTextMap[engId]?.trim();

        if (!responseValue) {
            showToast('Please provide a response before submitting.', 'warning');
            return;
        }

        try {
            setSubmittingResponseMap(prev => ({ ...prev, [engId]: true }));

            // 1. Submit response
            await engagementRepository.submitEngagementResponse({
                engagementId: engId,
                clubId: engagement.clubId,
                studentId: user.userId,
                studentName: `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || user.email,
                studentEmail: user.email,
                responseValue,
                submittedAt: new Date() as any,
            });

            // 2. If it is a POLL, update the votes inside the options
            if (engagement.type === EngagementType.POLL && engagement.options) {
                const updatedOptions = engagement.options.map(opt => {
                    if (opt.text.trim().toLowerCase() === responseValue.trim().toLowerCase()) {
                        return { ...opt, votes: (opt.votes || 0) + 1 };
                    }
                    return opt;
                });
                await engagementRepository.updateEngagement(engId, {
                    options: updatedOptions,
                });
            }

            showToast('Response submitted successfully!', 'success');
            await fetchData();
        } catch (error: any) {
            console.error('Error submitting response:', error);
            showToast(error.message || 'Failed to submit response', 'error');
        } finally {
            setSubmittingResponseMap(prev => ({ ...prev, [engId]: false }));
        }
    };

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    return (
        <Box>
            <PointsBreakdownDialog open={pointsOpen} onClose={() => setPointsOpen(false)} data={breakdown} loading={loading && !breakdown} />
            <FormsNotice />
            {/* Page Heading */}
            <Grid container spacing={2.5} sx={{ mb: 3 }}>
                <Grid item xs={12} lg={user?.role === UserRole.STUDENT ? 8 : 12}>
                    <Box sx={{
                        position: 'relative', overflow: 'hidden', height: '100%',
                        background: 'var(--bg-card)', color: 'var(--ink)', backdropFilter: 'blur(18px) saturate(140%)',
                        border: '1px solid var(--line)', boxShadow: 'var(--shadow-card), var(--card-inset)', borderRadius: '20px',
                        p: { xs: 2.5, sm: 4 },
                    }}>
                        <Box sx={{ position: 'absolute', width: 260, height: 260, borderRadius: '50%', background: 'radial-gradient(circle, var(--hero-glow-1), transparent 68%)', right: -70, top: -110, pointerEvents: 'none' }} />
                        <Box sx={{ position: 'absolute', width: 180, height: 180, borderRadius: '50%', background: 'radial-gradient(circle, var(--hero-glow-2), transparent 70%)', right: 120, bottom: -100, pointerEvents: 'none', display: { xs: 'none', sm: 'block' } }} />
                        <Box sx={{ position: 'relative', maxWidth: 620 }}>
                            <Box sx={{ display: 'inline-block', background: 'var(--crimson-50)', color: 'var(--accent-text)', boxShadow: 'inset 0 0 0 1px var(--crimson-100)', borderRadius: '999px', px: 1.4, py: 0.3, fontSize: '0.78rem', fontWeight: 500, mb: 1.4 }}>
                                {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
                            </Box>
                            <Typography variant="h4" sx={{ color: 'var(--ink)', fontSize: { xs: '1.75rem', sm: '2.4rem' }, lineHeight: 1.1, mb: 0.8 }}>
                                {greeting()}, <span className="font-serif-accent" style={{ color: 'var(--accent-text)' }}>{user?.profile?.firstName || 'there'}</span>
                            </Typography>
                            <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.98rem', mb: 2.2 }}>
                                Here's what's happening in your clubs today.
                            </Typography>
                            <Box sx={{ display: 'flex', gap: 1.2, flexWrap: 'wrap' }}>
                                <GradientButton onClick={() => navigate('/events')}>
                                    Browse events
                                </GradientButton>
                                <GradientButton onClick={() => navigate('/clubs')} sx={{ background: 'var(--bg-card-solid)', color: 'var(--ink)', boxShadow: 'inset 0 0 0 1px var(--line-strong)', '&:hover': { background: 'var(--bg-card-solid)', boxShadow: 'inset 0 0 0 1px var(--line-strong)' } }}>
                                    Find clubs
                                </GradientButton>
                            </Box>
                        </Box>
                    </Box>
                </Grid>
                {user && user.role === UserRole.STUDENT && (
                    <Grid item xs={12} lg={4}>
                        <MyAttendanceQR user={user} />
                    </Grid>
                )}
            </Grid>

            {/* Stat Cards */}
            <Grid container spacing={{ xs: 1.5, sm: 2.5 }} sx={{ mb: 4 }} className="stagger">
                <Grid item xs={6} lg={3}>
                    <StatCard
                        icon={<TrophyIcon fontSize="inherit" />}
                        label="Your Points"
                        value={points}
                        variant="points"
                        onClick={() => setPointsOpen(true)}
                        hint="See how you earned them"
                    />
                </Grid>
                <Grid item xs={6} lg={3}>
                    <StatCard
                        icon={<CalendarIcon fontSize="inherit" />}
                        label="Events Attended"
                        value={eventsAttended}
                        variant="events"
                    />
                </Grid>
                <Grid item xs={6} lg={3}>
                    <StatCard
                        icon={<BadgeIcon fontSize="inherit" />}
                        label="Badges Earned"
                        value={badgesCount}
                        variant="badges"
                    />
                </Grid>
                <Grid item xs={6} lg={3}>
                    <StatCard
                        icon={<LeaderboardIcon fontSize="inherit" />}
                        label="Leaderboard Rank"
                        value={rank}
                        variant="rank"
                    />
                </Grid>
            </Grid>

            <PushOptIn />

            {user && user.role !== UserRole.ADMINISTRATOR && (
                <LiveQuizNow clubIds={myJoinedClubs} eventIds={Object.keys(registeredEvents)} />
            )}

            {user && <CampusAnnouncements user={user} />}

            {user && user.role === UserRole.STUDENT && (
                <RecommendedEvents user={user} excludeEventIds={Object.keys(registeredEvents)} />
            )}

            {/* Main Content */}
            <Grid container spacing={3}>
                {/* Upcoming Events */}
                <Grid item xs={12} md={8}>
                    {user?.role === UserRole.STUDENT && (
                        <Box sx={{ mb: 4 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '1.05rem', mb: 2, color: 'var(--text-main)' }}>
                                Your Registered Events
                            </Typography>
                            <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
                                {loading ? (
                                    <Box sx={{ p: 3 }}>
                                        {[1, 2].map(i => <Skeleton key={i} height={60} sx={{ mb: 1, borderRadius: 1 }} />)}
                                    </Box>
                                ) : registeredUpcomingEvents.length > 0 ? (
                                    <Box>
                                        {registeredUpcomingEvents.map((event, idx) => {
                                            const rsvpStatus = registeredEvents[event.eventId];
                                            return (
                                                <React.Fragment key={event.eventId}>
                                                    <Box 
                                                        sx={{
                                                            display: 'flex', 
                                                            flexDirection: { xs: 'column', md: 'row' },
                                                            alignItems: { xs: 'flex-start', md: 'center' }, 
                                                            gap: 2,
                                                            p: 2.5, px: 3,
                                                            '&:hover': { backgroundColor: 'var(--sun-soft)' },
                                                            transition: 'background 0.15s ease',
                                                        }}
                                                    >
                                                        <Box sx={{
                                                            width: 44, height: 44, borderRadius: '10px',
                                                            background: 'var(--mint)', border: '1px solid var(--line-strong)',
                                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                            flexShrink: 0,
                                                        }}>
                                                            <EventIcon sx={{ color: 'var(--ink)', fontSize: '1.2rem' }} />
                                                        </Box>
                                                        <Box sx={{ flex: 1 }}>
                                                            <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                                                                {event.name}
                                                            </Typography>
                                                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 0.2 }}>
                                                                {event.startTime?.toDate ? event.startTime.toDate().toLocaleDateString('en-US', {
                                                                    weekday: 'short', month: 'short', day: 'numeric'
                                                                }) : (event.startTime instanceof Date ? event.startTime : new Date(event.startTime as any)).toLocaleDateString('en-US', {
                                                                    weekday: 'short', month: 'short', day: 'numeric'
                                                                })} · {event.startTime?.toDate ? event.startTime.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (event.startTime instanceof Date ? event.startTime : new Date(event.startTime as any)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                            </Typography>
                                                        </Box>
                                                        
                                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', width: { xs: '100%', md: 'auto' }, justifyContent: { xs: 'flex-start', md: 'flex-end' } }}>
                                                            <Chip 
                                                                label={rsvpStatus === RSVPStatus.WAITLISTED ? 'Waitlisted' : 'Registered'} 
                                                                size="small" 
                                                                color="success"
                                                                variant="outlined"
                                                                sx={{ fontWeight: 600, fontSize: '0.72rem' }} 
                                                            />
                                                            <Button 
                                                                size="small" 
                                                                variant="outlined"
                                                                onClick={() => navigate(`/events/${event.eventId}`)}
                                                                sx={{ 
                                                                    textTransform: 'none', 
                                                                    fontWeight: 600, 
                                                                    fontSize: '0.75rem', 
                                                                    color: 'var(--text-secondary)',
                                                                    borderColor: 'var(--border-card)',
                                                                    '&:hover': { borderColor: 'var(--border-light)', bgcolor: 'var(--sun-soft)' }
                                                                }}
                                                            >
                                                                View Details
                                                            </Button>
                                                        </Box>
                                                    </Box>
                                                    {idx < registeredUpcomingEvents.length - 1 && (
                                                        <Divider sx={{ mx: 3, borderColor: 'var(--border-card)' }} />
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </Box>
                                ) : (
                                    <Box sx={{
                                        display: 'flex', flexDirection: 'column',
                                        alignItems: 'center', justifyContent: 'center',
                                        py: 4, px: 4,
                                    }}>
                                        <Typography sx={{ fontWeight: 600, color: 'var(--text-secondary)', mb: 0.5, fontSize: '0.9rem' }}>
                                            No registered events yet.
                                        </Typography>
                                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', mb: 1.5 }}>
                                            Register for upcoming events to see them here!
                                        </Typography>
                                        <Button 
                                            size="small" 
                                            variant="outlined"
                                            onClick={() => navigate('/events')}
                                            sx={{ textTransform: 'none', fontWeight: 600 }}
                                        >
                                            Browse Events
                                        </Button>
                                    </Box>
                                )}
                            </GlassCard>
                        </Box>
                    )}

                    {/* Active Club Engagements */}
                    {user?.role === UserRole.STUDENT && (
                        <Box sx={{ mb: 4 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '1.05rem', mb: 2, color: 'var(--text-main)' }}>
                                Active Club Engagements
                            </Typography>
                            <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
                                {loadingEngagements ? (
                                    <Box sx={{ p: 3 }}>
                                        <Skeleton height={60} sx={{ mb: 1, borderRadius: 1 }} />
                                        <Skeleton height={60} sx={{ borderRadius: 1 }} />
                                    </Box>
                                ) : engagements.length > 0 ? (
                                    <Box>
                                        {engagements.map((eng, idx) => {
                                            const hasResponded = !!myResponses[eng.engagementId];
                                            const userResponse = myResponses[eng.engagementId];
                                            const isPoll = eng.type === EngagementType.POLL;
                                            const isSubmitting = !!submittingResponseMap[eng.engagementId];
                                            const currentText = responseTextMap[eng.engagementId] || '';
                                            const isExpired = isEngagementExpired(eng);

                                            // Calculate total votes for poll dynamically from all responses
                                            const responsesList = allResponsesMap[eng.engagementId] || [];
                                            const dynamicOptions = eng.options?.map(opt => {
                                                const votesCount = responsesList.filter(r => r.responseValue?.trim().toLowerCase() === opt.text?.trim().toLowerCase()).length;
                                                return { ...opt, votes: votesCount };
                                            }) || [];
                                            const totalVotes = dynamicOptions.reduce((sum, o) => sum + o.votes, 0);

                                            return (
                                                <React.Fragment key={eng.engagementId}>
                                                    <Box 
                                                        sx={{
                                                            p: 3,
                                                            '&:hover': { backgroundColor: 'var(--sun-soft)' },
                                                            transition: 'background 0.15s ease',
                                                        }}
                                                    >
                                                        <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', mb: 2 }}>
                                                            <Box sx={{
                                                                width: 40, height: 40, borderRadius: '8px',
                                                                background: 'var(--sun)', border: '1px solid var(--line-strong)',
                                                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                                flexShrink: 0, color: 'var(--accent-gold)'
                                                            }}>
                                                                <PollIcon sx={{ fontSize: '1.25rem' }} />
                                                            </Box>
                                                            <Box sx={{ flex: 1 }}>
                                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 0.5 }}>
                                                                    <Typography sx={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-main)' }}>
                                                                        {eng.title}
                                                                    </Typography>
                                                                    <Chip 
                                                                        label={eng.type} 
                                                                        size="small" 
                                                                        color="primary"
                                                                        variant="outlined"
                                                                        sx={{ fontWeight: 600, fontSize: '0.68rem', height: 20 }} 
                                                                    />
                                                                    <Chip 
                                                                        label={eng.clubName || 'Club Announcement'} 
                                                                        size="small" 
                                                                        sx={{ bgcolor: 'rgba(163, 19, 63,0.06)', color: 'var(--accent-text)', fontWeight: 600, fontSize: '0.68rem', height: 20 }} 
                                                                    />
                                                                </Box>
                                                                <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                                                    {eng.description}
                                                                </Typography>
                                                                {eng.challengeGoal && user && (
                                                                    <ChallengeProgress engagement={eng} userId={user.userId} />
                                                                )}
                                                                {eng.deadline && (
                                                                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mt: 0.5 }}>
                                                                        Deadline: {eng.deadline.toDate ? eng.deadline.toDate().toLocaleString() : new Date(eng.deadline as any).toLocaleString()}
                                                                    </Typography>
                                                                )}
                                                            </Box>
                                                        </Box>

                                                        {/* Response Section */}
                                                        <Box sx={{ pl: 7 }}>
                                                            {hasResponded ? (
                                                                <Box sx={{ p: 2, borderRadius: 2, bgcolor: 'rgba(16,185,129,0.04)', border: '1px solid rgba(16,185,129,0.1)' }}>
                                                                    <Typography sx={{ fontSize: '0.82rem', color: '#2F7A52', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 0.5, mb: 1.5 }}>
                                                                        ✓ You responded to this activity
                                                                    </Typography>

                                                                    {isPoll && eng.options ? (
                                                                        <Stack spacing={1.5}>
                                                                            {dynamicOptions.map((opt, oIdx) => {
                                                                                const isStudentChoice = userResponse.responseValue?.trim().toLowerCase() === opt.text?.trim().toLowerCase();
                                                                                const percentage = totalVotes > 0 ? Math.round(((opt.votes || 0) / totalVotes) * 100) : 0;
                                                                                return (
                                                                                    <Box key={oIdx}>
                                                                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                                                                                            <Typography sx={{ fontSize: '0.82rem', fontWeight: isStudentChoice ? 700 : 500, color: 'var(--text-main)' }}>
                                                                                                {opt.text} {isStudentChoice && ' (Your Choice)'}
                                                                                            </Typography>
                                                                                            <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                                                                                                {opt.votes || 0} votes ({percentage}%)
                                                                                            </Typography>
                                                                                        </Box>
                                                                                        <Box sx={{ width: '100%', height: 6, bgcolor: 'var(--border-light)', borderRadius: 3, overflow: 'hidden' }}>
                                                                                            <Box sx={{ width: `${percentage}%`, height: '100%', bgcolor: isStudentChoice ? 'var(--accent-gold)' : 'var(--text-muted)', borderRadius: 3 }} />
                                                                                        </Box>
                                                                                    </Box>
                                                                                );
                                                                            })}
                                                                        </Stack>
                                                                    ) : (
                                                                        <Box sx={{ pl: 1, borderLeft: '2px solid var(--accent-gold)' }}>
                                                                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontStyle: 'italic', mb: 0.5 }}>
                                                                                Your response:
                                                                            </Typography>
                                                                            <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-main)', fontWeight: 500 }}>
                                                                                {userResponse.responseValue}
                                                                            </Typography>
                                                                        </Box>
                                                                    )}
                                                                </Box>
                                                            ) : isExpired ? (
                                                                <Box sx={{ p: 2, borderRadius: 2, bgcolor: 'rgba(239,68,68,0.04)', border: '1px solid rgba(239,68,68,0.1)' }}>
                                                                    <Typography sx={{ fontSize: '0.82rem', color: '#B42318', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 0.5, mb: isPoll ? 1.5 : 0 }}>
                                                                        ✕ The deadline for this activity has passed. Responses are no longer accepted.
                                                                    </Typography>
                                                                    {isPoll && eng.options ? (
                                                                        <Stack spacing={1.5}>
                                                                            {dynamicOptions.map((opt, oIdx) => {
                                                                                const percentage = totalVotes > 0 ? Math.round(((opt.votes || 0) / totalVotes) * 100) : 0;
                                                                                return (
                                                                                    <Box key={oIdx}>
                                                                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                                                                                            <Typography sx={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-main)' }}>
                                                                                                {opt.text}
                                                                                            </Typography>
                                                                                            <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                                                                                                {opt.votes || 0} votes ({percentage}%)
                                                                                            </Typography>
                                                                                        </Box>
                                                                                        <Box sx={{ width: '100%', height: 6, bgcolor: 'var(--border-light)', borderRadius: 3, overflow: 'hidden' }}>
                                                                                            <Box sx={{ width: `${percentage}%`, height: '100%', bgcolor: 'var(--text-muted)', borderRadius: 3 }} />
                                                                                        </Box>
                                                                                    </Box>
                                                                                );
                                                                            })}
                                                                        </Stack>
                                                                    ) : null}
                                                                </Box>
                                                            ) : (
                                                                <Box>
                                                                    {isPoll && eng.options ? (
                                                                        <FormControl component="fieldset" fullWidth>
                                                                            <RadioGroup 
                                                                                value={currentText}
                                                                                onChange={e => setResponseTextMap(prev => ({ ...prev, [eng.engagementId]: e.target.value }))}
                                                                            >
                                                                                <Grid container spacing={1}>
                                                                                    {eng.options.map((opt, oIdx) => (
                                                                                        <Grid item xs={12} sm={6} key={oIdx}>
                                                                                            <FormControlLabel 
                                                                                                value={opt.text} 
                                                                                                control={<Radio size="small" sx={{ color: 'var(--accent-gold)', '&.Mui-checked': { color: 'var(--accent-gold)' } }} />} 
                                                                                                label={opt.text}
                                                                                                sx={{ 
                                                                                                    width: '100%',
                                                                                                    border: '1px solid var(--border-light)',
                                                                                                    borderRadius: 2,
                                                                                                    m: 0, px: 2, py: 0.5,
                                                                                                    '&:hover': { bgcolor: 'var(--sun-soft)' }
                                                                                                }}
                                                                                            />
                                                                                        </Grid>
                                                                                    ))}
                                                                                </Grid>
                                                                            </RadioGroup>
                                                                            <Button 
                                                                                variant="contained"
                                                                                onClick={() => handleEngagementResponseSubmit(eng)}
                                                                                disabled={isSubmitting || !currentText}
                                                                                sx={{ 
                                                                                    mt: 2, alignSelf: 'flex-start', textTransform: 'none', fontWeight: 600,
                                                                                    bgcolor: 'var(--accent-gold)', color: 'white',
                                                                                    '&:hover': { bgcolor: 'var(--accent-gold-light)' }
                                                                                }}
                                                                            >
                                                                                {isSubmitting ? <CircularProgress size={20} color="inherit" /> : 'Submit Vote'}
                                                                            </Button>
                                                                        </FormControl>
                                                                    ) : (
                                                                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                                                                            <TextField
                                                                                fullWidth multiline rows={2}
                                                                                placeholder={
                                                                                    eng.type === EngagementType.SURVEY ? "Type your survey response here..." :
                                                                                    eng.type === EngagementType.CHALLENGE ? "Type your challenge answer here..." :
                                                                                    "Write your comment here..."
                                                                                }
                                                                                value={currentText}
                                                                                onChange={e => setResponseTextMap(prev => ({ ...prev, [eng.engagementId]: e.target.value }))}
                                                                                size="small"
                                                                                sx={{
                                                                                    '& .MuiOutlinedInput-root': {
                                                                                        borderRadius: 2,
                                                                                        '&.Mui-focused fieldset': { borderColor: 'var(--accent-gold)' }
                                                                                    }
                                                                                }}
                                                                            />
                                                                            <Button 
                                                                                variant="contained"
                                                                                onClick={() => handleEngagementResponseSubmit(eng)}
                                                                                disabled={isSubmitting || !currentText.trim()}
                                                                                sx={{ 
                                                                                    alignSelf: 'flex-start', textTransform: 'none', fontWeight: 600,
                                                                                    bgcolor: 'var(--accent-gold)', color: 'white',
                                                                                    '&:hover': { bgcolor: 'var(--accent-gold-light)' }
                                                                                }}
                                                                            >
                                                                                {isSubmitting ? <CircularProgress size={20} color="inherit" /> : 'Submit Response'}
                                                                            </Button>
                                                                        </Box>
                                                                    )}
                                                                </Box>
                                                            )}
                                                        </Box>
                                                    </Box>
                                                    {idx < engagements.length - 1 && (
                                                        <Divider sx={{ mx: 3, borderColor: 'var(--border-card)' }} />
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </Box>
                                ) : (
                                    <Box sx={{
                                        display: 'flex', flexDirection: 'column',
                                        alignItems: 'center', justifyContent: 'center',
                                        py: 4, px: 4,
                                    }}>
                                        <Typography sx={{ fontWeight: 600, color: 'var(--text-secondary)', mb: 0.5, fontSize: '0.9rem' }}>
                                            No active club engagements.
                                        </Typography>
                                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                                            Engagements created by your clubs will appear here!
                                        </Typography>
                                    </Box>
                                )}
                            </GlassCard>
                        </Box>
                    )}

                    <Typography sx={{ fontWeight: 600, fontSize: '1.05rem', mb: 2, color: 'var(--text-main)' }}>
                        Upcoming Events
                    </Typography>
                    <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
                        {loading ? (
                            <Box sx={{ p: 3 }}>
                                {[1, 2, 3].map(i => <Skeleton key={i} height={60} sx={{ mb: 1, borderRadius: 1 }} />)}
                            </Box>
                        ) : events.length > 0 ? (
                            <Box>
                                {events.map((event, idx) => {
                                    const campus = isCampusEvent(event);
                                    const hasJoined = campus || myJoinedClubs.includes(event.clubId);
                                    const rsvpStatus = registeredEvents[event.eventId];
                                    const isRegistered = rsvpStatus === RSVPStatus.CONFIRMED || rsvpStatus === RSVPStatus.WAITLISTED;
                                    const isStudent = user?.role === UserRole.STUDENT;

                                    return (
                                        <React.Fragment key={event.eventId}>
                                            <Box 
                                                sx={{
                                                    display: 'flex', 
                                                    flexDirection: { xs: 'column', md: 'row' },
                                                    alignItems: { xs: 'flex-start', md: 'center' }, 
                                                    gap: 2,
                                                    p: 2.5, px: 3,
                                                    '&:hover': { backgroundColor: 'var(--sun-soft)' },
                                                    transition: 'background 0.15s ease',
                                                }}
                                            >
                                                <Box sx={{
                                                    width: 44, height: 44, borderRadius: '10px',
                                                    background: 'var(--indigo-soft)', border: '1px solid var(--line-strong)',
                                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                    flexShrink: 0,
                                                }}>
                                                    <EventIcon sx={{ color: 'var(--accent-text)', fontSize: '1.2rem' }} />
                                                </Box>
                                                <Box sx={{ flex: 1 }}>
                                                    <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-main)' }}>
                                                        {event.name}
                                                    </Typography>
                                                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 0.2 }}>
                                                        {event.startTime.toDate().toLocaleDateString('en-US', {
                                                            weekday: 'short', month: 'short', day: 'numeric'
                                                        })} · {event.startTime.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                    </Typography>
                                                </Box>
                                                
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', width: { xs: '100%', md: 'auto' }, justifyContent: { xs: 'flex-start', md: 'flex-end' } }}>
                                                    {isStudent && (
                                                        <>
                                                            {hasJoined ? (
                                                                <>
                                                                    <Chip 
                                                                        label={campus ? 'Open to all' : 'Joined Club'} 
                                                                        size="small" 
                                                                        sx={{ bgcolor: 'var(--mint)', color: 'var(--ink)', border: '1px solid var(--line-strong)', fontWeight: 600, fontSize: '0.72rem' }} 
                                                                    />
                                                                    {isRegistered ? (
                                                                        <Chip 
                                                                            label={rsvpStatus === RSVPStatus.WAITLISTED ? 'Waitlisted' : 'Registered'} 
                                                                            size="small" 
                                                                            color="primary"
                                                                            variant="outlined"
                                                                            sx={{ fontWeight: 600, fontSize: '0.72rem' }} 
                                                                        />
                                                                    ) : (
                                                                        <Button 
                                                                            size="small" 
                                                                            onClick={() => handleRegisterEvent(event)}
                                                                            disabled={actionLoadingMap[event.eventId]}
                                                                            sx={{ textTransform: 'none', fontWeight: 600, fontSize: '0.75rem', color: 'var(--accent-text)' }}
                                                                        >
                                                                            {actionLoadingMap[event.eventId] ? 'Registering...' : 'Register for Event'}
                                                                        </Button>
                                                                    )}
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Button 
                                                                        size="small" 
                                                                        variant="contained"
                                                                        onClick={() => handleJoinClub(event.clubId)}
                                                                        disabled={actionLoadingMap[event.clubId]}
                                                                        sx={{ 
                                                                            textTransform: 'none', 
                                                                            fontWeight: 600, 
                                                                            fontSize: '0.75rem',
                                                                            bgcolor: 'var(--primary)',
                                                                            '&:hover': { bgcolor: 'var(--primary-dark)' }
                                                                        }}
                                                                    >
                                                                        {actionLoadingMap[event.clubId] ? 'Joining...' : 'Join Club'}
                                                                    </Button>
                                                                    <Button 
                                                                        size="small" 
                                                                        disabled
                                                                        sx={{ 
                                                                            textTransform: 'none', 
                                                                            fontWeight: 600, 
                                                                            fontSize: '0.75rem',
                                                                        }}
                                                                    >
                                                                        Register (Join club first)
                                                                    </Button>
                                                                </>
                                                            )}
                                                        </>
                                                    )}
                                                    <Button 
                                                        size="small" 
                                                        variant="outlined"
                                                        onClick={() => navigate(`/events/${event.eventId}`)}
                                                        sx={{ 
                                                            textTransform: 'none', 
                                                            fontWeight: 600, 
                                                            fontSize: '0.75rem', 
                                                            color: 'var(--text-secondary)',
                                                            borderColor: 'var(--border-card)',
                                                            '&:hover': { borderColor: 'var(--border-light)', bgcolor: 'var(--sun-soft)' }
                                                        }}
                                                    >
                                                        View Details
                                                    </Button>
                                                </Box>
                                            </Box>
                                            {idx < events.length - 1 && (
                                                <Divider sx={{ mx: 3, borderColor: 'var(--border-card)' }} />
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </Box>
                        ) : (
                            <Box sx={{
                                display: 'flex', flexDirection: 'column',
                                alignItems: 'center', justifyContent: 'center',
                                py: 6, px: 4,
                            }}>
                                {/* Calendar Illustration */}
                                <Box sx={{
                                    width: 90, height: 90, borderRadius: '50%',
                                    background: 'var(--sun)', border: '1px solid var(--line-strong)',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    mb: 2.5,
                                }}>
                                    <CalendarIcon sx={{ fontSize: '2.5rem', color: 'var(--accent-text)' }} />
                                </Box>
                                <Typography sx={{ fontWeight: 600, color: 'var(--text-secondary)', mb: 0.5, fontSize: '0.95rem' }}>
                                    No upcoming events found.
                                </Typography>
                                <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                                    Join some clubs to see more!
                                </Typography>
                            </Box>
                        )}
                    </GlassCard>
                </Grid>

                {/* Recent Achievements */}
                <Grid item xs={12} md={4}>
                    <Typography sx={{ fontWeight: 600, fontSize: '1.05rem', mb: 2, color: 'var(--text-main)' }}>
                        Recent Achievements
                    </Typography>
                    <GlassCard>
                        <Box sx={{
                            display: 'flex', flexDirection: 'column',
                            alignItems: 'center', textAlign: 'center', py: 2,
                        }}>
                            {recentBadge ? (
                                <>
                                    {/* Badge Icon Circle */}
                                    <Box sx={{
                                        width: 80, height: 80, borderRadius: '50%',
                                        background: 'var(--coral)', border: '1px solid var(--line-strong)',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        mb: 2,
                                        boxShadow: 'var(--pop-shadow)',
                                    }}>
                                        {recentBadge.iconUrl ? (
                                            <Box component="img" src={recentBadge.iconUrl} alt={recentBadge.name} sx={{ width: 44, height: 44 }} />
                                        ) : (
                                            <BadgeIcon sx={{ color: 'white', fontSize: '2.2rem' }} />
                                        )}
                                    </Box>
                                    <Typography sx={{ fontWeight: 600, fontSize: '1rem', color: 'var(--text-main)', mb: 0.5 }}>
                                        {recentBadge.name}
                                    </Typography>
                                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)', mb: 2.5, px: 2 }}>
                                        {recentBadge.description}
                                    </Typography>
                                </>
                            ) : (
                                <>
                                    {/* Trophy Circle */}
                                    <Box sx={{
                                        width: 80, height: 80, borderRadius: '50%',
                                        background: 'var(--sun)', border: '1px solid var(--line-strong)',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        mb: 2.5,
                                        boxShadow: 'var(--pop-shadow)',
                                    }}>
                                        <TrophyIcon sx={{ color: 'white', fontSize: '2rem' }} />
                                    </Box>
                                    <Typography sx={{ fontSize: '0.88rem', color: 'var(--text-secondary)', mb: 2.5, lineHeight: 1.5 }}>
                                        Earn your first badge by attending an event!
                                    </Typography>
                                </>
                            )}

                            <GradientButton fullWidth onClick={() => navigate('/leaderboard')}>
                                View Leaderboard
                            </GradientButton>
                        </Box>
                    </GlassCard>

                    {/* Quick Links */}
                    <GlassCard sx={{ mt: 2.5 }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '0.88rem', mb: 2, color: 'var(--text-main)' }}>
                            Quick Actions
                        </Typography>
                        {[
                            { label: 'Browse Events', color: 'var(--stat-events)', path: '/events' },
                            { label: 'Join a Club', color: 'var(--accent-text)', path: '/clubs' },
                            { label: 'Notifications', color: 'var(--stat-badges)', path: '/notifications' },
                        ].map((item) => (
                            <Box
                                key={item.label}
                                onClick={() => navigate(item.path)}
                                sx={{
                                    display: 'flex', alignItems: 'center', gap: 1.5,
                                    py: 1.2, cursor: 'pointer',
                                    '&:hover .quick-label': { color: item.color },
                                    '&:not(:last-child)': { borderBottom: '1px solid var(--border-card)' },
                                }}
                            >
                                <Box sx={{ width: 8, height: 8, borderRadius: '50%', background: item.color, flexShrink: 0 }} />
                                <Typography
                                    className="quick-label"
                                    sx={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-secondary)', transition: 'color 0.15s ease' }}
                                >
                                    {item.label}
                                </Typography>
                            </Box>
                        ))}
                    </GlassCard>
                </Grid>
            </Grid>
        </Box>
    );
};
