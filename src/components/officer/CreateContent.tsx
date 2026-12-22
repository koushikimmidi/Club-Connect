import { APPROVAL_MESSAGE, ROLE_LABELS, clubRoleOf, isClubLeader, needsPresidentApproval } from '../../utils/clubPermissions';
import { publishEngagement, publishEvent, requestApproval } from '../../services/clubApprovalService';
import { ClubDetailsTab } from './ClubDetailsTab';
import { MyApprovalRequests } from './ClubApprovalsPage';
import { venueBookingService, AvailabilityResult } from '../../services/venueBookingService';
import { VenueAvailabilityDialog } from './VenueAvailabilityDialog';
import React, { useState, useEffect } from 'react';
import {
    Box, Typography, Tabs, Tab, Grid, MenuItem,
    Checkbox, FormControlLabel, CircularProgress,
    Stack, IconButton, Button, Alert
} from '@mui/material';
import {
    AddCircle, Groups, Event as EventIcon, Announcement, 
    Delete, Security, Search, Person
} from '@mui/icons-material';
import { GlassCard, GradientButton, StyledInput } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { Avatar, Chip } from '@mui/material';
import { clubRepository } from '../../repositories/clubRepository';
import { venueRepository } from '../../repositories/venueRepository';
import {
    Club,
    EngagementType,
    EventType,
    Timestamp,
    Venue,
    EventStatus,
} from '../../types';
import { useToast } from '../../context/ToastContext';
import { conflictDetectionService } from '../../services/conflictDetectionService';
import { aiService } from '../../services/aiService';
import { useLocation } from 'react-router-dom';
import { CAMPUS_CLUB_ID, CAMPUS_CLUB_NAME } from '../../utils/calendarImportHelpers';

interface TabPanelProps {
    children?: React.ReactNode;
    index: number;
    value: number;
}

function TabPanel(props: TabPanelProps) {
    const { children, value, index, ...other } = props;
    return (
        <div
            role="tabpanel"
            hidden={value !== index}
            id={`content-tabpanel-${index}`}
            aria-labelledby={`content-tab-${index}`}
            {...other}
        >
            {value === index && (
                <Box sx={{ pt: 3 }}>
                    {children}
                </Box>
            )}
        </div>
    );
}


const EVENT_TYPE_OPTIONS = [
    { value: EventType.SOCIAL_GATHERING, label: 'Cultural / Social' },
    { value: EventType.WORKSHOP, label: 'Workshop' },
    { value: EventType.SEMINAR, label: 'Seminar' },
    { value: EventType.COMPETITION, label: 'Competition' },
    { value: EventType.HACKATHON, label: 'Hackathon' },
    { value: EventType.MEETING, label: 'Meeting' },
];

const ENGAGEMENT_TYPE_OPTIONS = [
    { value: EngagementType.SURVEY, label: '📝 Survey' },
    { value: EngagementType.POLL, label: '📊 Quick Poll' },
    { value: EngagementType.CHALLENGE, label: '🏆 Challenge' },
    { value: EngagementType.DISCUSSION, label: '💬 Discussion Topic' },
];

export const CreateContent: React.FC = () => {
    const { user, isAdmin } = useAuth();
    const { showToast } = useToast();
    const location = useLocation();
    const [tabValue, setTabValue] = useState(0);

    useEffect(() => {
        if (location.state && typeof (location.state as any).tab === 'number') {
            setTabValue((location.state as any).tab);
        } else {
            const params = new URLSearchParams(location.search);
            const tabParam = params.get('tab');
            if (tabParam === 'club') setTabValue(0);
            else if (tabParam === 'event') setTabValue(1);
            else if (tabParam === 'engagement') setTabValue(2);
        }
    }, [location]);
    const [loading, setLoading] = useState(false);
    const [myClubs, setMyClubs] = useState<Club[]>([]);
    const [venues, setVenues] = useState<Venue[]>([]);
    // Venues can exist twice (e.g. imported twice): show each name once, preferring an open one.
    const uniqueVenues = React.useMemo(() => {
        const byName = new Map<string, Venue>();
        for (const v of venues) {
            const key = (v.name || '').trim().toLowerCase();
            if (!key) continue;
            const cur = byName.get(key);
            if (!cur || (!cur.isAvailable && v.isAvailable)) byName.set(key, v);
        }
        return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [venues]);

    // Form States
    const [eventForm, setEventForm] = useState({
        name: '',
        description: '',
        clubId: '',
        type: EventType.WORKSHOP,
        startTime: '',
        endTime: '',
        registrationDeadline: '',
        capacity: 50,
        venueId: '',
        location: '',
        imageUrl: '',
        notifyMembers: true
    });

    const [engagementForm, setEngagementForm] = useState({
        type: EngagementType.POLL,
        title: '',
        description: '',
        clubId: '',
        pollOptions: ['', ''],
        deadline: '',
        venueId: '',
        date: '',
        time: '',
        notifyMembers: true,
        challengeTarget: 3,
        challengeEventType: '' as EventType | '',
        challengeSameClub: false,
    });

    const [aiEventPrompt, setAiEventPrompt] = useState('');
    const [aiLoading, setAiLoading] = useState(false);
    const [aiPollLoading, setAiPollLoading] = useState(false);

    // Student Affairs events belong to no club; only admins can create them.
    const isCampus = isAdmin && eventForm.clubId === CAMPUS_CLUB_ID;
    const chooseOrganiser = (clubId: string) => setEventForm(prev => ({
        ...prev, clubId, type: clubId === CAMPUS_CLUB_ID ? EventType.SOCIAL_GATHERING : EventType.WORKSHOP,
    }));

    useEffect(() => {
        const fetchData = async () => {
            if (!user) return;
            if (isAdmin) setEventForm(prev => (prev.clubId ? prev : { ...prev, clubId: CAMPUS_CLUB_ID, type: EventType.SOCIAL_GATHERING }));
            try {
                const clubs = isAdmin ? await clubRepository.getAllClubs() : await clubRepository.getClubsByOfficer(user.userId);
                setMyClubs(clubs);
                const allVenues = await venueRepository.getAllVenues();
                setVenues(allVenues);
                
                if (clubs.length > 0) {
                    if (!isAdmin) setEventForm(prev => ({ ...prev, clubId: clubs[0].clubId }));
                    setEngagementForm(prev => ({ ...prev, clubId: clubs[0].clubId }));
                }
            } catch (error) {
                console.error('Error fetching initial data:', error);
            }
        };
        fetchData();
    }, [user, isAdmin]);

    useEffect(() => {
        const handleAIFill = (e: any) => {
            const customEvent = e as any;
            if (!customEvent.detail || customEvent.detail.action !== 'fill-form') return;
            
            const { formType, data } = customEvent.detail;
            
            if (formType === 'event') {
                setTabValue(1);
                setEventForm(prev => ({
                    ...prev,
                    name: data.name || prev.name,
                    description: data.description || prev.description,
                    location: data.location || prev.location
                }));
            } else if (formType === 'engagement') {
                setTabValue(2);
                setEngagementForm(prev => ({
                    ...prev,
                    type: data.type || prev.type,
                    title: data.title || prev.title,
                    description: data.description || prev.description,
                    pollOptions: data.pollOptions || prev.pollOptions
                }));
            }
            
            showToast('Form details auto-populated by Gemini AI! Please review.', 'info');
        };

        window.addEventListener('ai-fill-form', handleAIFill as EventListener);
        return () => {
            window.removeEventListener('ai-fill-form', handleAIFill as EventListener);
        };
    }, [showToast]);

    const handleTabChange = (_: React.SyntheticEvent, newValue: number) => {
        setTabValue(newValue);
    };

    // Submissions
    const handleEventSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user) return;
        if (!eventForm.clubId) {
            showToast('Please select a club first', 'error');
            return;
        }
        const club = myClubs.find(c => c.clubId === eventForm.clubId);
        const leader = isClubLeader(club, user.userId, isAdmin);
        if (!leader && !needsPresidentApproval(club, user.userId, isAdmin)) {
            showToast('Only officers of this club can create events.', 'error');
            return;
        }
        if (!eventForm.startTime || !eventForm.endTime) {
            showToast('Please select both start date/time and end date/time', 'error');
            return;
        }
        const start = new Date(eventForm.startTime);
        const end = new Date(eventForm.endTime);
        if (isNaN(start.getTime()) || isNaN(end.getTime())) {
            showToast('Invalid start or end date/time format', 'error');
            return;
        }
        if (end.getTime() <= start.getTime()) {
            showToast('End time must be after start time', 'error');
            return;
        }
        if (isCampus) {
            if (start.getTime() <= Date.now()) {
                showToast('Choose a start time in the future so students can register.', 'error');
                return;
            }
            if (!(Number(eventForm.capacity) >= 1)) {
                showToast('Enter how many students can register.', 'error');
                return;
            }
            if (eventForm.registrationDeadline && new Date(eventForm.registrationDeadline) > start) {
                showToast('Registration must close before the event starts.', 'error');
                return;
            }
        }
        setLoading(true);
        try {
            // Venue chosen? Make sure it's free first; otherwise show alternatives.
            let venueName = '';
            if (eventForm.venueId) {
                const check = await venueBookingService.checkAvailability(eventForm.venueId, start, end, Number(eventForm.capacity) || undefined);
                venueName = check.venue?.name || '';
                if (!check.available) {
                    setAvailability(check);
                    setAvailabilityOpen(true);
                    showToast('That venue is taken at this time. Pick one of the suggested alternatives.', 'warning');
                    return;
                }
            }
            const selectedClub = myClubs.find(c => c.clubId === eventForm.clubId);
            const eventData: any = {
                clubId: eventForm.clubId,
                clubName: isCampus ? CAMPUS_CLUB_NAME : selectedClub?.name || 'Unknown Club',
                name: eventForm.name,
                description: eventForm.description,
                type: eventForm.type,
                startTime: Timestamp.fromDate(start),
                endTime: Timestamp.fromDate(end),
                capacity: Number(eventForm.capacity),
                registeredCount: 0,
                venueId: eventForm.venueId || 'default-venue',
                location: eventForm.venueId ? '' : eventForm.location,
                status: EventStatus.ACTIVE,
                qrCodeData: `CONNECT-${Date.now()}`,
                tags: eventAiExtras.tags.slice(0, 5),
                ...(eventAiExtras.pitch ? { pitch: eventAiExtras.pitch } : {}),
            };
            if (eventForm.registrationDeadline) {
                eventData.registrationDeadline = Timestamp.fromDate(new Date(eventForm.registrationDeadline));
            }
            if (eventForm.imageUrl) {
                eventData.imageUrl = eventForm.imageUrl;
            }
            if (leader) {
                const r = await publishEvent(eventData, user.userId, { notifyMembers: eventForm.notifyMembers, venueName });
                showToast(r.message, r.venueOk ? 'success' : 'warning');
            } else if (selectedClub) {
                // Vice President / Secretary / Treasurer: the President approves before anything is published.
                const fmtD = (d: Date) => d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
                await requestApproval({
                    club: selectedClub, requester: user, type: 'EVENT', title: eventForm.name,
                    details: [
                        `When: ${fmtD(start)} – ${end.toLocaleTimeString([], { timeStyle: 'short' })}`,
                        `Type: ${eventForm.type.replace('_', ' ').toLowerCase()}`,
                        `Venue: ${venueName || eventForm.location || 'No venue booked'}`,
                        `Seats: ${eventForm.capacity}`,
                        ...(eventForm.registrationDeadline ? [`Registration closes: ${fmtD(new Date(eventForm.registrationDeadline))}`] : []),
                        `Notify members: ${eventForm.notifyMembers ? 'yes' : 'no'}`,
                        `Description: ${eventForm.description.slice(0, 250)}`,
                    ],
                    payload: { event: eventData, notifyMembers: eventForm.notifyMembers, venueName },
                });
                showToast('Sent to your club President for approval. You\'ll be notified when they decide.', 'success');
            }
            setEventForm(prev => ({
                ...prev,
                name: '', description: '', startTime: '', endTime: '',
                registrationDeadline: '', capacity: 50, location: '', imageUrl: ''
            }));
            setEventAiExtras({ tags: [], pitch: '' });
        } catch (error: any) {
            console.error('Error creating event:', error);
            showToast(`Failed to create event: ${error?.code === 'permission-denied' ? 'you do not have permission to create events for this club.' : (error?.message || 'please try again.')}`, 'error');
        } finally {
            setLoading(false);
        }
    };

    const handleEngagementSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user) return;
        if (!engagementForm.clubId) {
            showToast('Please select a club first', 'error');
            return;
        }
        const engClub = myClubs.find(c => c.clubId === engagementForm.clubId);
        const engLeader = isClubLeader(engClub, user.userId, isAdmin);
        if (!engLeader && !needsPresidentApproval(engClub, user.userId, isAdmin)) {
            showToast('Only officers of this club can create engagements.', 'error');
            return;
        }
        setLoading(true);
        try {
            const selectedClub = engClub;
            const engagementData: any = {
                clubId: engagementForm.clubId,
                clubName: selectedClub?.name || 'Unknown Club',
                type: engagementForm.type,
                title: engagementForm.title,
                description: engagementForm.description,
                createdBy: user.userId,
                status: 'ACTIVE'
            };
            if (engagementForm.type === EngagementType.POLL) {
                const pollOptions = engagementForm.pollOptions.filter(o => o.trim() !== '').map(text => ({ text, votes: 0 }));
                if (pollOptions.length > 0) {
                    engagementData.options = pollOptions;
                }
            }
            if (engagementForm.type === EngagementType.CHALLENGE && engagementForm.challengeTarget > 0) {
                engagementData.challengeGoal = {
                    metric: 'EVENTS_ATTENDED',
                    target: Math.round(engagementForm.challengeTarget),
                    eventType: engagementForm.challengeEventType || '',
                    sameClubOnly: engagementForm.challengeSameClub,
                };
            }
            if (engagementForm.venueId) {
                engagementData.venueId = engagementForm.venueId;
            }
            if (engagementForm.date) {
                const timeString = engagementForm.time || '00:00';
                const dateObj = new Date(`${engagementForm.date}T${timeString}`);
                if (isNaN(dateObj.getTime())) {
                    showToast('Invalid date or time format', 'error');
                    setLoading(false);
                    return;
                }
                const year = dateObj.getFullYear();
                if (year < 2000 || year > 2100) {
                    showToast('Please select a valid date between year 2000 and 2100', 'error');
                    setLoading(false);
                    return;
                }
                engagementData.date = Timestamp.fromDate(dateObj);
            }
            if (engagementForm.time) {
                engagementData.time = engagementForm.time;
            }
            if (engagementForm.deadline) {
                const deadlineObj = new Date(engagementForm.deadline);
                if (isNaN(deadlineObj.getTime())) {
                    showToast('Invalid deadline date/time format', 'error');
                    setLoading(false);
                    return;
                }
                const year = deadlineObj.getFullYear();
                if (year < 2000 || year > 2100) {
                    showToast('Please select a valid deadline between year 2000 and 2100', 'error');
                    setLoading(false);
                    return;
                }
                engagementData.deadline = Timestamp.fromDate(deadlineObj);
            }
            if (engLeader) {
                await publishEngagement(engagementData, selectedClub, engagementForm.notifyMembers);
                showToast('Engagement created successfully!', 'success');
            } else if (selectedClub) {
                await requestApproval({
                    club: selectedClub, requester: user, type: 'ENGAGEMENT', title: engagementForm.title,
                    details: [
                        `Type: ${String(engagementForm.type).toLowerCase()}`,
                        ...(engagementData.options ? [`Options: ${engagementData.options.map((o: any) => o.text).join(', ')}`] : []),
                        ...(engagementForm.deadline ? [`Deadline: ${new Date(engagementForm.deadline).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`] : []),
                        `Notify members: ${engagementForm.notifyMembers ? 'yes' : 'no'}`,
                        `Description: ${engagementForm.description.slice(0, 250)}`,
                    ],
                    payload: { engagement: engagementData, notifyMembers: engagementForm.notifyMembers },
                });
                showToast('Sent to your club President for approval.', 'success');
            }

            setEngagementForm(prev => ({
                ...prev,
                title: '', description: '', pollOptions: ['', ''],
                deadline: '', date: '', time: ''
            }));
        } catch (error: any) {
            console.error('Error creating engagement:', error);
            showToast(`Failed to create engagement: ${error.message || error}`, 'error');
        } finally {
            setLoading(false);
        }
    };

    const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
    const [availabilityOpen, setAvailabilityOpen] = useState(false);

    const toLocalInput = (d: Date) => {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const handleCheckEventVenueAvailability = async () => {
        if (!eventForm.venueId || !eventForm.startTime || !eventForm.endTime) {
            showToast('Please select venue, start date/time, and end date/time first', 'warning');
            return;
        }
        const start = new Date(eventForm.startTime);
        const end = new Date(eventForm.endTime);
        if (isNaN(start.getTime()) || isNaN(end.getTime()) || end <= start) {
            showToast('Please specify a valid start and end time', 'warning');
            return;
        }
        try {
            const result = await venueBookingService.checkAvailability(eventForm.venueId, start, end, Number(eventForm.capacity) || undefined);
            setAvailability(result);
            setAvailabilityOpen(true);
        } catch (error) {
            console.error('Error checking availability:', error);
            showToast('Failed to check venue availability', 'error');
        }
    };

    const handleCheckEngagementVenueAvailability = async () => {
        if (!engagementForm.venueId || !engagementForm.date || !engagementForm.time) {
            showToast('Please select venue, date, and time first', 'warning');
            return;
        }
        try {
            const start = new Date(`${engagementForm.date}T${engagementForm.time}`);
            const end = new Date(start.getTime() + 60 * 60 * 1000); // 1 hour duration
            const conflicts = await conflictDetectionService.detectConflicts(engagementForm.venueId, start, end);
            if (conflicts.length > 0) {
                showToast('Venue is occupied at this time! Conflicting events found.', 'error');
            } else {
                showToast('Venue is available!', 'success');
            }
        } catch (error) {
            console.error('Error checking availability:', error);
            showToast('Failed to check venue availability', 'error');
        }
    };

    const addPollOption = () => {
        setEngagementForm(prev => ({
            ...prev,
            pollOptions: [...prev.pollOptions, '']
        }));
    };

    const removePollOption = (index: number) => {
        if (engagementForm.pollOptions.length <= 2) return;
        setEngagementForm(prev => ({
            ...prev,
            pollOptions: prev.pollOptions.filter((_, i) => i !== index)
        }));
    };

    const updatePollOption = (index: number, value: string) => {
        const newOptions = [...engagementForm.pollOptions];
        newOptions[index] = value;
        setEngagementForm(prev => ({
            ...prev,
            pollOptions: newOptions
        }));
    };

    const [eventAiExtras, setEventAiExtras] = useState<{ tags: string[]; pitch: string }>({ tags: [], pitch: '' });

    const handleGenerateEventAI = async () => {
        if (!aiEventPrompt.trim()) return;
        setAiLoading(true);
        try {
            const result = await aiService.generateEventSuggestions(aiEventPrompt);
            setEventForm(prev => ({
                ...prev,
                name: result.title || prev.name,
                description: result.description || prev.description,
                location: result.location || prev.location
            }));
            setEventAiExtras({ tags: result.tags || [], pitch: result.pitch || '' });
            showToast('AI suggestions populated successfully!', 'success');
        } catch (err: any) {
            console.error('AI generation failed:', err);
            showToast(`AI generation failed: ${err.message || err}`, 'error');
        } finally {
            setAiLoading(false);
        }
    };

    const handleGeneratePollOptionsAI = async () => {
        if (!engagementForm.title.trim()) {
            showToast('Please enter a poll title/question first', 'warning');
            return;
        }
        setAiPollLoading(true);
        try {
            const options = await aiService.generatePollOptions(engagementForm.title);
            setEngagementForm(prev => ({
                ...prev,
                pollOptions: options
            }));
            showToast('Poll options suggested successfully!', 'success');
        } catch (err: any) {
            console.error('AI suggestions failed:', err);
            showToast(`AI suggestion failed: ${err.message || err}`, 'error');
        } finally {
            setAiPollLoading(false);
        }
    };

    return (
        <Box sx={{ maxWidth: 1100, mx: 'auto', pb: 8 }}>
            {/* Header */}
            <GlassCard sx={{ p: 3, mb: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <Box sx={{ 
                        width: 44, height: 44, borderRadius: '12px', 
                        bgcolor: 'rgba(163, 19, 63,0.1)', 
                        display: 'flex', alignItems: 'center', justifyContent: 'center' 
                    }}>
                        <AddCircle sx={{ color: 'var(--accent-text)', fontSize: '1.8rem' }} />
                    </Box>
                    <Typography variant="h5" sx={{ fontWeight: 600, color: 'var(--accent-text)', letterSpacing: '-0.5px' }}>
                        Create New Content
                    </Typography>
                </Box>
                
                {user && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <Box sx={{ textAlign: 'right' }}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 600, color: 'var(--text-main)', lineHeight: 1.2 }}>
                                {`${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || user.displayName || user.email}
                            </Typography>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'flex-end', mt: 0.2 }}>
                                <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.7rem', textTransform: 'uppercase' }}>
                                    {isAdmin ? 'Administrator' : myClubs[0]?.name || 'Club Officer'}
                                </Typography>
                                <Chip 
                                    label={isAdmin ? 'Admin' : ROLE_LABELS[clubRoleOf(myClubs[0], user.userId) || ''] || 'Officer'} 
                                    size="small" 
                                    sx={{ 
                                        height: 18, fontSize: '0.6rem', fontWeight: 600,
                                        bgcolor: '#d4a373', color: 'white', borderRadius: '4px'
                                    }} 
                                />
                            </Box>
                        </Box>
                        <Avatar 
                            src={user.photoURL} 
                            sx={{ 
                                width: 44, height: 44, 
                                border: '2px solid rgba(163, 19, 63,0.2)',
                                bgcolor: '#860F34' // Match dark avatar background in screenshot
                            }}
                        >
                            <Person />
                        </Avatar>
                    </Box>
                )}
            </GlassCard>

            {/* Access Notice */}
            <Box sx={{ 
                p: 2.5, mb: 4, borderRadius: '12px', 
                backgroundColor: 'rgba(163, 19, 63,0.05)',
                borderLeft: '5px solid var(--primary)',
                display: 'flex', alignItems: 'center', gap: 2
            }}>
                <Security sx={{ color: 'var(--accent-text)', fontSize: '1.6rem' }} />
                <Typography variant="body2" sx={{ color: 'var(--text-main)', fontWeight: 500, lineHeight: 1.6 }}>
                    <strong style={{ color: 'var(--accent-text)' }}>{isAdmin ? 'Administrator' : ROLE_LABELS[clubRoleOf(myClubs[0], user?.userId) || ''] || 'Officer'} access:</strong> {isAdmin ? 'You can manage every club.' : 'You manage content for your registered club. What you can do depends on your role.'}
                </Typography>
            </Box>

            {user && myClubs[0] && needsPresidentApproval(myClubs[0], user.userId, isAdmin) && (
                <MyApprovalRequests club={myClubs[0]} userId={user.userId} />
            )}

            <GlassCard sx={{ p: 0, overflow: 'hidden', border: '1px solid var(--border-light)' }}>
                <Box sx={{ borderBottom: 1, borderColor: 'var(--border-light)', bgcolor: 'var(--bg-page)' }}>
                    <Tabs 
                        value={tabValue} 
                        onChange={handleTabChange} 
                        variant="fullWidth"
                        sx={{
                            '& .MuiTab-root': { 
                                py: 2.5, fontWeight: 600, fontSize: '0.8rem', 
                                color: 'var(--text-muted)', textTransform: 'uppercase',
                                letterSpacing: '0.5px'
                            },
                            '& .Mui-selected': { color: '#860F34 !important' },
                            '& .MuiTabs-indicator': { backgroundColor: '#860F34', height: 4 }
                        }}
                    >
                        <Tab icon={<Groups sx={{ fontSize: '1.2rem' }} />} iconPosition="start" label="Club Details" />
                        <Tab icon={<EventIcon sx={{ fontSize: '1.2rem' }} />} iconPosition="start" label="New Event" />
                        <Tab icon={<Announcement sx={{ fontSize: '1.2rem' }} />} iconPosition="start" label="Engagement" />
                    </Tabs>
                </Box>

                <Box sx={{ p: 4 }}>
                    {/* ── Club Details Tab ───────────────────────────────────── */}
                    <TabPanel value={tabValue} index={0}>
                        {user && (
                            <ClubDetailsTab
                                clubs={myClubs}
                                venues={uniqueVenues}
                                user={user}
                                isAdmin={isAdmin}
                                showToast={showToast}
                                onClubUpdated={(c) => setMyClubs(prev => prev.map(x => x.clubId === c.clubId ? c : x))}
                            />
                        )}
                    </TabPanel>

                    {/* ── New Event Tab ───────────────────────────────────────── */}
                    <TabPanel value={tabValue} index={1}>
                        <form onSubmit={handleEventSubmit}>
                            <Grid container spacing={3}>
                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>{isAdmin ? 'Organised by' : 'Club'}</Typography>
                                    {isAdmin ? (
                                        <StyledInput
                                            fullWidth select required
                                            value={eventForm.clubId}
                                            onChange={e => chooseOrganiser(e.target.value)}
                                            helperText={isCampus ? 'Not tied to any club. Every student can see it and register, without joining a club.' : 'Only members of this club can register.'}
                                        >
                                            <MenuItem value={CAMPUS_CLUB_ID}>{CAMPUS_CLUB_NAME} (campus event, no club)</MenuItem>
                                            {myClubs.map(c => <MenuItem key={c.clubId} value={c.clubId}>{c.name}</MenuItem>)}
                                        </StyledInput>
                                    ) : (
                                        <StyledInput fullWidth disabled value={myClubs.find(c => c.clubId === eventForm.clubId)?.name || 'No club linked to your account'} helperText="Your registered club" />
                                    )}
                                    {needsPresidentApproval(myClubs.find(c => c.clubId === eventForm.clubId), user?.userId, isAdmin) && (
                                        <Alert severity="info" sx={{ mt: 1.5 }}>{APPROVAL_MESSAGE}</Alert>
                                    )}
                                </Grid>

                                <Grid item xs={12}>
                                    <Box sx={{ p: 2.5, border: '1px dashed #A3133F', borderRadius: '12px', bgcolor: 'rgba(30, 60, 114, 0.03)' }}>
                                        <Typography variant="subtitle2" sx={{ fontWeight: 600, color: '#A3133F', mb: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
                                            ✨ Gemini AI Event Wizard
                                        </Typography>
                                        <Typography variant="caption" sx={{ display: 'block', color: 'var(--text-muted)', mb: 2 }}>
                                            Draft an event theme below to instantly generate title, markdown description, and location.
                                        </Typography>
                                        <Box sx={{ display: 'flex', gap: 1.5 }}>
                                            <StyledInput 
                                                fullWidth size="small"
                                                placeholder="e.g. Hands-on Intro to Machine Learning and PyTorch"
                                                value={aiEventPrompt}
                                                onChange={e => setAiEventPrompt(e.target.value)}
                                            />
                                            <Button 
                                                variant="contained"
                                                disabled={aiLoading || !aiEventPrompt.trim()}
                                                onClick={handleGenerateEventAI}
                                                sx={{ 
                                                    textTransform: 'none', borderRadius: '8px', px: 3, 
                                                    bgcolor: '#A3133F', color: 'white', fontWeight: 600,
                                                    boxShadow: 'none', '&:hover': { bgcolor: '#BC2A52' }
                                                }}
                                            >
                                                {aiLoading ? 'Drafting...' : 'Generate'}
                                            </Button>
                                        </Box>
                                    </Box>
                                </Grid>
                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Event Name</Typography>
                                    <StyledInput 
                                        fullWidth required 
                                        placeholder="Annual Hackathon"
                                        value={eventForm.name}
                                        onChange={e => setEventForm({ ...eventForm, name: e.target.value })}
                                    />
                                </Grid>
                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Description</Typography>
                                    <StyledInput 
                                        fullWidth required multiline rows={4}
                                        placeholder="Details about the event..."
                                        value={eventForm.description}
                                        onChange={e => setEventForm({ ...eventForm, description: e.target.value })}
                                    />
                                </Grid>
                                
                                {isCampus && (
                                    <>
                                        <Grid item xs={12} md={6}>
                                            <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Event Type</Typography>
                                            <StyledInput fullWidth select value={eventForm.type} onChange={e => setEventForm({ ...eventForm, type: e.target.value as EventType })}>
                                                {EVENT_TYPE_OPTIONS.map(o => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                                            </StyledInput>
                                        </Grid>
                                        <Grid item xs={12} md={6}>
                                            <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Registration Closes (optional)</Typography>
                                            <StyledInput
                                                fullWidth type="datetime-local"
                                                value={eventForm.registrationDeadline}
                                                onChange={e => setEventForm({ ...eventForm, registrationDeadline: e.target.value })}
                                                helperText="Left empty, registration closes when the event starts."
                                            />
                                        </Grid>
                                    </>
                                )}

                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Start Date</Typography>
                                    <StyledInput 
                                        fullWidth type="date" required
                                        value={eventForm.startTime.split('T')[0] || ''}
                                        onChange={e => {
                                            const time = eventForm.startTime.split('T')[1] || '17:00';
                                            setEventForm({ ...eventForm, startTime: `${e.target.value}T${time}` });
                                        }}
                                    />
                                </Grid>
                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Start Time</Typography>
                                    <StyledInput 
                                        fullWidth type="time" required
                                        value={eventForm.startTime.split('T')[1]?.substring(0, 5) || ''}
                                        onChange={e => {
                                            const date = eventForm.startTime.split('T')[0] || new Date().toISOString().split('T')[0];
                                            setEventForm({ ...eventForm, startTime: `${date}T${e.target.value}` });
                                        }}
                                    />
                                </Grid>

                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>End Date</Typography>
                                    <StyledInput 
                                        fullWidth type="date" required
                                        value={eventForm.endTime.split('T')[0] || ''}
                                        onChange={e => {
                                            const time = eventForm.endTime.split('T')[1] || '19:00';
                                            setEventForm({ ...eventForm, endTime: `${e.target.value}T${time}` });
                                        }}
                                    />
                                </Grid>
                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>End Time</Typography>
                                    <StyledInput 
                                        fullWidth type="time" required
                                        value={eventForm.endTime.split('T')[1]?.substring(0, 5) || ''}
                                        onChange={e => {
                                            const date = eventForm.endTime.split('T')[0] || eventForm.startTime.split('T')[0] || new Date().toISOString().split('T')[0];
                                            setEventForm({ ...eventForm, endTime: `${date}T${e.target.value}` });
                                        }}
                                    />
                                </Grid>

                                <Grid item xs={12} sx={{ mt: 2 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                                        <Security sx={{ color: 'var(--text-main)', fontSize: '1.4rem' }} />
                                        <Typography variant="h6" sx={{ fontWeight: 600 }}>Venue Booking</Typography>
                                    </Box>
                                </Grid>

                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Venue</Typography>
                                    <StyledInput 
                                        fullWidth select
                                        value={eventForm.venueId}
                                        onChange={e => setEventForm({ ...eventForm, venueId: e.target.value })}
                                    >
                                        <MenuItem value="">{isCampus ? 'No listed venue' : 'Select venue'}</MenuItem>
                                        {uniqueVenues.map(v => <MenuItem key={v.venueId} value={v.venueId}>{v.name}{v.capacity ? ` (${v.capacity} seats)` : ''}</MenuItem>)}
                                    </StyledInput>
                                </Grid>
                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>{isCampus ? 'Seats for Registration' : 'Seats to Block'}</Typography>
                                    <StyledInput 
                                        fullWidth type="number"
                                        value={eventForm.capacity}
                                        onChange={e => setEventForm({ ...eventForm, capacity: Number(e.target.value) })}
                                    />
                                </Grid>

                                {isCampus && !eventForm.venueId && (
                                    <Grid item xs={12}>
                                        <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Place (optional)</Typography>
                                        <StyledInput
                                            fullWidth placeholder="e.g. Main ground"
                                            value={eventForm.location}
                                            onChange={e => setEventForm({ ...eventForm, location: e.target.value })}
                                            helperText="Use this when the place isn't in the venue list."
                                        />
                                    </Grid>
                                )}

                                <Grid item xs={12}>
                                    <Button 
                                        variant="contained" startIcon={<Search />}
                                        onClick={handleCheckEventVenueAvailability}
                                        sx={{ 
                                            textTransform: 'none', borderRadius: '8px', px: 3, py: 1,
                                            bgcolor: 'var(--primary)', boxShadow: '0 4px 12px rgba(163, 19, 63,0.2)'
                                        }}
                                    >
                                        Check Availability
                                    </Button>
                                </Grid>

                                <Grid item xs={12}>
                                    <FormControlLabel 
                                        control={<Checkbox checked={eventForm.notifyMembers} onChange={e => setEventForm({ ...eventForm, notifyMembers: e.target.checked })} />}
                                        label={isCampus ? 'Announce this event to all students' : 'Notify all members about this event'}
                                        sx={{ '& .MuiTypography-root': { fontSize: '0.9rem', fontWeight: 500 } }}
                                    />
                                </Grid>
                                <Grid item xs={12} sx={{ mt: 2 }}>
                                    <GradientButton type="submit" sx={{ px: 4 }} disabled={loading || (!isAdmin && myClubs.length === 0)} startIcon={loading ? <CircularProgress size={18} color="inherit" /> : undefined}>
                                        {needsPresidentApproval(myClubs.find(c => c.clubId === eventForm.clubId), user?.userId, isAdmin) ? 'Send for approval' : 'Create Event'}
                                    </GradientButton>
                                </Grid>
                            </Grid>
                        </form>
                    </TabPanel>

                    {/* ── Engagement Tab ───────────────────────────────────────── */}
                    <TabPanel value={tabValue} index={2}>
                        <form onSubmit={handleEngagementSubmit}>
                            <Grid container spacing={3}>
                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Club</Typography>
                                    {isAdmin ? (
                                        <StyledInput
                                            fullWidth select required
                                            value={engagementForm.clubId}
                                            onChange={e => setEngagementForm({ ...engagementForm, clubId: e.target.value })}
                                        >
                                            <MenuItem value="">Select club</MenuItem>
                                            {myClubs.map(c => <MenuItem key={c.clubId} value={c.clubId}>{c.name}</MenuItem>)}
                                        </StyledInput>
                                    ) : (
                                        <StyledInput fullWidth disabled value={myClubs.find(c => c.clubId === engagementForm.clubId)?.name || 'No club linked to your account'} helperText="Your registered club" />
                                    )}
                                </Grid>
                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Engagement Type</Typography>
                                    <StyledInput 
                                        fullWidth select
                                        value={engagementForm.type}
                                        onChange={e => setEngagementForm({ ...engagementForm, type: e.target.value as EngagementType })}
                                    >
                                        <MenuItem value="">Select type</MenuItem>
                                        {ENGAGEMENT_TYPE_OPTIONS.map(opt => <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>)}
                                    </StyledInput>
                                </Grid>
                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Title</Typography>
                                    <StyledInput 
                                        fullWidth required
                                        placeholder="What should our next workshop be about?"
                                        value={engagementForm.title}
                                        onChange={e => setEngagementForm({ ...engagementForm, title: e.target.value })}
                                    />
                                </Grid>
                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Description</Typography>
                                    <StyledInput 
                                        fullWidth required multiline rows={4}
                                        placeholder="Provide details about this engagement activity..."
                                        value={engagementForm.description}
                                        onChange={e => setEngagementForm({ ...engagementForm, description: e.target.value })}
                                    />
                                </Grid>

                                {engagementForm.type === EngagementType.CHALLENGE && (
                                    <Grid item xs={12}>
                                        <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600, color: 'var(--text-main)' }}>Challenge goal (tracked automatically)</Typography>
                                        <Grid container spacing={2}>
                                            <Grid item xs={12} sm={4}>
                                                <StyledInput
                                                    fullWidth type="number" label="Events to attend"
                                                    value={engagementForm.challengeTarget}
                                                    onChange={e => setEngagementForm({ ...engagementForm, challengeTarget: Math.max(1, Number(e.target.value) || 1) })}
                                                />
                                            </Grid>
                                            <Grid item xs={12} sm={4}>
                                                <StyledInput
                                                    fullWidth select label="Event type"
                                                    value={engagementForm.challengeEventType}
                                                    onChange={e => setEngagementForm({ ...engagementForm, challengeEventType: e.target.value as EventType | '' })}
                                                >
                                                    <MenuItem value="">Any type</MenuItem>
                                                    {Object.values(EventType).map(t => <MenuItem key={t} value={t}>{t.charAt(0) + t.slice(1).toLowerCase()}</MenuItem>)}
                                                </StyledInput>
                                            </Grid>
                                            <Grid item xs={12} sm={4}>
                                                <StyledInput
                                                    fullWidth select label="Which events count"
                                                    value={engagementForm.challengeSameClub ? 'club' : 'any'}
                                                    onChange={e => setEngagementForm({ ...engagementForm, challengeSameClub: e.target.value === 'club' })}
                                                >
                                                    <MenuItem value="any">Any club's events</MenuItem>
                                                    <MenuItem value="club">Only this club's events</MenuItem>
                                                </StyledInput>
                                            </Grid>
                                        </Grid>
                                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 1 }}>
                                            Example: "Attend 5 workshops this semester". Members see their progress on the dashboard, and completions are recorded every night (+30 leaderboard points).
                                        </Typography>
                                    </Grid>
                                )}

                                {engagementForm.type === EngagementType.POLL && (
                                    <Grid item xs={12}>
                                        <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600, color: 'var(--text-main)' }}>Poll Options</Typography>
                                        <Stack spacing={2}>
                                            {engagementForm.pollOptions.map((opt, idx) => (
                                                <Box key={idx} sx={{ display: 'flex', gap: 1 }}>
                                                    <StyledInput 
                                                        fullWidth size="small"
                                                        placeholder={`Option ${idx + 1}`}
                                                        value={opt}
                                                        onChange={e => updatePollOption(idx, e.target.value)}
                                                    />
                                                    <IconButton 
                                                        color="error" 
                                                        onClick={() => removePollOption(idx)}
                                                        disabled={engagementForm.pollOptions.length <= 2}
                                                    >
                                                        <Delete />
                                                    </IconButton>
                                                </Box>
                                            ))}
                                            <Box sx={{ display: 'flex', gap: 2 }}>
                                                <Button 
                                                    startIcon={<AddCircle />} 
                                                    variant="outlined" 
                                                    onClick={addPollOption}
                                                    sx={{ 
                                                        textTransform: 'none',
                                                        borderRadius: '8px',
                                                        borderColor: 'var(--border-light)',
                                                        color: 'var(--text-secondary)'
                                                    }}
                                                >
                                                    Add Option
                                                </Button>
                                                <Button 
                                                    variant="contained"
                                                    disabled={aiPollLoading || !engagementForm.title.trim()}
                                                    onClick={handleGeneratePollOptionsAI}
                                                    sx={{ 
                                                        textTransform: 'none',
                                                        borderRadius: '8px',
                                                        bgcolor: '#A3133F',
                                                        color: 'white',
                                                        fontWeight: 600,
                                                        boxShadow: 'none',
                                                        '&:hover': { bgcolor: '#BC2A52' }
                                                    }}
                                                >
                                                    {aiPollLoading ? 'Generating...' : '✨ Suggest Options with AI'}
                                                </Button>
                                            </Box>
                                        </Stack>
                                    </Grid>
                                )}

                                <Grid item xs={12} sx={{ mt: 2 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                                        <Security sx={{ color: 'var(--text-main)', fontSize: '1.4rem' }} />
                                        <Typography variant="h6" sx={{ fontWeight: 600 }}>Venue Booking (Optional)</Typography>
                                    </Box>
                                </Grid>

                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Venue</Typography>
                                    <StyledInput 
                                        fullWidth select
                                        value={engagementForm.venueId}
                                        onChange={e => setEngagementForm({ ...engagementForm, venueId: e.target.value })}
                                    >
                                        <MenuItem value="">Select venue (if in-person)</MenuItem>
                                        {uniqueVenues.map(v => <MenuItem key={v.venueId} value={v.venueId}>{v.name}{v.capacity ? ` (${v.capacity} seats)` : ''}</MenuItem>)}
                                    </StyledInput>
                                </Grid>
                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Date</Typography>
                                    <StyledInput 
                                        fullWidth type="date"
                                        autoComplete="off"
                                        inputProps={{ autoComplete: 'off' }}
                                        value={engagementForm.date}
                                        onChange={e => setEngagementForm({ ...engagementForm, date: e.target.value })}
                                    />
                                </Grid>
                                <Grid item xs={12} md={6}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Time</Typography>
                                    <StyledInput 
                                        fullWidth type="time"
                                        autoComplete="off"
                                        inputProps={{ autoComplete: 'off' }}
                                        value={engagementForm.time}
                                        onChange={e => setEngagementForm({ ...engagementForm, time: e.target.value })}
                                    />
                                </Grid>

                                <Grid item xs={12}>
                                    <Button 
                                        variant="contained" startIcon={<Search />}
                                        onClick={handleCheckEngagementVenueAvailability}
                                        sx={{ 
                                            textTransform: 'none', borderRadius: '8px', px: 3, py: 1,
                                            bgcolor: 'var(--primary)', boxShadow: '0 4px 12px rgba(163, 19, 63,0.2)'
                                        }}
                                    >
                                        Check Availability
                                    </Button>
                                </Grid>

                                <Grid item xs={12}>
                                    <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600, color: 'var(--text-main)' }}>Deadline (if applicable)</Typography>
                                    <StyledInput 
                                        fullWidth type="datetime-local"
                                        autoComplete="off"
                                        inputProps={{ autoComplete: 'off' }}
                                        value={engagementForm.deadline}
                                        onChange={e => setEngagementForm({ ...engagementForm, deadline: e.target.value })}
                                    />
                                </Grid>

                                <Grid item xs={12}>
                                    <FormControlLabel 
                                        control={<Checkbox checked={engagementForm.notifyMembers} onChange={e => setEngagementForm({ ...engagementForm, notifyMembers: e.target.checked })} />}
                                        label="Pin to club board and notify members"
                                        sx={{ '& .MuiTypography-root': { fontSize: '0.9rem', fontWeight: 500 } }}
                                    />
                                </Grid>
                                <Grid item xs={12} sx={{ mt: 2 }}>
                                    <GradientButton type="submit" sx={{ px: 4 }}>
                                        {needsPresidentApproval(myClubs.find(c => c.clubId === engagementForm.clubId), user?.userId, isAdmin) ? 'Send for approval' : 'Launch Engagement'}
                                    </GradientButton>
                                </Grid>
                            </Grid>
                        </form>
                    </TabPanel>
                </Box>
            </GlassCard>
            <VenueAvailabilityDialog
                open={availabilityOpen}
                result={availability}
                onClose={() => setAvailabilityOpen(false)}
                onPickVenue={(v) => {
                    setEventForm(prev => ({ ...prev, venueId: v.venueId, location: prev.location || v.name }));
                    setAvailabilityOpen(false);
                    showToast(`Switched to ${v.name}.`, 'success');
                }}
                onPickSlot={(slot) => {
                    setEventForm(prev => ({ ...prev, startTime: toLocalInput(slot.startTime), endTime: toLocalInput(slot.endTime) }));
                    setAvailabilityOpen(false);
                    showToast('Time updated.', 'success');
                }}
            />
        </Box>
    );
};
