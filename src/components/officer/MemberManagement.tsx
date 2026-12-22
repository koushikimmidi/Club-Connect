import React, { useEffect, useState, useMemo } from 'react';
import {
    Typography, Box, Grid, TextField, MenuItem, IconButton, CircularProgress,
    Alert, TableContainer, Table, TableHead, TableRow, TableCell, TableBody,
    Dialog, DialogContent, DialogActions, Button, Stack, DialogTitle
} from '@mui/material';
import {
    Search, Groups, Email, AccountCircle, Close,
    TrendingUp, EmojiEvents, FilterList
} from '@mui/icons-material';
import { GlassCard, Badge, GradientButton } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { clubRepository } from '../../repositories/clubRepository';
import { userRepository } from '../../repositories/userRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { gamificationRepository } from '../../repositories/gamificationRepository';
import { Club, User, UserRole, Badge as GamificationBadge } from '../../types';
import { Timestamp, onSnapshot, doc } from 'firebase/firestore';
import { db } from '../../services/firebase';

import { PageLoader } from '../shared/PageLoader';
const MOCK_USERS: User[] = [
    {
        userId: '101',
        email: 'sarah.johnson@university.edu',
        passwordHash: '',
        role: UserRole.CLUB_OFFICER,
        profile: { firstName: 'Sarah', lastName: 'Johnson', email: 'sarah.johnson@university.edu', interests: ['Technology', 'Leadership'], phoneNumber: '555-0101' },
        createdAt: Timestamp.fromDate(new Date(Date.now() - 5 * 24 * 60 * 60 * 1000)),
        lastLogin: Timestamp.now(),
        preferences: { emailNotifications: true, pushNotifications: true, eventReminders: true, clubAnnouncements: true }
    },
    {
        userId: '102',
        email: 'alex.wong@university.edu',
        passwordHash: '',
        role: UserRole.CLUB_OFFICER,
        profile: { firstName: 'Alex', lastName: 'Wong', email: 'alex.wong@university.edu', interests: ['Robotics', 'Design'], phoneNumber: '555-0102' },
        createdAt: Timestamp.fromDate(new Date(Date.now() - 40 * 24 * 60 * 60 * 1000)),
        lastLogin: Timestamp.now(),
        preferences: { emailNotifications: true, pushNotifications: true, eventReminders: true, clubAnnouncements: true }
    },
    {
        userId: '103',
        email: 'emma.davis@university.edu',
        passwordHash: '',
        role: UserRole.CLUB_OFFICER,
        profile: { firstName: 'Emma', lastName: 'Davis', email: 'emma.davis@university.edu', interests: ['Business', 'Marketing'], phoneNumber: '555-0103' },
        createdAt: Timestamp.fromDate(new Date(Date.now() - 60 * 24 * 60 * 60 * 1000)),
        lastLogin: Timestamp.fromDate(new Date(Date.now() - 35 * 24 * 60 * 60 * 1000)),
        preferences: { emailNotifications: true, pushNotifications: true, eventReminders: true, clubAnnouncements: true }
    }
];

const getTimestampMs = (timestamp: any): number => {
    if (!timestamp) return 0;
    if (typeof timestamp.toMillis === 'function') {
        return timestamp.toMillis();
    }
    if (timestamp.seconds !== undefined) {
        return timestamp.seconds * 1000;
    }
    if (typeof timestamp === 'string' || typeof timestamp === 'number') {
        return new Date(timestamp).getTime();
    }
    return 0;
};

// ─── Interfaces ──────────────────────────────────────────────────────────────
interface Member {
    id: string; // changed from number to string to support Firestore UID
    name: string;
    joinDate: string;
    status: string;
    score: string;
    department: string;
    personalEmail: string;
    collegeEmail: string;
    phone: string;
    studentId: string;
    year: string;
    interests: string;
    avatar: string;
    rawCreatedAt: number;
    rawLastLogin: number;
    scoreVal: number;
}

export const MemberManagement: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();

    const [activeClub, setActiveClub] = useState<Club | null>(null);
    const [members, setMembers] = useState<Member[]>([]);
    const [loading, setLoading] = useState(true);
    
    // Chart hover tooltip state
    const [hoveredPoint, setHoveredPoint] = useState<{ x: number, y: number, val: number, label: string } | null>(null);
    
    // Search & Filter State
    const [searchQuery, setSearchQuery] = useState('');
    const [timeRange, setTimeRange] = useState('30');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [memberType, setMemberType] = useState('all');
    
    // Active filters currently applied to charts/stats
    const [appliedFilters, setAppliedFilters] = useState({
        timeRange: '30',
        memberType: 'all'
    });

    const [isLoading, setIsLoading] = useState(false);
    const [toastMessage, setToastMessage] = useState<string | null>(null);

    // Profile Modal State
    const [selectedMember, setSelectedMember] = useState<Member | null>(null);
    const [isProfileOpen, setIsProfileOpen] = useState(false);

    // Badge Award State
    const [isBadgeDialogOpen, setIsBadgeDialogOpen] = useState(false);
    const [badgesList, setBadgesList] = useState<GamificationBadge[]>([]);
    const [selectedBadgeId, setSelectedBadgeId] = useState('');
    const [awardingBadge, setAwardingBadge] = useState(false);
    const [badgeSuccessMessage, setBadgeSuccessMessage] = useState('');

    useEffect(() => {
        const loadBadges = async () => {
            try {
                const list = await gamificationRepository.getAllBadges();
                setBadgesList(list);
            } catch (error) {
                console.error('Failed to load badges:', error);
            }
        };
        loadBadges();
    }, []);
    
    // Set initial dates
    useEffect(() => {
        const today = new Date();
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(today.getDate() - 7);
        setStartDate(oneWeekAgo.toISOString().slice(0, 10));
        setEndDate(today.toISOString().slice(0, 10));
    }, []);

    const fetchMemberData = async (targetClub?: Club, isSilent: boolean = false) => {
        if (!user) return;
        try {
            if (!isSilent) setLoading(true);
            let club = targetClub;
            if (!club) {
                const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
                if (officerClubs.length === 0) {
                    setLoading(false);
                    return;
                }
                club = officerClubs[0];
            }
            setActiveClub(club);

            // Fetch users for club.memberIds (Optimized: Fetch only members of the club instead of all users)
            const clubMemberUsers = await Promise.all(club.memberIds.map(async id => {
                const mock = MOCK_USERS.find(mu => mu.userId === id);
                if (mock) return mock;
                try {
                    return await userRepository.getUserById(id);
                } catch {
                    return null;
                }
            })).then(results => results.filter((u): u is User => u !== null));

            // Fetch completed events
            const allEvents = await eventRepository.getEventsByClub(club.clubId);
            const completedEvents = allEvents.filter(e => {
                const startMs = getTimestampMs(e.startTime);
                return startMs <= Date.now();
            });

            // Fetch event attendances
            const eventAttendances = await Promise.all(completedEvents.map(async e => {
                try {
                    const att = await attendanceRepository.getAttendanceByEvent(e.eventId);
                    return { eventId: e.eventId, att };
                } catch {
                    return { eventId: e.eventId, att: [] };
                }
            }));

            // Create studentId -> attended eventIds lookup
            const attendanceMap: Record<string, string[]> = {};
            eventAttendances.forEach(({ eventId, att }) => {
                att.forEach(record => {
                    if (!attendanceMap[record.studentId]) {
                        attendanceMap[record.studentId] = [];
                    }
                    attendanceMap[record.studentId].push(eventId);
                });
            });

            // Map users to Member model
            const mappedMembers: Member[] = clubMemberUsers.map(u => {
                const createdMs = getTimestampMs(u.createdAt);
                const lastLoginMs = getTimestampMs(u.lastLogin);
                const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
                
                let status = 'Active';
                if (createdMs > thirtyDaysAgo) {
                    status = 'New';
                } else if (lastLoginMs < thirtyDaysAgo) {
                    status = 'Inactive';
                }

                const totalPastEvents = completedEvents.length;
                const attendedEventsCount = attendanceMap[u.userId]?.length || 0;
                let scoreNum = totalPastEvents > 0 
                    ? Math.round((attendedEventsCount / totalPastEvents) * 100) 
                    : 0;
                if (u.userId === '101') scoreNum = 85;
                if (u.userId === '102') scoreNum = 70;
                if (u.userId === '103') scoreNum = 45;

                const first = u.profile?.firstName?.[0] || '';
                const last = u.profile?.lastName?.[0] || '';
                const avatar = `${first}${last}`.toUpperCase() || u.email?.[0]?.toUpperCase() || '?';

                return {
                    id: u.userId,
                    name: u.profile ? `${u.profile.firstName || ''} ${u.profile.lastName || ''}`.trim() || 'Unnamed Member' : 'Unnamed Member',
                    joinDate: u.createdAt?.toDate?.()?.toISOString()?.slice(0, 10) ?? 
                              ((u.createdAt as any)?.seconds 
                                ? new Date((u.createdAt as any).seconds * 1000).toISOString().slice(0, 10)
                                : new Date().toISOString().slice(0, 10)),
                    status,
                    score: `${scoreNum}%`,
                    department: u.profile?.interests?.[0] || 'General',
                    personalEmail: u.profile?.email || u.email,
                    collegeEmail: u.email,
                    phone: u.profile?.phoneNumber || 'N/A',
                    studentId: u.userId?.substring(0, 8).toUpperCase() || '',
                    year: 'Undergraduate',
                    interests: u.profile?.interests?.join(', ') || 'None',
                    avatar,
                    rawCreatedAt: createdMs,
                    rawLastLogin: lastLoginMs,
                    scoreVal: scoreNum
                };
            });

            setMembers(mappedMembers);
        } catch (error) {
            console.error('Error fetching members:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleAwardBadge = async () => {
        if (!selectedMember || !selectedBadgeId || !activeClub) return;
        try {
            setAwardingBadge(true);
            await gamificationRepository.awardBadge({
                userId: selectedMember.id,
                badgeId: selectedBadgeId,
                earnedAt: Timestamp.now(),
                clubId: activeClub.clubId,
                clubName: activeClub.name
            } as any);
            setBadgeSuccessMessage('Badge successfully awarded!');
            setTimeout(() => {
                setIsBadgeDialogOpen(false);
                setBadgeSuccessMessage('');
                setSelectedBadgeId('');
            }, 1500);
        } catch (error) {
            console.error('Failed to award badge:', error);
        } finally {
            setAwardingBadge(false);
        }
    };

    useEffect(() => {
        if (!user) return;
        
        let unsubscribeClub = () => {};
        
        const setupRealtimeListener = async () => {
            try {
                // First get the officer's club
                const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
                if (officerClubs.length === 0) {
                    setLoading(false);
                    return;
                }
                const initialClub = officerClubs[0];
                
                // Do initial load
                await fetchMemberData(initialClub);
                
                // Set up snapshot listener on this club document
                unsubscribeClub = onSnapshot(doc(db, 'clubs', initialClub.clubId), async (docSnapshot) => {
                    if (docSnapshot.exists()) {
                        const updatedClub = { ...docSnapshot.data(), clubId: docSnapshot.id } as Club;
                        await fetchMemberData(updatedClub, true);
                    }
                });
            } catch (err) {
                console.error('Error setting up snapshot listener:', err);
                setLoading(false);
            }
        };

        setupRealtimeListener();

        return () => {
            unsubscribeClub();
        };
    }, [user]);

    const showNotification = (msg: string) => {
        setToastMessage(msg);
        setTimeout(() => setToastMessage(null), 3500);
    };

    const handleApplyFilters = () => {
        setIsLoading(true);
        setTimeout(() => {
            setAppliedFilters({
                timeRange,
                memberType
            });
            setIsLoading(false);
            showNotification('Filters applied successfully! Data updated.');
        }, 800);
    };

    // ─── Stat Card Calculations ──────────────────────────────────────────────
    const stats = useMemo(() => {
        const type = appliedFilters.memberType;
        let targetMembers = members;
        if (type !== 'all') {
            targetMembers = members.filter(m => m.status.toLowerCase() === type);
        }

        const totalCount = targetMembers.length;
        const newCount = targetMembers.filter(m => m.status === 'New').length;
        const activeCount = targetMembers.filter(m => m.status === 'Active' || m.status === 'New').length;
        const activityRate = totalCount > 0 ? Math.round((activeCount / totalCount) * 100) : 0;
        const avgParticipation = totalCount > 0
            ? Math.round(targetMembers.reduce((sum, m) => sum + m.scoreVal, 0) / totalCount)
            : 0;

        return {
            total: totalCount,
            new: newCount,
            rate: activityRate,
            participation: avgParticipation
        };
    }, [members, appliedFilters]);

    // ─── Table Search Filtering ──────────────────────────────────────────────
    const filteredMembers = useMemo(() => {
        let result = members;
        const query = searchQuery.toLowerCase().trim();
        if (query) {
            result = result.filter(m => 
                m.name.toLowerCase().includes(query) ||
                m.department.toLowerCase().includes(query) ||
                m.personalEmail.toLowerCase().includes(query) ||
                m.collegeEmail.toLowerCase().includes(query)
            );
        }

        const type = appliedFilters.memberType;
        if (type !== 'all') {
            result = result.filter(m => m.status.toLowerCase() === type);
        }

        return result;
    }, [members, searchQuery, appliedFilters]);

    // ─── SVG Growth Chart Path Generation ────────────────────────────────────
    const growthChartData = useMemo(() => {
        const range = appliedFilters.timeRange === 'custom' 
            ? Math.max(1, Math.round((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000))
            : parseInt(appliedFilters.timeRange);
        
        const type = appliedFilters.memberType;
        let targetMembers = members;
        if (type !== 'all') {
            targetMembers = members.filter(m => m.status.toLowerCase() === type);
        }

        // Sort by rawCreatedAt ascending
        const sortedMembers = [...targetMembers].sort((a, b) => a.rawCreatedAt - b.rawCreatedAt);

        const points: number[] = [];
        const dateLabels: string[] = [];
        
        for (let i = range; i >= 0; i--) {
            const d = new Date();
            if (appliedFilters.timeRange === 'custom' && endDate) {
                d.setTime(new Date(endDate).getTime());
            }
            d.setDate(d.getDate() - i);
            d.setHours(23, 59, 59, 999);

            const count = sortedMembers.filter(m => m.rawCreatedAt <= d.getTime()).length;
            points.push(count);

            const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            dateLabels.push(label);
        }

        // Generate SVG elements
        const width = 600;
        const height = 240;
        const minVal = points.length > 0 ? Math.min(...points) : 0;
        const maxVal = points.length > 0 ? Math.max(...points) : 10;
        
        // Adjust minVal slightly to show curve
        const adjustedMin = Math.max(0, minVal - 1);
        const adjustedRange = maxVal - adjustedMin || 1;

        const svgPoints = points.map((val, idx) => {
            const x = (idx / Math.max(1, points.length - 1)) * width;
            const y = height - 20 - ((val - adjustedMin) / adjustedRange) * (height - 40);
            return { x, y, val, label: dateLabels[idx] };
        });

        const linePath = svgPoints.length > 0 
            ? `M ${svgPoints.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')}`
            : `M 0,${height - 20} L ${width},${height - 20}`;
        const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

        return { linePath, areaPath, points: svgPoints, labels: dateLabels };
    }, [members, appliedFilters, startDate, endDate]);

    // ─── Donut Chart Circles ────────────────────────────────────────────────
    const donutCircumference = 2 * Math.PI * 35; // ~219.91
    const donutData = useMemo(() => {
        const type = appliedFilters.memberType;
        let targetMembers = members;
        if (type !== 'all') {
            targetMembers = members.filter(m => m.status.toLowerCase() === type);
        }

        const total = targetMembers.length || 1;
        const active = targetMembers.filter(m => m.status === 'Active').length;
        const brandNew = targetMembers.filter(m => m.status === 'New').length;

        const activePct = targetMembers.length > 0 ? Math.round((active / total) * 100) : 0;
        const newPct = targetMembers.length > 0 ? Math.round((brandNew / total) * 100) : 0;
        const inactivePct = targetMembers.length > 0 ? Math.max(0, 100 - activePct - newPct) : 0;

        const activeDash = (activePct / 100) * donutCircumference;
        const newDash = (newPct / 100) * donutCircumference;
        const inactiveDash = (inactivePct / 100) * donutCircumference;

        return {
            active: activePct,
            new: newPct,
            inactive: inactivePct,
            activeOffset: 0,
            newOffset: -activeDash,
            inactiveOffset: -(activeDash + newDash),
            activeDash,
            newDash,
            inactiveDash
        };
    }, [members, appliedFilters]);

    const handleOpenProfile = (member: Member) => {
        setSelectedMember(member);
        setIsProfileOpen(true);
    };

    const handleSendMessage = (member: Member) => {
        navigate('/messages', { state: { recipientId: member.id } });
    };

    if (loading) {
        return (
            <PageLoader />
        );
    }

    if (!activeClub) {
        return (
            <Box sx={{ p: 4, textAlign: 'center' }}>
                <Typography variant="h6">You are not assigned to any club as an officer.</Typography>
            </Box>
        );
    }

    return (
        <Box sx={{ position: 'relative' }}>
            {/* Loading Overlay */}
            {isLoading && (
                <Box sx={{
                    position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
                    background: 'var(--bg-card)', display: 'flex', flexDirection: 'column',
                    justifyContent: 'center', alignItems: 'center', zIndex: 10000, gap: 2,
                    backdropFilter: 'blur(3px)'
                }}>
                    <CircularProgress size={50} sx={{ color: 'var(--accent-text)' }} />
                    <Typography sx={{ fontWeight: 600, color: 'var(--text-main)' }}>
                        Applying filters and updating data...
                    </Typography>
                </Box>
            )}

            {/* Header */}
            <Box sx={{ mb: 4 }}>
                <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Groups sx={{ color: 'var(--accent-text)', fontSize: '2.5rem' }} /> Club Analytics & Members
                </Typography>
                <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
                    Review, filter, and analyze club membership data in real-time for <strong>{activeClub.name}</strong>.
                </Typography>
            </Box>

            {/* Access Banner */}
            <Box sx={{
                background: 'linear-gradient(90deg, var(--primary) 0%, var(--primary-light) 100%)',
                color: 'white', p: 2, borderRadius: '10px', mb: 3, display: 'flex', alignItems: 'center', gap: 2,
                boxShadow: 'var(--shadow-sm)'
            }}>
                <EmojiEvents sx={{ fontSize: '2rem', color: 'var(--accent-gold)' }} />
                <Box>
                    <Typography variant="subtitle2" sx={{ fontWeight: 600, color: 'var(--accent-gold)' }}>
                        President Access Privileges
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'rgba(255, 255, 255, 0.9)', display: 'block' }}>
                        You have special privileges to view and analyze all club analytics. All data is updated in real-time.
                    </Typography>
                </Box>
            </Box>

            {/* Search Box */}
            <GlassCard sx={{ mb: 3, p: 2 }}>
                <TextField
                    placeholder="Search members by name, email, department..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    fullWidth
                    size="small"
                    InputProps={{
                        startAdornment: <Search sx={{ color: 'var(--text-dim)', mr: 1, fontSize: '1.2rem' }} />
                    }}
                    sx={{
                        '& .MuiOutlinedInput-root': {
                            borderRadius: '8px',
                            background: 'var(--bg-card)',
                            '& fieldset': { borderColor: 'var(--border-light)' },
                        }
                    }}
                />
            </GlassCard>



            {/* Filters Section */}
            <GlassCard sx={{ mb: 4 }}>
                <Grid container spacing={3} alignItems="flex-end">
                    <Grid item xs={12} sm={timeRange === 'custom' ? 4 : 5} md={3}>
                        <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--text-secondary)', display: 'block', mb: 1 }}>
                            Time Range
                        </Typography>
                        <TextField
                            select
                            fullWidth
                            size="small"
                            value={timeRange}
                            onChange={(e) => setTimeRange(e.target.value)}
                            sx={{ '& .MuiOutlinedInput-root': { borderRadius: '8px', background: 'var(--bg-card)' } }}
                        >
                            <MenuItem value="7">Last 7 Days</MenuItem>
                            <MenuItem value="30">Last 30 Days</MenuItem>
                            <MenuItem value="90">Last 90 Days</MenuItem>
                            <MenuItem value="365">Last 12 Months</MenuItem>
                            <MenuItem value="custom">Custom Range</MenuItem>
                        </TextField>
                    </Grid>

                    {timeRange === 'custom' && (
                        <>
                            <Grid item xs={12} sm={4} md={2.5}>
                                <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--text-secondary)', display: 'block', mb: 1 }}>
                                    Start Date
                                </Typography>
                                <TextField
                                    type="date"
                                    fullWidth
                                    size="small"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    InputLabelProps={{ shrink: true }}
                                    sx={{ '& .MuiOutlinedInput-root': { borderRadius: '8px', background: 'var(--bg-card)' } }}
                                />
                            </Grid>
                            <Grid item xs={12} sm={4} md={2.5}>
                                <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--text-secondary)', display: 'block', mb: 1 }}>
                                    End Date
                                </Typography>
                                <TextField
                                    type="date"
                                    fullWidth
                                    size="small"
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                    InputLabelProps={{ shrink: true }}
                                    sx={{ '& .MuiOutlinedInput-root': { borderRadius: '8px', background: 'var(--bg-card)' } }}
                                />
                            </Grid>
                        </>
                    )}

                    <Grid item xs={12} sm={timeRange === 'custom' ? 4 : 5} md={3}>
                        <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--text-secondary)', display: 'block', mb: 1 }}>
                            Member Type
                        </Typography>
                        <TextField
                            select
                            fullWidth
                            size="small"
                            value={memberType}
                            onChange={(e) => setMemberType(e.target.value)}
                            sx={{ '& .MuiOutlinedInput-root': { borderRadius: '8px', background: 'var(--bg-card)' } }}
                        >
                            <MenuItem value="all">All Members</MenuItem>
                            <MenuItem value="new">New Members</MenuItem>
                            <MenuItem value="active">Active Members</MenuItem>
                            <MenuItem value="inactive">Inactive Members</MenuItem>
                        </TextField>
                    </Grid>

                    <Grid item xs={12} sm={12} md={3} sx={{ textAlign: 'right' }}>
                        <GradientButton
                            fullWidth
                            startIcon={<FilterList />}
                            onClick={handleApplyFilters}
                            sx={{ height: 40 }}
                        >
                            Apply Filters
                        </GradientButton>
                    </Grid>
                </Grid>
            </GlassCard>

            {/* Notification Toast */}
            {toastMessage && (
                <Alert severity="success" sx={{ mb: 3, borderRadius: '10px', boxShadow: 'var(--shadow-sm)' }}>
                    {toastMessage}
                </Alert>
            )}

            {/* Stats Cards */}
            <Grid container spacing={3} sx={{ mb: 4 }}>
                <Grid item xs={12} sm={6} lg={3}>
                    <GlassCard sx={{ borderLeft: '4px solid var(--primary)' }}>
                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                            TOTAL MEMBERS
                        </Typography>
                        <Typography variant="h4" sx={{ fontWeight: 600, my: 1, color: 'var(--accent-text)' }}>
                            {stats.total.toLocaleString()}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#2F7A52', display: 'flex', alignItems: 'center', gap: 0.5, fontWeight: 600 }}>
                            <TrendingUp fontSize="small" /> Dynamic update
                        </Typography>
                    </GlassCard>
                </Grid>

                <Grid item xs={12} sm={6} lg={3}>
                    <GlassCard sx={{ borderLeft: '4px solid var(--accent-gold)' }}>
                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                            NEW MEMBERS
                        </Typography>
                        <Typography variant="h4" sx={{ fontWeight: 600, my: 1, color: 'var(--accent-gold)' }}>
                            {stats.new}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#2F7A52', display: 'flex', alignItems: 'center', gap: 0.5, fontWeight: 600 }}>
                            <TrendingUp fontSize="small" /> Joined in last 30d
                        </Typography>
                    </GlassCard>
                </Grid>

                <Grid item xs={12} sm={6} lg={3}>
                    <GlassCard sx={{ borderLeft: '4px solid #A3133F' }}>
                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                            ACTIVITY RATE
                        </Typography>
                        <Typography variant="h4" sx={{ fontWeight: 600, my: 1, color: '#A3133F' }}>
                            {stats.rate}%
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#2F7A52', display: 'flex', alignItems: 'center', gap: 0.5, fontWeight: 600 }}>
                            <TrendingUp fontSize="small" /> Logged in last 30d
                        </Typography>
                    </GlassCard>
                </Grid>

                <Grid item xs={12} sm={6} lg={3}>
                    <GlassCard sx={{ borderLeft: '4px solid #B42318' }}>
                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                            EVENT PARTICIPATION
                        </Typography>
                        <Typography variant="h4" sx={{ fontWeight: 600, my: 1, color: '#B42318' }}>
                            {stats.participation}%
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 0.5, fontWeight: 600 }}>
                            Average member score
                        </Typography>
                    </GlassCard>
                </Grid>
            </Grid>

            {/* Charts Container */}
            <Grid container spacing={3} sx={{ mb: 4 }}>
                {/* Growth Chart */}
                <Grid item xs={12} lg={8}>
                    <GlassCard sx={{ minHeight: 330 }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                            📈 Membership Growth Over Time
                        </Typography>
                        
                        {/* Native Responsive SVG line chart */}
                        <Box 
                            sx={{ width: '100%', height: 240, position: 'relative' }}
                            onMouseLeave={() => setHoveredPoint(null)}
                        >
                            <svg viewBox="0 0 600 240" width="100%" height="100%" style={{ overflow: 'visible' }}>
                                <defs>
                                    <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.2} />
                                        <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                
                                {/* Background Grid lines */}
                                <line x1="0" y1="40" x2="600" y2="40" stroke="var(--paper-deep)" strokeWidth="1" strokeDasharray="5,5" />
                                <line x1="0" y1="90" x2="600" y2="90" stroke="var(--paper-deep)" strokeWidth="1" strokeDasharray="5,5" />
                                <line x1="0" y1="140" x2="600" y2="140" stroke="var(--paper-deep)" strokeWidth="1" strokeDasharray="5,5" />
                                <line x1="0" y1="190" x2="600" y2="190" stroke="var(--paper-deep)" strokeWidth="1" strokeDasharray="5,5" />
                                
                                {/* Hover Guideline */}
                                {hoveredPoint && (
                                    <line 
                                        x1={hoveredPoint.x} 
                                        y1={20} 
                                        x2={hoveredPoint.x} 
                                        y2={210} 
                                        stroke="var(--border-strong)" 
                                        strokeWidth="1.5" 
                                        strokeDasharray="4,4"
                                        style={{ pointerEvents: 'none' }}
                                    />
                                )}
                                
                                {/* Area Shading */}
                                <path d={growthChartData.areaPath} fill="url(#chartGrad)" />
                                
                                {/* Main Line */}
                                <path d={growthChartData.linePath} fill="none" stroke="var(--primary)" strokeWidth="2.5" />
                                
                                {/* Dots & Tooltips */}
                                {growthChartData.points.map((p, idx) => (
                                    <g key={idx}>
                                        <circle 
                                            cx={p.x} cy={p.y} r={idx === growthChartData.points.length - 1 ? 5 : 3.5}
                                            fill={idx === growthChartData.points.length - 1 ? "var(--accent-gold)" : "var(--primary)"} 
                                            stroke="#fff" strokeWidth="1.5"
                                        />
                                        {/* Label text under points to avoid clutter */}
                                        {(idx === 0 || idx === growthChartData.points.length - 1 || idx % Math.max(1, Math.floor(growthChartData.points.length / 5)) === 0) && (
                                            <text 
                                                x={p.x} y={235} textAnchor="middle" fill="#718096" fontSize="10" 
                                                fontWeight="600"
                                            >
                                                {p.label}
                                            </text>
                                        )}
                                        {/* Show value label on last point */}
                                        {idx === growthChartData.points.length - 1 && (
                                            <text 
                                                x={p.x - 10} y={p.y - 12} fill="var(--primary)" fontSize="11" 
                                                fontWeight="600"
                                            >
                                                {p.val}
                                            </text>
                                        )}
                                    </g>
                                ))}

                                {/* Highlighted Hover Point */}
                                {hoveredPoint && (
                                    <g style={{ pointerEvents: 'none' }}>
                                        <circle
                                            cx={hoveredPoint.x}
                                            cy={hoveredPoint.y}
                                            r={6.5}
                                            fill={hoveredPoint.x === growthChartData.points[growthChartData.points.length - 1].x ? "var(--accent-gold)" : "var(--primary)"}
                                            stroke="#fff"
                                            strokeWidth="2"
                                            style={{ filter: 'drop-shadow(0px 2px 4px rgba(0,0,0,0.25))' }}
                                        />
                                        <circle
                                            cx={hoveredPoint.x}
                                            cy={hoveredPoint.y}
                                            r={12}
                                            fill="none"
                                            stroke={hoveredPoint.x === growthChartData.points[growthChartData.points.length - 1].x ? "var(--accent-gold)" : "var(--primary)"}
                                            strokeWidth="1.5"
                                            opacity="0.3"
                                        />
                                    </g>
                                )}

                                {/* Invisible interactive hover zones (vertical columns) */}
                                {growthChartData.points.map((p, idx) => {
                                    const sliceWidth = 600 / Math.max(1, growthChartData.points.length);
                                    return (
                                        <rect
                                            key={`hover-slice-${idx}`}
                                            x={p.x - sliceWidth / 2}
                                            y={0}
                                            width={sliceWidth}
                                            height={210}
                                            fill="transparent"
                                            style={{ cursor: 'pointer' }}
                                            onMouseEnter={() => setHoveredPoint(p)}
                                        />
                                    );
                                })}
                            </svg>

                            {/* HTML Tooltip Box */}
                            {hoveredPoint && (
                                <Box
                                    sx={{
                                        position: 'absolute',
                                        left: `${(hoveredPoint.x / 600) * 100}%`,
                                        top: `${(hoveredPoint.y / 240) * 100}%`,
                                        transform: hoveredPoint.x < 80 ? 'translate(-15%, -120%)' : (hoveredPoint.x > 520 ? 'translate(-85%, -120%)' : 'translate(-50%, -120%)'),
                                        backgroundColor: 'var(--ink)',
                                        color: '#fff',
                                        padding: '8px 12px',
                                        borderRadius: '6px',
                                        boxShadow: 'var(--shadow-md)',
                                        zIndex: 10,
                                        pointerEvents: 'none',
                                        minWidth: '150px',
                                        transition: 'transform 0.1s ease-out, left 0.1s ease-out, top 0.1s ease-out',
                                        '&::after': {
                                            content: '""',
                                            position: 'absolute',
                                            bottom: '-6px',
                                            left: hoveredPoint.x < 80 ? '15%' : (hoveredPoint.x > 520 ? '85%' : '50%'),
                                            transform: 'translateX(-50%)',
                                            borderWidth: '6px 6px 0',
                                            borderStyle: 'solid',
                                            borderColor: 'var(--ink) transparent transparent',
                                            display: 'block',
                                            width: 0,
                                        }
                                    }}
                                >
                                    <Typography variant="caption" sx={{ display: 'block', fontWeight: 600, mb: 0.5, color: 'var(--text-dim)' }}>
                                        {hoveredPoint.label}
                                    </Typography>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                        <Box sx={{
                                            width: 8,
                                            height: 8,
                                            borderRadius: '2px',
                                            backgroundColor: hoveredPoint.x === growthChartData.points[growthChartData.points.length - 1].x ? 'var(--accent-gold)' : 'var(--primary)',
                                        }} />
                                        <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.8rem' }}>
                                            Total Members: {hoveredPoint.val.toLocaleString()}
                                        </Typography>
                                    </Box>
                                </Box>
                            )}
                        </Box>
                    </GlassCard>
                </Grid>

                {/* Distribution Chart */}
                <Grid item xs={12} lg={4}>
                    <GlassCard sx={{ minHeight: 330, display: 'flex', flexDirection: 'column' }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                            📊 Member Distribution
                        </Typography>
                        
                        <Box sx={{ flexGrow: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', height: 180 }}>
                            {/* SVG Donut */}
                            <svg width="150" height="150" viewBox="0 0 100 100" style={{ transform: 'rotate(-90deg)' }}>
                                {/* Background circle backing */}
                                <circle 
                                    cx="50" cy="50" r="35" fill="none" stroke="var(--border-light)" strokeWidth="12" opacity="0.1"
                                />
                                {/* Active Segment */}
                                <circle 
                                    cx="50" cy="50" r="35" fill="none" stroke="var(--primary)" strokeWidth="12" 
                                    strokeDasharray={`${donutData.activeDash} ${donutCircumference}`}
                                    strokeDashoffset={donutData.activeOffset}
                                />
                                {/* New Segment */}
                                <circle 
                                    cx="50" cy="50" r="35" fill="none" stroke="var(--accent-gold)" strokeWidth="12" 
                                    strokeDasharray={`${donutData.newDash} ${donutCircumference}`}
                                    strokeDashoffset={donutData.newOffset}
                                />
                                {/* Inactive Segment */}
                                <circle 
                                    cx="50" cy="50" r="35" fill="none" stroke="#B42318" strokeWidth="12" 
                                    strokeDasharray={`${donutData.inactiveDash} ${donutCircumference}`}
                                    strokeDashoffset={donutData.inactiveOffset}
                                />
                            </svg>
                            {/* Centered label */}
                            <Box sx={{
                                position: 'absolute', display: 'flex', flexDirection: 'column',
                                alignItems: 'center', justifyContent: 'center'
                            }}>
                                <Typography variant="h5" sx={{ fontWeight: 600, color: 'var(--text-main)', lineHeight: 1 }}>
                                    {stats.total}
                                </Typography>
                                <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontSize: '0.68rem', fontWeight: 600 }}>
                                    MEMBERS
                                </Typography>
                            </Box>
                        </Box>
                        
                        {/* Legend */}
                        <Stack direction="row" justifyContent="space-around" sx={{ mt: 2 }}>
                            <Box sx={{ textAlign: 'center' }}>
                                <Badge color="primary">Active ({donutData.active}%)</Badge>
                            </Box>
                            <Box sx={{ textAlign: 'center' }}>
                                <Badge color="accent">New ({donutData.new}%)</Badge>
                            </Box>
                            <Box sx={{ textAlign: 'center' }}>
                                <Badge color="secondary" sx={{ bgcolor: 'rgba(239,68,68,0.1)', color: '#B42318' }}>
                                    Inactive ({donutData.inactive}%)
                                </Badge>
                            </Box>
                        </Stack>
                    </GlassCard>
                </Grid>
            </Grid>

            {/* Membership Table */}
            <GlassCard sx={{ p: 0, overflow: 'hidden', mb: 4 }}>
                <Box sx={{ px: 3, py: 2.5, borderBottom: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography variant="h6" sx={{ fontWeight: 600 }}>📋 Club Members List</Typography>
                </Box>
                <TableContainer>
                    <Table>
                        <TableHead sx={{ bgcolor: 'var(--bg-page)' }}>
                            <TableRow>
                                <TableCell sx={{ fontWeight: 600, color: 'var(--text-main)' }}>Name</TableCell>
                                <TableCell sx={{ fontWeight: 600, color: 'var(--text-main)' }}>Join Date</TableCell>
                                <TableCell sx={{ fontWeight: 600, color: 'var(--text-main)' }}>Status</TableCell>
                                <TableCell sx={{ fontWeight: 600, color: 'var(--text-main)' }}>Participation Score</TableCell>
                                <TableCell sx={{ fontWeight: 600, color: 'var(--text-main)', textAlign: 'right' }}>Actions</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {filteredMembers.map((member) => (
                                <TableRow key={member.id} hover sx={{ '&:last-child td, &:last-child th': { border: 0 } }}>
                                    <TableCell sx={{ fontWeight: 600 }}>{member.name}</TableCell>
                                    <TableCell>
                                        {new Date(member.joinDate).toLocaleDateString('en-US', { 
                                            year: 'numeric', month: 'short', day: 'numeric' 
                                        })}
                                    </TableCell>
                                    <TableCell>
                                        <Badge color={member.status === 'Active' ? 'secondary' : (member.status === 'New' ? 'accent' : 'primary')}>
                                            {member.status}
                                        </Badge>
                                    </TableCell>
                                    <TableCell sx={{ fontWeight: 600, color: 'var(--accent-text)' }}>{member.score}</TableCell>
                                    <TableCell sx={{ textAlign: 'right' }}>
                                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                                            <Button
                                                variant="contained" size="small" startIcon={<Email />}
                                                onClick={() => handleSendMessage(member)}
                                                sx={{
                                                    textTransform: 'none', bgcolor: 'var(--primary)',
                                                    borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600,
                                                    '&:hover': { bgcolor: 'var(--primary-light)' }
                                                }}
                                            >
                                                Message
                                            </Button>
                                            <Button
                                                variant="outlined" size="small" startIcon={<AccountCircle />}
                                                onClick={() => handleOpenProfile(member)}
                                                sx={{
                                                    textTransform: 'none', borderColor: 'var(--border-light)',
                                                    color: 'var(--text-secondary)', borderRadius: '6px', fontSize: '0.75rem',
                                                    fontWeight: 600, '&:hover': { bgcolor: 'var(--bg-page)', borderColor: 'var(--text-dim)' }
                                                }}
                                            >
                                                Profile
                                            </Button>
                                        </Stack>
                                    </TableCell>
                                </TableRow>
                            ))}
                            {filteredMembers.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={5} sx={{ textAlign: 'center', py: 4, color: 'var(--text-dim)' }}>
                                        No members found matching your search.
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </TableContainer>
            </GlassCard>

            {/* Profile Details Dialog (Modal) */}
            <Dialog
                open={isProfileOpen}
                onClose={() => setIsProfileOpen(false)}
                maxWidth="sm"
                fullWidth
                PaperProps={{
                    sx: { borderRadius: '12px', overflow: 'hidden' }
                }}
            >
                {selectedMember && (
                    <>
                        {/* Header banner */}
                        <Box sx={{
                            background: 'linear-gradient(90deg, var(--primary) 0%, var(--primary-light) 100%)',
                            color: 'white', px: 3, py: 4, textAlign: 'center', position: 'relative'
                        }}>
                            <IconButton 
                                onClick={() => setIsProfileOpen(false)}
                                sx={{ position: 'absolute', top: 10, right: 10, color: 'white' }}
                            >
                                <Close />
                            </IconButton>
                            
                            <Box sx={{
                                width: 80, height: 80, borderRadius: '50%', border: '3px solid white',
                                bgcolor: 'var(--bg-card)', color: 'var(--accent-text)', display: 'flex',
                                alignItems: 'center', justifyContent: 'center', fontSize: '1.8rem',
                                fontWeight: 600, mx: 'auto', mb: 1.5, boxShadow: 'var(--shadow-sm)'
                            }}>
                                {selectedMember.avatar}
                            </Box>
                            <Typography variant="h5" sx={{ fontWeight: 600, mb: 0.5 }}>
                                {selectedMember.name}
                            </Typography>
                            <Typography variant="body2" sx={{ opacity: 0.9, fontWeight: 500, letterSpacing: '0.5px', textTransform: 'uppercase', fontSize: '0.75rem' }}>
                                {selectedMember.status} Member
                            </Typography>
                        </Box>

                        {/* Details grid list */}
                        <DialogContent sx={{ p: 3 }}>
                            {[
                                { label: 'Joined Date', value: new Date(selectedMember.joinDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) },
                                { label: 'Department', value: selectedMember.department },
                                { label: 'Personal Email', value: selectedMember.personalEmail },
                                { label: 'College Email', value: selectedMember.collegeEmail },
                                { label: 'Phone Number', value: selectedMember.phone },
                                { label: 'Student ID', value: selectedMember.studentId },
                                { label: 'Year of Study', value: selectedMember.year },
                                { label: 'Interests', value: selectedMember.interests },
                            ].map((item, idx) => (
                                <Box key={idx} sx={{
                                    display: 'flex', py: 1.5, 
                                    borderBottom: idx === 7 ? 'none' : '1px solid var(--border-card)',
                                    alignItems: 'center'
                                }}>
                                    <Typography variant="body2" sx={{ fontWeight: 600, width: 140, color: 'var(--text-main)' }}>
                                        {item.label}:
                                    </Typography>
                                    <Typography variant="body2" sx={{ color: 'var(--text-secondary)', flex: 1 }}>
                                        {item.value}
                                    </Typography>
                                </Box>
                            ))}
                        </DialogContent>

                        <DialogActions sx={{ p: 2.5, borderTop: '1px solid var(--border-card)', gap: 1 }}>
                            <Button 
                                onClick={() => setIsProfileOpen(false)}
                                sx={{ textTransform: 'none', color: 'var(--text-dim)', fontWeight: 600 }}
                            >
                                Close
                            </Button>
                            <Button 
                                onClick={() => {
                                    setIsBadgeDialogOpen(true);
                                }}
                                variant="outlined"
                                sx={{ textTransform: 'none', borderColor: 'var(--primary)', color: 'var(--accent-text)', '&:hover': { borderColor: 'var(--primary-dark)', bgcolor: 'rgba(139, 21, 37, 0.04)' }, fontWeight: 600 }}
                            >
                                Award Badge
                            </Button>
                            <GradientButton 
                                onClick={() => {
                                    setIsProfileOpen(false);
                                    handleSendMessage(selectedMember);
                                }}
                            >
                                Message Member
                            </GradientButton>
                        </DialogActions>
                    </>
                )}
            </Dialog>

            {/* Award Badge Dialog */}
            <Dialog
                open={isBadgeDialogOpen}
                onClose={() => setIsBadgeDialogOpen(false)}
                maxWidth="xs"
                fullWidth
                PaperProps={{
                    sx: { borderRadius: '12px' }
                }}
            >
                <DialogTitle sx={{ fontWeight: 600 }}>Award Badge</DialogTitle>
                <DialogContent>
                    <Typography variant="body2" sx={{ color: 'var(--text-secondary)', mb: 3 }}>
                        Select a badge to issue to **{selectedMember?.name}** on behalf of **{activeClub?.name}**.
                    </Typography>

                    {badgeSuccessMessage ? (
                        <Alert severity="success" sx={{ mb: 2 }}>{badgeSuccessMessage}</Alert>
                    ) : (
                        <TextField
                            select
                            fullWidth
                            label="Select Badge"
                            value={selectedBadgeId}
                            onChange={(e) => setSelectedBadgeId(e.target.value)}
                            margin="normal"
                        >
                            {badgesList.map((badge) => (
                                <MenuItem key={badge.badgeId} value={badge.badgeId}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                        <img src={badge.iconUrl} alt={badge.name} style={{ width: 24, height: 24, borderRadius: '4px' }} />
                                        <Box>
                                            <Typography variant="body2" sx={{ fontWeight: 650 }}>{badge.name}</Typography>
                                            <Typography variant="caption" sx={{ color: 'var(--text-dim)' }}>{badge.description}</Typography>
                                        </Box>
                                    </Box>
                                </MenuItem>
                            ))}
                        </TextField>
                    )}
                </DialogContent>
                <DialogActions sx={{ p: 2.5 }}>
                    <Button 
                        onClick={() => setIsBadgeDialogOpen(false)}
                        sx={{ textTransform: 'none', color: 'var(--text-dim)', fontWeight: 600 }}
                        disabled={awardingBadge}
                    >
                        Cancel
                    </Button>
                    <GradientButton
                        onClick={handleAwardBadge}
                        disabled={!selectedBadgeId || awardingBadge || !!badgeSuccessMessage}
                    >
                        {awardingBadge ? 'Awarding...' : 'Confirm Award'}
                    </GradientButton>
                </DialogActions>
            </Dialog>
        </Box>
    );
};
