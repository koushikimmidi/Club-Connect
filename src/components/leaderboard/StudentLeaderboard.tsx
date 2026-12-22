import React, { useEffect, useState } from 'react';
import { Typography, Box, Skeleton, Button, Tabs, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Select, MenuItem, InputAdornment, Avatar, FormControl } from '@mui/material';
import { EmojiEvents as TrophyIcon, Search as SearchIcon, Groups as GroupsIcon, CalendarMonth as EventIcon, MilitaryTech as BadgeIcon } from '@mui/icons-material';
import { GlassCard, StyledInput, GradientButton } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { Club, UserRole } from '../../types';
import { useNavigate } from 'react-router-dom';
import { leaderboardService } from '../../services/leaderboardService';
import { catalogService } from '../../services/catalogService';

interface LeaderboardRowData {
    userId: string;
    name: string;
    points: number;
    badgesCount: number;
    eventsCount: number;
    rank: number;
    avatarUrl?: string;
    hideBadges?: boolean;
    hideEvents?: boolean;
}

export const StudentLeaderboard: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    
    const [activeTab, setActiveTab] = useState(0);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    
    // Data lists
    const [leaderboardData, setLeaderboardData] = useState<LeaderboardRowData[]>([]);
    const [filteredLeaderboard, setFilteredLeaderboard] = useState<LeaderboardRowData[]>([]);
    const [clubs, setClubs] = useState<Club[]>([]);
    const [myClubs, setMyClubs] = useState<Club[]>([]);
    const [selectedClubId, setSelectedClubId] = useState<string>('');
    const [clubLeaderboard, setClubLeaderboard] = useState<LeaderboardRowData[]>([]);
    const [leaderboardUpdatedAt, setLeaderboardUpdatedAt] = useState<Date | null>(null);
    const [rebuilding, setRebuilding] = useState(false);
    const isAdmin = user?.role === UserRole.ADMINISTRATOR;

    const handleRebuild = async () => {
        if (!isAdmin) return;
        if (!window.confirm('Rebuild the leaderboard now? This reads every student, badge and attendance record, so do it at most a few times a day.')) return;
        try {
            setRebuilding(true);
            await leaderboardService.rebuildLeaderboard();
            await loadLeaderboardData(true);
        } catch (e) {
            console.error('Leaderboard rebuild failed:', e);
            alert('Leaderboard rebuild failed. Check the console for details.');
        } finally {
            setRebuilding(false);
        }
    };
    
    const loadLeaderboardData = async (forceRefresh = false) => {
        try {
            setLoading(true);
            
            // 1. Precomputed leaderboard (1–3 reads; rebuilt by the Worker cron or an admin)
            const lb = await leaderboardService.getLeaderboard(forceRefresh);
            setLeaderboardUpdatedAt(lb.updatedAt);
            const sortedRows: LeaderboardRowData[] = lb.rows;

            setLeaderboardData(sortedRows);
            setFilteredLeaderboard(sortedRows);

            // 3. Fetch clubs data
            const allClubs = await catalogService.getClubs(); // cached catalog
            setClubs(allClubs || []);
            
            if (user) {
                // Filter clubs where logged in user is a member
                const memberClubs = (allClubs || []).filter(c => 
                    c.memberIds?.includes(user.userId) || c.officerIds?.includes(user.userId)
                );
                setMyClubs(memberClubs);
                
                if (memberClubs.length > 0) {
                    setSelectedClubId(memberClubs[0].clubId);
                }
            }
        } catch (error) {
            console.error('Error loading leaderboard data:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadLeaderboardData();
    }, [user]);

    // Handle global search filter
    useEffect(() => {
        if (searchTerm.trim() === '') {
            setFilteredLeaderboard(leaderboardData);
        } else {
            const filtered = leaderboardData.filter(row => 
                row.name.toLowerCase().includes(searchTerm.toLowerCase())
            );
            setFilteredLeaderboard(filtered);
        }
    }, [searchTerm, leaderboardData]);

    // Handle club selection change
    useEffect(() => {
        if (!selectedClubId) {
            setClubLeaderboard([]);
            return;
        }
        
        const club = clubs.find(c => c.clubId === selectedClubId);
        if (!club) {
            setClubLeaderboard([]);
            return;
        }
        
        // Filter student leaderboard to only members of this club
        const members = leaderboardData.filter(row => 
            club.memberIds?.includes(row.userId) || club.officerIds?.includes(row.userId)
        );
        
        // Re-sort and re-rank for this club's scope
        const sortedMembers = [...members].sort((a, b) => b.points - a.points);
        sortedMembers.forEach((row, index) => {
            row.rank = index + 1;
        });
        
        setClubLeaderboard(sortedMembers);
    }, [selectedClubId, clubs, leaderboardData]);

    const handleTabChange = (_e: React.SyntheticEvent, newValue: number) => {
        setActiveTab(newValue);
    };

    const getRankColor = (rank: number) => {
        if (rank === 1) return 'var(--accent-gold)';
        if (rank === 2) return '#a0aec0'; // Silver
        if (rank === 3) return '#cd7f32'; // Bronze
        return 'var(--text-secondary)';
    };


    return (
        <Box>
            {/* Header */}
            <Box sx={{ mb: 4 }}>
                <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <TrophyIcon sx={{ color: 'var(--accent-text)', fontSize: '2.5rem' }} /> Leaderboard
                </Typography>
                <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    Compete with other campus students and climb the ranks by attending club events and earning badges!
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                        {leaderboardUpdatedAt
                            ? `Updated ${leaderboardUpdatedAt.toLocaleString()}`
                            : 'The leaderboard appears after its first update.'}
                    </Typography>
                    {isAdmin && (
                        <Button size="small" variant="outlined" disabled={rebuilding} onClick={handleRebuild}>
                            {rebuilding ? 'Rebuilding…' : 'Rebuild now'}
                        </Button>
                    )}
                </Box>
            </Box>

            {/* Tabs */}
            <Box sx={{ borderBottom: 1, borderColor: 'var(--border-light)', mb: 4 }}>
                <Tabs 
                    value={activeTab} 
                    onChange={handleTabChange}
                    sx={{
                        '& .MuiTabs-indicator': {
                            backgroundColor: 'var(--primary)',
                        },
                        '& .MuiTab-root': {
                            textTransform: 'none',
                            fontWeight: 600,
                            fontSize: '0.95rem',
                            color: 'var(--text-muted)',
                            '&.Mui-selected': {
                                color: 'var(--accent-text)',
                            }
                        }
                    }}
                >
                    <Tab label="All Campus" />
                    <Tab label="My Clubs" />
                </Tabs>
            </Box>

            {/* Tab content 1: All Campus */}
            {activeTab === 0 && (
                <Box>
                    <Box sx={{ mb: 3, display: 'flex', justifyContent: 'flex-end' }}>
                        <StyledInput
                            placeholder="Search students..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            sx={{ minWidth: 260 }}
                            InputProps={{
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <SearchIcon sx={{ color: 'var(--text-muted)', fontSize: '1.1rem' }} />
                                    </InputAdornment>
                                ),
                            }}
                        />
                    </Box>
                    
                    <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
                        {loading ? (
                            <Box sx={{ p: 3 }}>
                                {[1, 2, 3].map(i => <Skeleton key={i} height={50} sx={{ mb: 1, borderRadius: 1 }} />)}
                            </Box>
                        ) : filteredLeaderboard.length > 0 ? (
                            <TableContainer>
                                <Table>
                                    <TableHead sx={{ bgcolor: 'rgba(163, 19, 63,0.04)' }}>
                                        <TableRow>
                                            <TableCell align="center" sx={{ fontWeight: 600, width: 80 }}>Rank</TableCell>
                                            <TableCell sx={{ fontWeight: 600 }}>Student</TableCell>
                                            <TableCell align="center" sx={{ fontWeight: 600 }}>Points</TableCell>
                                            <TableCell align="center" sx={{ fontWeight: 600 }}>Badges</TableCell>
                                            <TableCell align="center" sx={{ fontWeight: 600 }}>Events</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {filteredLeaderboard.map((row) => (
                                            <TableRow 
                                                key={row.userId}
                                                sx={{ 
                                                    '&:hover': { bgcolor: 'var(--bg-page)' },
                                                    transition: 'background 0.2s ease',
                                                    ...(row.userId === user?.userId && {
                                                        bgcolor: 'rgba(245,165,36,0.06)',
                                                        borderLeft: '4px solid var(--accent-gold)'
                                                    })
                                                }}
                                            >
                                                <TableCell align="center">
                                                    <Box sx={{ 
                                                        display: 'inline-flex',
                                                        width: 30, height: 30,
                                                        borderRadius: '50%',
                                                        alignItems: 'center', justifyContent: 'center',
                                                        fontWeight: 600,
                                                        color: getRankColor(row.rank),
                                                        ...(row.rank <= 3 && {
                                                            bgcolor: `${getRankColor(row.rank)}18`,
                                                        })
                                                    }}>
                                                        {row.rank}
                                                    </Box>
                                                </TableCell>
                                                <TableCell>
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                                        <Avatar src={row.avatarUrl} sx={{ width: 32, height: 32, bgcolor: 'var(--primary)', fontSize: '0.85rem' }}>
                                                            {row.name[0]}
                                                        </Avatar>
                                                        <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>
                                                            {row.name} {row.userId === user?.userId && "(You)"}
                                                        </Typography>
                                                    </Box>
                                                </TableCell>
                                                <TableCell align="center" sx={{ fontWeight: 600, color: 'var(--text-main)' }}>
                                                    {row.points}
                                                </TableCell>
                                                <TableCell align="center">
                                                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'var(--stat-badges)' }}>
                                                        <BadgeIcon sx={{ fontSize: '1.05rem' }} />
                                                        <span style={{ fontWeight: 600 }}>{row.hideBadges && row.userId !== user?.userId ? 'Hidden' : row.badgesCount}</span>
                                                    </Box>
                                                </TableCell>
                                                <TableCell align="center">
                                                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'var(--stat-events)' }}>
                                                        <EventIcon sx={{ fontSize: '1.05rem' }} />
                                                        <span style={{ fontWeight: 600 }}>{row.hideEvents && row.userId !== user?.userId ? 'Hidden' : row.eventsCount}</span>
                                                    </Box>
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        ) : (
                            <Box sx={{ textAlign: 'center', py: 8 }}>
                                <TrophyIcon sx={{ fontSize: '3.5rem', color: 'var(--text-dim)', mb: 2 }} />
                                <Typography sx={{ color: 'var(--text-muted)' }}>No entries found.</Typography>
                            </Box>
                        )}
                    </GlassCard>
                </Box>
            )}

            {/* Tab content 2: My Clubs */}
            {activeTab === 1 && (
                <Box>
                    {myClubs.length > 0 ? (
                        <Box>
                            <Box sx={{ mb: 4, display: 'flex', justifyContent: 'flex-start', alignItems: 'center', gap: 2 }}>
                                <Typography sx={{ fontWeight: 600, fontSize: '0.95rem' }}>Filter by Club:</Typography>
                                <FormControl sx={{ minWidth: 200 }}>
                                    <Select
                                        value={selectedClubId}
                                        onChange={(e) => setSelectedClubId(e.target.value)}
                                        size="small"
                                        sx={{ 
                                            borderRadius: '8px', 
                                            bgcolor: 'var(--bg-card)',
                                            '& fieldset': { borderColor: 'var(--border-light)' }
                                        }}
                                    >
                                        {myClubs.map(c => (
                                            <MenuItem key={c.clubId} value={c.clubId}>{c.name}</MenuItem>
                                        ))}
                                    </Select>
                                </FormControl>
                            </Box>

                            <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
                                {clubLeaderboard.length > 0 ? (
                                    <TableContainer>
                                        <Table>
                                            <TableHead sx={{ bgcolor: 'rgba(163, 19, 63,0.04)' }}>
                                                <TableRow>
                                                    <TableCell align="center" sx={{ fontWeight: 600, width: 80 }}>Rank</TableCell>
                                                    <TableCell sx={{ fontWeight: 600 }}>Student</TableCell>
                                                    <TableCell align="center" sx={{ fontWeight: 600 }}>Points</TableCell>
                                                    <TableCell align="center" sx={{ fontWeight: 600 }}>Badges</TableCell>
                                                    <TableCell align="center" sx={{ fontWeight: 600 }}>Events</TableCell>
                                                </TableRow>
                                            </TableHead>
                                            <TableBody>
                                                {clubLeaderboard.map((row) => (
                                                    <TableRow 
                                                        key={row.userId}
                                                        sx={{ 
                                                            '&:hover': { bgcolor: 'var(--bg-page)' },
                                                            transition: 'background 0.2s ease',
                                                            ...(row.userId === user?.userId && {
                                                                bgcolor: 'rgba(245,165,36,0.06)',
                                                                borderLeft: '4px solid var(--accent-gold)'
                                                            })
                                                        }}
                                                    >
                                                        <TableCell align="center">
                                                            <Box sx={{ 
                                                                display: 'inline-flex',
                                                                width: 30, height: 30,
                                                                borderRadius: '50%',
                                                                alignItems: 'center', justifyContent: 'center',
                                                                fontWeight: 600,
                                                                color: getRankColor(row.rank),
                                                                ...(row.rank <= 3 && {
                                                                    bgcolor: `${getRankColor(row.rank)}18`,
                                                                })
                                                            }}>
                                                                {row.rank}
                                                            </Box>
                                                        </TableCell>
                                                        <TableCell>
                                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                                                <Avatar src={row.avatarUrl} sx={{ width: 32, height: 32, bgcolor: 'var(--primary)', fontSize: '0.85rem' }}>
                                                                    {row.name[0]}
                                                                </Avatar>
                                                                <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>
                                                                    {row.name} {row.userId === user?.userId && "(You)"}
                                                                </Typography>
                                                            </Box>
                                                        </TableCell>
                                                        <TableCell align="center" sx={{ fontWeight: 600 }}>
                                                            {row.points}
                                                        </TableCell>
                                                        <TableCell align="center">
                                                            <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'var(--stat-badges)' }}>
                                                                <BadgeIcon sx={{ fontSize: '1.05rem' }} />
                                                                <span style={{ fontWeight: 600 }}>{row.hideBadges && row.userId !== user?.userId ? 'Hidden' : row.badgesCount}</span>
                                                            </Box>
                                                        </TableCell>
                                                        <TableCell align="center">
                                                            <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: 'var(--stat-events)' }}>
                                                                <EventIcon sx={{ fontSize: '1.05rem' }} />
                                                                <span style={{ fontWeight: 600 }}>{row.hideEvents && row.userId !== user?.userId ? 'Hidden' : row.eventsCount}</span>
                                                            </Box>
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </TableContainer>
                                ) : (
                                    <Box sx={{ textAlign: 'center', py: 8 }}>
                                        <TrophyIcon sx={{ fontSize: '3.5rem', color: 'var(--text-dim)', mb: 2 }} />
                                        <Typography sx={{ color: 'var(--text-muted)' }}>No members found in this club.</Typography>
                                    </Box>
                                )}
                            </GlassCard>
                        </Box>
                    ) : (
                        <Box sx={{ 
                            textAlign: 'center', 
                            py: 8, 
                            px: 4, 
                            border: '1px dashed var(--border-light)', 
                            borderRadius: '12px',
                            background: 'var(--bg-card)',
                            backdropFilter: 'blur(10px)'
                        }}>
                            <GroupsIcon sx={{ fontSize: '4rem', color: 'var(--text-dim)', mb: 2 }} />
                            <Typography variant="h6" sx={{ fontWeight: 600, color: 'var(--text-main)', mb: 1 }}>
                                No Clubs Joined
                            </Typography>
                            <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.88rem', mb: 3, maxWidth: 450, mx: 'auto' }}>
                                Join clubs to see club-specific leaderboards and compete directly with your peers!
                            </Typography>
                            <GradientButton onClick={() => navigate('/clubs')}>
                                Browse Clubs
                            </GradientButton>
                        </Box>
                    )}
                </Box>
            )}

        </Box>
    );
};
