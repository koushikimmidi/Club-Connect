import { catalogService } from '../../services/catalogService';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
    Typography, Box, Grid, Divider, List, ListItem, ListItemAvatar, ListItemText, Avatar, Alert, Accordion, AccordionSummary, AccordionDetails, Modal, IconButton, Button,
} from '@mui/material';
import {
    VerifiedUser,
    CalendarMonth,
    TrackChanges,
    CheckCircle,
    Star,
    Instagram,
    LinkedIn,
    Language,
    Email,
    HelpOutline,
    ExpandMore,
    Close,
    PhotoLibrary,
    Group,
    ChevronLeft,
    ChevronRight,
    Description,
} from '@mui/icons-material';
import { GlassCard, Badge, GradientButton } from '../shared/DesignSystem';
import { clubRepository } from '../../repositories/clubRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { useAuth } from '../../context/AuthContext';
import { usePendingVenues } from '../../hooks/usePendingVenues';
import { Club, Event, User, PastEventGalleryItem, EventStatus } from '../../types';
import { membershipService } from '../../services/membershipService';
import { userRepository } from '../../repositories/userRepository';
import { clubLogo, isEventStarted, venueLabel } from '../../utils/eventUtils';
import { ROLE_LABELS } from '../../utils/clubPermissions';
import { ClubDocumentsTab } from './ClubDocumentsTab';

import { PageLoader } from '../shared/PageLoader';
const CATEGORY_COLORS: Record<string, string> = {
    tech: '#5b3fff', technology: '#5b3fff', sports: '#059669', cultural: '#7c3aed',
    academic: '#f5a524', social: '#ec4899', arts: '#f59e0b', default: '#5b3fff',
};

const getCategoryColor = (cat: string) => {
    const key = (cat || '').toLowerCase();
    return CATEGORY_COLORS[key] || CATEGORY_COLORS.default;
};

export const ClubDetails: React.FC = () => {
    usePendingVenues();
    const { clubId } = useParams<{ clubId: string }>();
    const { user, isAdmin } = useAuth();
    const navigate = useNavigate();

    const [club, setClub] = useState<Club | null>(null);
    const [events, setEvents] = useState<Event[]>([]);
    const [officers, setOfficers] = useState<User[]>([]);
    const [membershipStatus, setMembershipStatus] = useState<'NONE' | 'MEMBER' | 'OFFICER'>('NONE');
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);

    // Photo gallery lightbox modal state
    const [lightboxItem, setLightboxItem] = useState<PastEventGalleryItem | null>(null);
    const [lightboxIdx, setLightboxIdx] = useState(0);
    const lightboxPhotos = lightboxItem ? [lightboxItem.imageUrl, ...(lightboxItem.photos || [])].filter(Boolean) : [];
    const openLightbox = (item?: PastEventGalleryItem) => { if (item) { setLightboxItem(item); setLightboxIdx(0); } };
    const [activeSlide, setActiveSlide] = useState(0);
    const [activeTab, setActiveTab] = useState<'overview' | 'events' | 'documents' | 'benefits' | 'faqs'>('overview');

    const handleNextSlide = (length: number) => {
        setActiveSlide(prev => (prev + 1) % length);
    };

    const handlePrevSlide = (length: number) => {
        setActiveSlide(prev => (prev - 1 + length) % length);
    };

    useEffect(() => {
        const fetchDetails = async () => {
            if (!clubId) return;
            try {
                setLoading(true);
                const clubData = await clubRepository.getClubById(clubId);
                if (!clubData) {
                    setLoading(false);
                    return;
                }
                setClub(clubData);

                const clubEvents = await eventRepository.getEventsByClub(clubId);
                setEvents(clubEvents);

                // Executive officers: the manager/President plus everyone who accepted an officer role.
                const roles = clubData.memberRoles || {};
                const officerRoleIds = Object.entries(roles).filter(([, r]) => r && r !== 'MEMBER').map(([id]) => id);
                const ids = Array.from(new Set([...(clubData.managerId ? [clubData.managerId] : []), ...(clubData.officerIds || []), ...officerRoleIds]));
                const officerData = (await userRepository.getUsersByIds(ids)).filter(Boolean);
                const rank = (u: User) => {
                    const r = u.userId === clubData.managerId ? 'PRESIDENT' : roles[u.userId];
                    return ['PRESIDENT', 'VICE_PRESIDENT', 'SECRETARY', 'TREASURER'].indexOf(String(r)) + 1 || 9;
                };
                setOfficers(officerData.sort((a, b) => rank(a) - rank(b)));

                if (user) {
                    if (clubData.officerIds?.includes(user.userId)) {
                        setMembershipStatus('OFFICER');
                    } else if (clubData.memberIds?.includes(user.userId)) {
                        setMembershipStatus('MEMBER');
                    }
                }
            } catch (error) {
                console.error('Error fetching club details:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchDetails();
    }, [clubId, user]);

    const handleJoinRequest = async () => {
        if (!user) {
            navigate('/login');
            return;
        }
        if (!club) return;

        setActionLoading(true);
        try {
            await membershipService.joinClub(user.userId, club.clubId);
            catalogService.invalidate();
            setMembershipStatus('MEMBER');
            setClub(prevClub => {
                if (!prevClub) return null;
                return {
                    ...prevClub,
                    memberIds: [...(prevClub.memberIds || []), user.userId],
                    membersCount: (prevClub.membersCount || 0) + 1
                };
            });
        } catch (error: any) {
            console.error('Error joining club:', error);
            alert(error.message || 'Failed to join club. Please try again.');
        } finally {
            setActionLoading(false);
        }
    };

    if (loading) return <PageLoader />;
    if (!club) return <Alert severity="error">Club not found.</Alert>;

    const color = getCategoryColor(club.category);
    const showcase = club.showcase || {};
    const bannerUrl = showcase.bannerUrl || 'https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&q=80&w=1400';
    const tagline = showcase.tagline || 'Official University Campus Organization';
    const aboutText = showcase.aboutRichText || club.description;
    const pastGallery = showcase.pastEventsGallery || [];
    const upcomingEvents = events.filter(e => !isEventStarted(e) && (e.status === EventStatus.ACTIVE || !e.status));
    const highlights = showcase.highlights || [
        { id: '1', value: `${club.memberIds?.length || 0}+`, label: 'Active Members' },
        { id: '2', value: `${upcomingEvents.length}`, label: 'Club Events' }
    ];
    const whyJoinUs = showcase.whyJoinUs || [
        'Connect with passionate peers & student leaders across campus',
        'Gain hands-on experience through projects and workshops',
        'Build your resume and earn official participation certificates'
    ];
    const socialLinks = showcase.socialLinks || {};
    const faqs = showcase.faqs || [];

    return (
        <Box sx={{ pb: 6 }}>
            {/* HERO COVER BANNER */}
            <Box
                sx={{
                    height: { xs: 180, md: 260 },
                    borderRadius: '24px',
                    position: 'relative',
                    overflow: 'hidden',
                    mb: 4,
                    boxShadow: 'var(--shadow-md)',
                }}
            >
                {/* Background Image */}
                <Box
                    sx={{
                        position: 'absolute',
                        inset: 0,
                        background: `url(${bannerUrl}) center/cover no-repeat`,
                    }}
                />
                {/* Overlay */}
                <Box
                    sx={{
                        position: 'absolute',
                        inset: 0,
                        background: 'linear-gradient(to bottom, rgba(0,0,0,0.1) 0%, rgba(0,0,0,0.4) 100%)',
                    }}
                />
            </Box>

            {/* OVERLAPPING FLOATING PROFILE CARD */}
            <GlassCard
                sx={{
                    p: { xs: 3, md: 4 },
                    mt: -10,
                    mb: 4,
                    position: 'relative',
                    zIndex: 10,
                    borderRadius: '24px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-light)',
                    boxShadow: 'var(--shadow-lg)',
                    '&:hover': { transform: 'none', boxShadow: 'var(--shadow-lg)' } // disable hover float
                }}
            >
                <Grid container spacing={3} alignItems="center">
                    {/* Avatar */}
                    <Grid item xs={12} sm="auto">
                        <Avatar
                            src={clubLogo(club)}
                            alt={`${club.name} logo`}
                            sx={{
                                width: 100,
                                height: 100,
                                bgcolor: color,
                                fontSize: '2.6rem',
                                fontWeight: 900,
                                border: '4px solid #ffffff',
                                boxShadow: `0 8px 24px ${color}35`,
                                mx: { xs: 'auto', sm: 'left' }
                            }}
                        >
                            {(club.name || '?')[0]}
                        </Avatar>
                    </Grid>

                    {/* Club Text Info */}
                    <Grid item xs={12} sm sx={{ textAlign: { xs: 'center', sm: 'left' } }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1, justifyContent: { xs: 'center', sm: 'flex-start' }, flexWrap: 'wrap' }}>
                            <Typography variant="h4" sx={{ fontWeight: 900, color: 'var(--text-main)', letterSpacing: '-0.02em', fontSize: { xs: '1.6rem', md: '2.1rem' } }}>
                                {club.name}
                            </Typography>
                            <Box
                                sx={{
                                    px: 2,
                                    py: 0.5,
                                    borderRadius: '20px',
                                    fontSize: '0.72rem',
                                    fontWeight: 800,
                                    textTransform: 'uppercase',
                                    backgroundColor: `${color}15`,
                                    color: color,
                                    border: `1px solid ${color}30`
                                }}
                            >
                                {club.category || 'General'}
                            </Box>
                        </Box>
                        <Typography variant="subtitle1" sx={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: '0.95rem', fontStyle: 'italic' }}>
                            "{tagline}"
                        </Typography>
                    </Grid>

                    {/* Join Button */}
                    <Grid item xs={12} md="auto" sx={{ textAlign: { xs: 'center', md: 'right' } }}>
                        {membershipStatus === 'NONE' && (
                            <GradientButton
                                onClick={handleJoinRequest}
                                disabled={actionLoading}
                                sx={{
                                    px: 4,
                                    py: 1.4,
                                    fontSize: '0.92rem',
                                    borderRadius: '12px',
                                    background: `linear-gradient(135deg, ${color} 0%, ${color}dd 100%)`,
                                    boxShadow: `0 8px 20px ${color}30`,
                                    transition: 'all 0.25s ease',
                                    fontWeight: 700,
                                    '&:hover': {
                                        background: `linear-gradient(135deg, ${color}dd 0%, ${color} 100%)`,
                                        transform: 'translateY(-2px)',
                                        boxShadow: `0 10px 24px ${color}45`,
                                    }
                                }}
                            >
                                {actionLoading ? 'Joining...' : 'Join Club Now'}
                            </GradientButton>
                        )}
                        {membershipStatus === 'MEMBER' && (
                            <Box sx={{
                                py: 1.2,
                                px: 3,
                                bgcolor: 'rgba(16, 185, 129, 0.08)',
                                color: '#10b981',
                                borderRadius: '12px',
                                fontWeight: 800,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 1,
                                border: '1px solid rgba(16, 185, 129, 0.25)',
                            }}>
                                <CheckCircle sx={{ fontSize: '1.2rem' }} /> Active Member
                            </Box>
                        )}
                        {membershipStatus === 'OFFICER' && (
                            <Box sx={{
                                py: 1.2,
                                px: 3,
                                bgcolor: 'rgba(239, 68, 68, 0.08)',
                                color: '#ef4444',
                                borderRadius: '12px',
                                fontWeight: 800,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 1,
                                border: '1px solid rgba(239, 68, 68, 0.25)',
                            }}>
                                <VerifiedUser sx={{ fontSize: '1.2rem' }} /> Club Officer
                            </Box>
                        )}
                    </Grid>
                </Grid>

                <Divider sx={{ my: 3, borderColor: 'var(--border-light)' }} />

                {/* HORIZONTAL METRICS BAR */}
                <Grid container spacing={2} justifyContent="center" sx={{ textAlign: 'center' }}>
                    {highlights.map((h, idx) => (
                        <React.Fragment key={h.id || idx}>
                            {idx > 0 && (
                                <Grid item xs="auto" sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', justifyContent: 'center' }}>
                                    <Divider orientation="vertical" variant="middle" flexItem sx={{ height: 32, borderColor: 'var(--border-light)' }} />
                                </Grid>
                            )}
                            <Grid item xs={12} sm={3}>
                                <Box sx={{ p: 1 }}>
                                    <Typography variant="h4" sx={{ fontWeight: 900, color: color, fontSize: '1.8rem', letterSpacing: '-0.01em', mb: 0.3 }}>
                                        {h.value}
                                    </Typography>
                                    <Typography variant="body2" sx={{ fontWeight: 700, color: 'var(--text-muted)', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                        {h.label}
                                    </Typography>
                                </Box>
                            </Grid>
                        </React.Fragment>
                    ))}
                </Grid>
            </GlassCard>

            {/* TAB SELECTION BAR */}
            <Box
                sx={{
                    display: 'flex',
                    gap: 1,
                    mb: 4,
                    overflowX: 'auto',
                    pb: 0.2,
                    borderBottom: '1px solid var(--border-light)',
                    '::-webkit-scrollbar': { height: 4 },
                }}
            >
                {[
                    { id: 'overview', label: 'Overview', icon: TrackChanges },
                    { id: 'events', label: 'Upcoming Events', icon: CalendarMonth },
                    { id: 'documents', label: 'Documents', icon: Description },
                    { id: 'benefits', label: 'Why Join Us', icon: Star },
                    { id: 'faqs', label: 'FAQs', icon: HelpOutline },
                ].map(t => {
                    const Icon = t.icon;
                    const active = activeTab === t.id;
                    return (
                        <Button
                            key={t.id}
                            onClick={() => setActiveTab(t.id as any)}
                            startIcon={<Icon sx={{ fontSize: '1.1rem !important' }} />}
                            sx={{
                                py: 1.4,
                                px: 3,
                                borderRadius: '12px 12px 0 0',
                                textTransform: 'none',
                                fontWeight: 800,
                                fontSize: '0.9rem',
                                color: active ? color : 'var(--text-secondary)',
                                bgcolor: active ? `${color}0c` : 'transparent',
                                borderBottom: '3px solid',
                                borderBottomColor: active ? color : 'transparent',
                                whiteSpace: 'nowrap',
                                transition: 'all 0.25s ease',
                                '&:hover': {
                                    bgcolor: `${color}06`,
                                    color: color,
                                }
                            }}
                        >
                            {t.label}
                        </Button>
                    );
                })}
            </Box>

            {/* MAIN TWO-COLUMN SPLIT GRID */}
            <Grid container spacing={4}>
                {/* LEFT COLUMN: ACTIVE TAB CONTENT */}
                <Grid item xs={12} md={8}>
                    {activeTab === 'overview' && (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {/* ABOUT STATEMENT */}
                            <GlassCard sx={{ p: 4, background: 'var(--bg-card)', borderRadius: '20px', border: `1px solid var(--border-light)`, position: 'relative', overflow: 'hidden' }}>
                                <Typography variant="h5" sx={{ fontWeight: 850, mb: 2.5, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                                    <TrackChanges sx={{ color: color }} /> About & Mission
                                </Typography>
                                <Typography variant="body1" sx={{ color: 'var(--text-secondary)', lineHeight: 1.8, whiteSpace: 'pre-wrap', fontSize: '0.96rem', fontWeight: 500 }}>
                                    {aboutText}
                                </Typography>
                            </GlassCard>

                            {/* PAST EVENTS GALLERY */}
                            <GlassCard sx={{ p: 4, background: 'var(--bg-card)', borderRadius: '20px', border: `1px solid var(--border-light)` }}>
                                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
                                    <Typography variant="h5" sx={{ fontWeight: 850, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                                        <PhotoLibrary sx={{ color: color }} /> Past Events & Gallery
                                    </Typography>
                                    <Box sx={{ bgcolor: `${color}12`, color: color, px: 2, py: 0.6, borderRadius: '20px', fontSize: '0.78rem', fontWeight: 700 }}>
                                        {pastGallery.length} Highlights
                                    </Box>
                                </Box>

                                {pastGallery.length > 0 ? (
                                    <Box>
                                        <Box
                                            sx={{
                                                position: 'relative',
                                                width: '100%',
                                                height: { xs: 260, md: 380 },
                                                borderRadius: '16px',
                                                overflow: 'hidden',
                                                border: '1px solid var(--border-light)',
                                                bgcolor: 'var(--ink)',
                                                cursor: 'pointer',
                                                '&:hover .gallery-image': {
                                                    transform: 'scale(1.03)',
                                                }
                                            }}
                                            onClick={() => openLightbox(pastGallery[activeSlide])}
                                        >
                                            <Box
                                                component="img"
                                                className="gallery-image"
                                                src={pastGallery[activeSlide]?.imageUrl}
                                                alt={pastGallery[activeSlide]?.title}
                                                sx={{ width: '100%', height: '100%', objectFit: 'cover', transition: 'transform 0.8s cubic-bezier(0.4, 0, 0.2, 1)' }}
                                            />
                                            <Box
                                                sx={{
                                                    position: 'absolute',
                                                    bottom: 0, left: 0, right: 0,
                                                    background: 'linear-gradient(to top, rgba(10,10,10,0.92) 0%, rgba(10,10,10,0.65) 55%, transparent 100%)',
                                                    color: '#fff',
                                                    p: 3,
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    justifyContent: 'flex-end',
                                                    minHeight: '120px',
                                                    pointerEvents: 'none',
                                                    zIndex: 2,
                                                }}
                                            >
                                                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', mb: 0.5, flexWrap: 'wrap', gap: 1 }}>
                                                    <Typography variant="h6" sx={{ color: '#fff !important', fontWeight: 800, fontSize: { xs: '1.05rem', md: '1.3rem' }, lineHeight: 1.25, textShadow: '0 2px 8px rgba(0,0,0,0.85)' }}>
                                                        {pastGallery[activeSlide]?.title}
                                                    </Typography>
                                                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                                                    {(pastGallery[activeSlide]?.photos?.length || 0) > 0 && (
                                                        <Box sx={{ bgcolor: 'rgba(255,255,255,0.2)', px: 1.2, py: 0.4, borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                                            <PhotoLibrary sx={{ fontSize: '0.9rem' }} /> {(pastGallery[activeSlide]?.photos?.length || 0) + 1} photos
                                                        </Box>
                                                    )}
                                                    {pastGallery[activeSlide]?.date && (
                                                        <Box sx={{ bgcolor: 'rgba(255,255,255,0.2)', px: 1.2, py: 0.4, borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, backdropFilter: 'blur(4px)' }}>
                                                            {pastGallery[activeSlide]?.date}
                                                        </Box>
                                                    )}
                                                    </Box>
                                                </Box>
                                                {pastGallery[activeSlide]?.description && (
                                                    <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.9) !important', fontSize: '0.85rem', lineHeight: 1.4, mt: 0.5, textShadow: '0 1px 4px rgba(0,0,0,0.8)' }}>
                                                        {pastGallery[activeSlide]?.description}
                                                    </Typography>
                                                )}
                                            </Box>

                                            {pastGallery.length > 1 && (
                                                <>
                                                    <IconButton
                                                        onClick={(e) => { e.stopPropagation(); handlePrevSlide(pastGallery.length); }}
                                                        sx={{
                                                            position: 'absolute', top: '50%', left: 12, transform: 'translateY(-50%)',
                                                            bgcolor: 'rgba(20,20,20,0.45)', color: '#fff', backdropFilter: 'blur(4px)',
                                                            zIndex: 3, '&:hover': { bgcolor: 'rgba(20,20,20,0.7)' }
                                                        }}
                                                    >
                                                        <ChevronLeft />
                                                    </IconButton>
                                                    <IconButton
                                                        onClick={(e) => { e.stopPropagation(); handleNextSlide(pastGallery.length); }}
                                                        sx={{
                                                            position: 'absolute', top: '50%', right: 12, transform: 'translateY(-50%)',
                                                            bgcolor: 'rgba(20,20,20,0.45)', color: '#fff', backdropFilter: 'blur(4px)',
                                                            zIndex: 3, '&:hover': { bgcolor: 'rgba(20,20,20,0.7)' }
                                                        }}
                                                    >
                                                        <ChevronRight />
                                                    </IconButton>
                                                </>
                                            )}
                                        </Box>
                                        {pastGallery.length > 1 && (
                                            <Box sx={{ display: 'flex', justifyContent: 'center', gap: 1, mt: 2 }}>
                                                {pastGallery.map((_, idx) => (
                                                    <Box
                                                        key={idx}
                                                        onClick={() => setActiveSlide(idx)}
                                                        sx={{
                                                            width: idx === activeSlide ? 20 : 6,
                                                            height: 6,
                                                            borderRadius: '3px',
                                                            bgcolor: idx === activeSlide ? color : 'var(--border-light)',
                                                            cursor: 'pointer',
                                                            transition: 'all 0.25s ease',
                                                        }}
                                                    />
                                                ))}
                                            </Box>
                                        )}
                                    </Box>
                                ) : (
                                    <Box sx={{ p: 4, textAlign: 'center', bgcolor: 'var(--bg-page)', borderRadius: '12px', border: '1px dashed var(--border-light)' }}>
                                        <Typography color="var(--text-muted)" variant="body2">No past event photos uploaded yet.</Typography>
                                    </Box>
                                )}
                            </GlassCard>
                        </Box>
                    )}

                    {activeTab === 'events' && (
                        <GlassCard sx={{ p: 4, background: 'var(--bg-card)', borderRadius: '20px', border: `1px solid var(--border-light)` }}>
                            <Typography variant="h5" sx={{ fontWeight: 850, mb: 3.5, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                                <CalendarMonth sx={{ color: color }} /> Scheduled Club Events
                            </Typography>

                            <Grid container spacing={2}>
                                {upcomingEvents.length > 0 ? (
                                    upcomingEvents.map(event => (
                                        <Grid item xs={12} key={event.eventId}>
                                            <Box
                                                onClick={() => navigate(`/events/${event.eventId}`)}
                                                sx={{
                                                    p: 2.5,
                                                    borderRadius: '16px',
                                                    border: '1px solid var(--border-light)',
                                                    bgcolor: 'var(--bg-card)',
                                                    display: 'flex',
                                                    justifyContent: 'space-between',
                                                    alignItems: 'center',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                                    '&:hover': {
                                                        borderColor: color,
                                                        bgcolor: `${color}05`,
                                                        transform: 'translateX(6px)',
                                                        boxShadow: `0 4px 15px ${color}10`,
                                                        '& .date-badge-box': {
                                                            transform: 'scale(1.05)',
                                                            boxShadow: `0 6px 15px ${color}35`,
                                                        }
                                                    }
                                                }}
                                            >
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5 }}>
                                                    <Box
                                                        className="date-badge-box"
                                                        sx={{ px: 2.2, py: 1.2, borderRadius: '12px', bgcolor: `${color}15`, textAlign: 'center', minWidth: 74, transition: 'all 0.3s ease' }}
                                                    >
                                                        <Typography variant="h5" sx={{ fontWeight: 900, color: color, lineHeight: 1.1, fontSize: '1.4rem' }}>
                                                            {event.startTime.toDate().getDate()}
                                                        </Typography>
                                                        <Typography variant="caption" sx={{ color: color, fontWeight: 800, textTransform: 'uppercase', fontSize: '0.72rem' }}>
                                                            {event.startTime.toDate().toLocaleString('default', { month: 'short' })}
                                                        </Typography>
                                                    </Box>
                                                    <Box>
                                                        <Typography variant="subtitle1" sx={{ fontWeight: 800, color: 'var(--text-main)', mb: 0.3, fontSize: '1.02rem' }}>{event.name}</Typography>
                                                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 0.8 }}>
                                                            <span>📍 {venueLabel(event)}</span>
                                                            <span>•</span>
                                                            <span>🕒 {event.startTime.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                        </Typography>
                                                    </Box>
                                                </Box>
                                                <Badge color="secondary">{event.type}</Badge>
                                            </Box>
                                        </Grid>
                                    ))
                                ) : (
                                    <Grid item xs={12}>
                                        <Box sx={{ p: 4, textAlign: 'center', bgcolor: 'var(--bg-page)', borderRadius: '12px', border: '1px dashed var(--border-light)' }}>
                                            <Typography color="var(--text-muted)" variant="body2">No upcoming events scheduled currently.</Typography>
                                        </Box>
                                    </Grid>
                                )}
                            </Grid>
                        </GlassCard>
                    )}

                    {activeTab === 'benefits' && (
                        <GlassCard sx={{ p: 4, background: 'var(--bg-card)', borderRadius: '20px', border: `1px solid var(--border-light)` }}>
                            <Typography variant="h5" sx={{ fontWeight: 850, mb: 3.5, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                                <Star sx={{ color: '#f59e0b' }} /> Why Join {club.name}?
                            </Typography>

                            <Grid container spacing={2.5}>
                                {whyJoinUs.map((benefit, idx) => (
                                    <Grid item xs={12} sm={6} key={idx}>
                                        <Box
                                            sx={{
                                                p: 3, borderRadius: '16px', bgcolor: `${color}05`, border: `1px solid ${color}1a`,
                                                display: 'flex', alignItems: 'flex-start', gap: 2, height: '100%',
                                                transition: 'all 0.25s ease',
                                                '&:hover': { transform: 'translateY(-2px)', borderColor: `${color}35`, bgcolor: `${color}0c` }
                                            }}
                                        >
                                            <CheckCircle sx={{ color: color, fontSize: '1.25rem', mt: 0.2, flexShrink: 0 }} />
                                            <Typography variant="body2" sx={{ fontWeight: 600, color: 'var(--text-main)', lineHeight: 1.6, fontSize: '0.88rem' }}>
                                                {benefit}
                                            </Typography>
                                        </Box>
                                    </Grid>
                                ))}
                            </Grid>
                        </GlassCard>
                    )}

                    {activeTab === 'faqs' && (
                        <GlassCard sx={{ p: 4, background: 'var(--bg-card)', borderRadius: '20px', border: `1px solid var(--border-light)` }}>
                            <Typography variant="h5" sx={{ fontWeight: 850, mb: 3.5, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                                <HelpOutline sx={{ color: color }} /> Frequently Asked Questions
                            </Typography>

                            {faqs.length > 0 ? (
                                faqs.map((faq) => (
                                    <Accordion
                                        key={faq.id}
                                        sx={{
                                            mb: 2, borderRadius: '12px !important', border: '1px solid var(--border-light)',
                                            '&:before': { display: 'none' }, boxShadow: 'none', overflow: 'hidden',
                                            transition: 'all 0.2s ease',
                                            '&:hover': { borderColor: color, boxShadow: `0 4px 12px ${color}08` }
                                        }}
                                    >
                                        <AccordionSummary
                                            expandIcon={<ExpandMore sx={{ color: color }} />}
                                            sx={{ px: 2.5, '&.Mui-expanded': { bgcolor: `${color}05`, borderBottom: '1px solid var(--border-light)' } }}
                                        >
                                            <Typography variant="subtitle2" sx={{ fontWeight: 750, color: 'var(--text-main)', fontSize: '0.9rem' }}>
                                                {faq.question}
                                            </Typography>
                                        </AccordionSummary>
                                        <AccordionDetails sx={{ p: 3, bgcolor: 'var(--bg-card)' }}>
                                            <Typography variant="body2" sx={{ color: 'var(--text-secondary)', lineHeight: 1.6, fontSize: '0.88rem' }}>
                                                {faq.answer}
                                            </Typography>
                                        </AccordionDetails>
                                    </Accordion>
                                ))
                            ) : (
                                <Box sx={{ p: 4, textAlign: 'center', bgcolor: 'var(--bg-page)', borderRadius: '12px', border: '1px dashed var(--border-light)' }}>
                                    <Typography color="var(--text-muted)" variant="body2">No FAQs available for this club.</Typography>
                                </Box>
                            )}
                        </GlassCard>
                    )}

                    {(() => {
                        const canManageClub = membershipStatus === 'OFFICER' || isAdmin;
                        const isMemberOrStaff = membershipStatus !== 'NONE' || isAdmin;
                        if (!user) return null;
                        if (activeTab === 'documents') return (
                            <ClubDocumentsTab club={club} userId={user.userId} canManage={canManageClub} canView={isMemberOrStaff} color={color} />
                        );
                        return null;
                    })()}
                </Grid>

                {/* RIGHT COLUMN: EXECUTIVE OFFICERS & SOCIAL LINKS */}
                <Grid item xs={12} md={4}>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3.5 }}>

                        {/* SOCIAL ROW CARD */}
                        {(socialLinks.instagram || socialLinks.linkedin || socialLinks.website || socialLinks.email) && (
                            <GlassCard sx={{ p: 3.5, background: 'var(--bg-card)', borderRadius: '20px', border: `1px solid var(--border-light)` }}>
                                <Typography variant="subtitle1" sx={{ fontWeight: 850, mb: 2.5, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.1rem' }}>
                                    <Language sx={{ color: color }} /> Connect with Us
                                </Typography>

                                <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
                                    {socialLinks.instagram && (
                                        <IconButton
                                            component="a" href={socialLinks.instagram} target="_blank" rel="noreferrer"
                                            sx={{
                                                width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--border-light)',
                                                color: '#e1306c', transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                                '&:hover': {
                                                    background: 'linear-gradient(135deg, #e1306c 0%, #f77737 100%)',
                                                    color: '#ffffff', borderColor: 'transparent',
                                                    boxShadow: '0 6px 12px rgba(225, 48, 108, 0.3)', transform: 'translateY(-2px)'
                                                }
                                            }}
                                        >
                                            <Instagram sx={{ fontSize: '1.25rem' }} />
                                        </IconButton>
                                    )}
                                    {socialLinks.linkedin && (
                                        <IconButton
                                            component="a" href={socialLinks.linkedin} target="_blank" rel="noreferrer"
                                            sx={{
                                                width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--border-light)',
                                                color: '#0a66c2', transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                                '&:hover': {
                                                    background: '#0a66c2', color: '#ffffff', borderColor: 'transparent',
                                                    boxShadow: '0 6px 12px rgba(10, 102, 194, 0.3)', transform: 'translateY(-2px)'
                                                }
                                            }}
                                        >
                                            <LinkedIn sx={{ fontSize: '1.25rem' }} />
                                        </IconButton>
                                    )}
                                    {socialLinks.website && (
                                        <IconButton
                                            component="a" href={socialLinks.website} target="_blank" rel="noreferrer"
                                            sx={{
                                                width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--border-light)',
                                                color: 'var(--accent-gold)', transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                                '&:hover': {
                                                    background: 'var(--accent-gold)', color: '#ffffff', borderColor: 'transparent',
                                                    boxShadow: '0 6px 12px rgba(245,165,36,0.3)', transform: 'translateY(-2px)'
                                                }
                                            }}
                                        >
                                            <Language sx={{ fontSize: '1.25rem' }} />
                                        </IconButton>
                                    )}
                                    {socialLinks.email && (
                                        <IconButton
                                            component="a" href={`mailto:${socialLinks.email}`}
                                            sx={{
                                                width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--border-light)',
                                                color: '#059669', transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                                '&:hover': {
                                                    background: '#059669', color: '#ffffff', borderColor: 'transparent',
                                                    boxShadow: '0 6px 12px rgba(5, 150, 105, 0.3)', transform: 'translateY(-2px)'
                                                }
                                            }}
                                        >
                                            <Email sx={{ fontSize: '1.25rem' }} />
                                        </IconButton>
                                    )}
                                </Box>
                            </GlassCard>
                        )}

                        {/* EXECUTIVE ROSTER CARD */}
                        <GlassCard sx={{ p: 3.5, background: 'var(--bg-card)', borderRadius: '20px', border: `1px solid var(--border-light)` }}>
                            <Typography variant="subtitle1" sx={{ fontWeight: 850, mb: 2.5, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.1rem' }}>
                                <Group sx={{ color: color }} /> Executive Officers
                            </Typography>

                            <List sx={{ p: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                                {officers.filter((o) => (o.privacySettings as any)?.showOnClubPage !== false || o.userId === user?.userId).map(officer => (
                                    <ListItem
                                        key={officer.userId}
                                        sx={{
                                            px: 1.5, py: 1, borderRadius: '12px', border: '1px solid transparent',
                                            transition: 'all 0.2s ease', '&:hover': { bgcolor: 'var(--bg-page)', borderColor: 'var(--border-light)' }
                                        }}
                                    >
                                        <ListItemAvatar sx={{ minWidth: 46 }}>
                                            <Avatar
                                                src={(officer.privacySettings as any)?.showPhotoToStudents === false ? undefined : officer.photoURL || undefined}
                                                alt={officer.profile?.firstName || 'Officer'}
                                                sx={{
                                                    width: 38, height: 38, bgcolor: color, color: '#ffffff', fontWeight: 800,
                                                    boxShadow: `0 4px 8px ${color}25`, border: '2px solid var(--bg-card)'
                                                }}
                                            >
                                                {officer.profile?.firstName?.[0] || 'O'}
                                            </Avatar>
                                        </ListItemAvatar>
                                        <ListItemText
                                            primary={`${officer.profile?.firstName || ''} ${officer.profile?.lastName || ''}`.trim() || officer.email}
                                            secondary={
                                                <Box sx={{ mt: 0.3 }}>
                                                    <span style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', color: color, backgroundColor: `${color}12`, padding: '2px 6px', borderRadius: '4px' }}>
                                                        {ROLE_LABELS[officer.userId === club.managerId ? 'PRESIDENT' : String(club.memberRoles?.[officer.userId] || '')] || 'Officer'}
                                                    </span>
                                                </Box>
                                            }
                                            primaryTypographyProps={{ fontWeight: 800, color: 'var(--text-main)', fontSize: '0.85rem' }}
                                        />
                                    </ListItem>
                                ))}
                            </List>
                        </GlassCard>

                    </Box>
                </Grid>
            </Grid>

            {/* PHOTO LIGHTBOX MODAL */}
            <Modal
                open={Boolean(lightboxItem)}
                onClose={() => setLightboxItem(null)}
                slotProps={{ backdrop: { sx: { backdropFilter: 'blur(12px)', backgroundColor: 'rgba(20,20,20,0.7)' } } }}
            >
                <Box
                    sx={{
                        position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
                        maxWidth: 900, width: '92%', bgcolor: 'rgba(20,20,20,0.95)', color: '#fff', borderRadius: '24px',
                        overflow: 'hidden', boxShadow: '0 25px 50px rgba(0,0,0,0.5)', outline: 'none',
                        border: '1px solid rgba(255, 255, 255, 0.08)',
                    }}
                >
                    {lightboxItem && (
                        <>
                            <Box sx={{ position: 'relative', bgcolor: '#05070f', textAlign: 'center', maxHeight: '65vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <IconButton
                                    onClick={() => setLightboxItem(null)}
                                    sx={{
                                        position: 'absolute', top: 16, right: 16, color: '#fff',
                                        bgcolor: 'rgba(20,20,20,0.6)', backdropFilter: 'blur(4px)',
                                        '&:hover': { bgcolor: 'rgba(20,20,20,0.9)' }, zIndex: 10,
                                    }}
                                >
                                    <Close />
                                </IconButton>
                                <img src={lightboxPhotos[lightboxIdx] || lightboxItem.imageUrl} alt={`${lightboxItem.title} photo ${lightboxIdx + 1}`} style={{ maxWidth: '100%', maxHeight: '60vh', objectFit: 'contain' }} />
                                {lightboxPhotos.length > 1 && (
                                    <>
                                        <IconButton aria-label="Previous photo" onClick={() => setLightboxIdx((i) => (i - 1 + lightboxPhotos.length) % lightboxPhotos.length)}
                                            sx={{ position: 'absolute', top: '50%', left: 12, transform: 'translateY(-50%)', bgcolor: 'rgba(20,20,20,0.6)', color: '#fff', '&:hover': { bgcolor: 'rgba(20,20,20,0.9)' } }}>
                                            <ChevronLeft />
                                        </IconButton>
                                        <IconButton aria-label="Next photo" onClick={() => setLightboxIdx((i) => (i + 1) % lightboxPhotos.length)}
                                            sx={{ position: 'absolute', top: '50%', right: 12, transform: 'translateY(-50%)', bgcolor: 'rgba(20,20,20,0.6)', color: '#fff', '&:hover': { bgcolor: 'rgba(20,20,20,0.9)' } }}>
                                            <ChevronRight />
                                        </IconButton>
                                        <Box sx={{ position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)', bgcolor: 'rgba(20,20,20,0.6)', px: 1.2, py: 0.3, borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700 }}>
                                            {lightboxIdx + 1} / {lightboxPhotos.length}
                                        </Box>
                                    </>
                                )}
                            </Box>
                            {lightboxPhotos.length > 1 && (
                                <Box sx={{ display: 'flex', gap: 1, p: 1.5, overflowX: 'auto', bgcolor: '#05070f' }}>
                                    {lightboxPhotos.map((src, i) => (
                                        <Box key={src + i} component="img" src={src} alt={`Thumbnail ${i + 1}`} onClick={() => setLightboxIdx(i)}
                                            sx={{ width: 72, height: 52, objectFit: 'cover', borderRadius: '6px', cursor: 'pointer', flexShrink: 0, opacity: i === lightboxIdx ? 1 : 0.55, outline: i === lightboxIdx ? `2px solid ${color}` : 'none' }} />
                                    ))}
                                </Box>
                            )}
                            <Box sx={{ p: 4, bgcolor: 'rgba(30, 41, 59, 0.5)', backdropFilter: 'blur(10px)' }}>
                                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1.5 }}>
                                    <Typography variant="h6" sx={{ fontWeight: 800, color: '#ffffff' }}>{lightboxItem.title}</Typography>
                                    {lightboxItem.date && (
                                        <Typography variant="caption" sx={{ color: color, bgcolor: `${color}20`, px: 1.5, py: 0.5, borderRadius: '6px', fontWeight: 700 }}>
                                            {lightboxItem.date}
                                        </Typography>
                                    )}
                                </Box>
                                {lightboxItem.description && (
                                    <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.8)', lineHeight: 1.7, fontSize: '0.9rem' }}>
                                        {lightboxItem.description}
                                    </Typography>
                                )}
                            </Box>
                        </>
                    )}
                </Box>
            </Modal>
        </Box>
    );
};

