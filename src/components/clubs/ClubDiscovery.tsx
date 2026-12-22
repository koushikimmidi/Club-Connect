import { catalogService } from '../../services/catalogService';
import React, { useEffect, useState } from 'react';
import { Grid, Typography, Box, InputAdornment, Skeleton, Avatar, Button } from '@mui/material';
import { Search, Groups as GroupsIcon } from '@mui/icons-material';
import { GlassCard, StyledInput, Badge, GradientButton } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { Club } from '../../types';
import { membershipService } from '../../services/membershipService';
import { useNavigate } from 'react-router-dom';
import { CLUB_CATEGORIES, normalizeClubCategory } from '../../utils/clubCategories';
import { clubLogo } from '../../utils/eventUtils';

const CATEGORY_COLORS: Record<string, string> = {
    tech: '#A3133F', technology: '#A3133F', technical: '#A3133F', sports: '#2F7A52', cultural: '#A3133F',
    academic: '#B07A12', social: '#D5587A', arts: '#B07A12', dance: '#E891A8', default: '#A3133F',
};

const CATEGORIES = ['All', ...CLUB_CATEGORIES];
// Older clubs may use other spellings ("Tech", "Culture"...); compare on the standard names.
const normCategory = (c: string) => (c === 'All' ? 'all' : normalizeClubCategory(c).toLowerCase());

export const ClubDiscovery: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();

    const [clubs, setClubs] = useState<Club[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('All');
    const [loading, setLoading] = useState(true);
    const [joiningIds, setJoiningIds] = useState<Record<string, boolean>>({});

    useEffect(() => {
        const fetchClubs = async () => {
            try {
                setLoading(true);
                const allClubs = await catalogService.getClubs(); // cached catalog
                setClubs(allClubs || []);
            } catch (error) {
                console.error('Error fetching clubs:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchClubs();
    }, [user]);

    const handleJoinClub = async (clubId: string, e: React.MouseEvent) => {
        e.stopPropagation(); // Prevent card navigation
        if (!user) {
            navigate('/login');
            return;
        }

        setJoiningIds(prev => ({ ...prev, [clubId]: true }));
        try {
            await membershipService.joinClub(user.userId, clubId);
            catalogService.invalidate();
            setClubs(prevClubs => prevClubs.map(c => {
                if (c.clubId === clubId) {
                    return {
                        ...c,
                        memberIds: [...(c.memberIds || []), user.userId],
                        membersCount: (c.membersCount || 0) + 1
                    };
                }
                return c;
            }));
        } catch (error: any) {
            console.error('Error joining club:', error);
            alert(error.message || 'Failed to join club. Please try again.');
        } finally {
            setJoiningIds(prev => ({ ...prev, [clubId]: false }));
        }
    };

    const getMembershipStatus = (club: Club) => {
        if (!user || !club) return 'NONE';
        if (club.officerIds?.includes(user.userId)) return 'OFFICER';
        if (club.memberIds?.includes(user.userId)) return 'MEMBER';
        return 'NONE';
    };

    const getCategoryColor = (cat?: string) => {
        const key = (cat || '').toLowerCase();
        return CATEGORY_COLORS[key] || CATEGORY_COLORS.default;
    };

    const filteredClubs = clubs.filter(club => {
        if (!club) return false;
        const name = club.name || '';
        const description = club.description || '';
        const category = club.category || '';

        const matchesSearch = name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            description.toLowerCase().includes(searchTerm.toLowerCase());
        
        const matchesCategory = selectedCategory === 'All' || 
            normCategory(category) === normCategory(selectedCategory);
            
        return matchesSearch && matchesCategory;
    });

    return (
        <Box>
            {/* Header */}
            <Box sx={{ mb: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 2 }}>
                <Box>
                    <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <GroupsIcon sx={{ color: 'var(--accent-text)', fontSize: '2.5rem' }} /> Explore Clubs
                    </Typography>
                    <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        Discover interest groups, join campus communities, and participate in active events.
                    </Typography>
                </Box>
                <StyledInput
                    placeholder="Search clubs by name or description..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    sx={{ minWidth: 280 }}
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                <Search sx={{ color: 'var(--text-muted)', fontSize: '1.1rem' }} />
                            </InputAdornment>
                        ),
                    }}
                />
            </Box>

            {/* Category Chips */}
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 4 }}>
                {CATEGORIES.map((cat) => {
                    const active = selectedCategory.toLowerCase() === cat.toLowerCase();
                    return (
                        <Box
                            key={cat}
                            onClick={() => setSelectedCategory(cat)}
                            sx={{
                                px: 2.5,
                                py: 1,
                                borderRadius: '20px',
                                fontSize: '0.85rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                transition: 'all 0.2s ease',
                                border: '1px solid',
                                borderColor: active ? 'var(--primary)' : 'var(--border-light)',
                                bgcolor: active ? 'var(--primary)' : 'var(--bg-card)',
                                color: active ? 'white' : 'var(--text-secondary)',
                                '&:hover': {
                                    borderColor: 'var(--primary)',
                                    bgcolor: active ? 'var(--primary)' : 'rgba(163, 19, 63,0.05)',
                                    color: active ? 'white' : 'var(--primary)'
                                }
                            }}
                        >
                            {cat}
                        </Box>
                    );
                })}
            </Box>

            {/* Clubs Grid */}
            <Grid container spacing={3}>
                {loading ? (
                    [1, 2, 3, 4, 5, 6].map(i => (
                        <Grid item xs={12} sm={6} md={4} key={i}>
                            <Skeleton variant="rectangular" height={260} sx={{ borderRadius: '12px' }} />
                        </Grid>
                    ))
                ) : filteredClubs.length > 0 ? (
                    filteredClubs.map((club) => {
                        const color = getCategoryColor(club.category);
                        const status = getMembershipStatus(club);
                        const isJoining = joiningIds[club.clubId];

                        return (
                            <Grid item xs={12} sm={6} md={4} key={club.clubId}>
                                <GlassCard 
                                    onClick={() => navigate(`/clubs/${club.clubId}`)}
                                    sx={{ 
                                        height: '100%', 
                                        display: 'flex', 
                                        flexDirection: 'column', 
                                        p: 0, 
                                        overflow: 'hidden',
                                        cursor: 'pointer',
                                        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                        '&:hover': {
                                            transform: 'translateY(-6px)',
                                            boxShadow: '0 12px 24px rgba(163, 19, 63,0.12)',
                                            borderColor: 'rgba(163, 19, 63,0.25)',
                                            '& .club-avatar': {
                                                transform: 'scale(1.08)',
                                                boxShadow: `0 6px 12px ${color}40`
                                            }
                                        }
                                    }}
                                >
                                    {/* Top banner image or color accent */}
                                    {club.showcase?.bannerUrl ? (
                                        <Box sx={{ height: 80, overflow: 'hidden', position: 'relative' }}>
                                            <img src={club.showcase.bannerUrl} alt={club.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                            <Box sx={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,0.5), transparent)' }} />
                                        </Box>
                                    ) : (
                                        <Box sx={{
                                            height: 8,
                                            background: `linear-gradient(90deg, ${color} 0%, ${color}99 100%)`,
                                        }} />
                                    )}

                                    {/* Card Content */}
                                    <Box sx={{ p: 3, flexGrow: 1 }}>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
                                            <Avatar
                                                src={clubLogo(club)}
                                                alt={`${club.name} logo`}
                                                className="club-avatar"
                                                sx={{
                                                    width: 48, height: 48,
                                                    background: `${color}18`,
                                                    color,
                                                    fontWeight: 600, fontSize: '1.2rem',
                                                    border: `1px solid ${color}30`,
                                                    ':root[data-theme="dark"] &': { color: 'var(--ink)' },
                                                    transition: 'all 0.3s ease'
                                                }}
                                            >
                                                {(club.name || '?')[0]}
                                            </Avatar>
                                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                                <Typography noWrap sx={{ fontWeight: 600, fontSize: '1rem', color: 'var(--text-main)' }}>
                                                    {club.name || 'Unnamed Club'}
                                                </Typography>
                                                <Badge color="primary">{club.category || 'Uncategorized'}</Badge>
                                            </Box>
                                        </Box>

                                        {club.showcase?.tagline && (
                                            <Typography noWrap sx={{ color: 'var(--accent-text)', fontStyle: 'italic', fontSize: '0.78rem', fontWeight: 600, mb: 1 }}>
                                                "{club.showcase.tagline}"
                                            </Typography>
                                        )}

                                        <Typography sx={{
                                            color: 'var(--text-secondary)', fontSize: '0.83rem', lineHeight: 1.55,
                                            display: '-webkit-box', WebkitLineClamp: 3,
                                            WebkitBoxOrient: 'vertical', overflow: 'hidden', mb: 2,
                                            height: '3.88em'
                                        }}>
                                            {club.description || 'No description provided.'}
                                        </Typography>

                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                                            <GroupsIcon sx={{ fontSize: '1rem' }} />
                                            <span>{club.memberIds?.length || 0} member{(club.memberIds?.length || 0) !== 1 ? 's' : ''}</span>
                                        </Box>
                                    </Box>

                                    {/* Action Buttons */}
                                    <Box sx={{ px: 3, pb: 3, display: 'flex', gap: 1.5 }}>
                                        <Button
                                            variant="outlined"
                                            size="small"
                                            sx={{
                                                flex: 1,
                                                textTransform: 'none',
                                                borderColor: 'var(--border-light)',
                                                color: 'var(--text-secondary)',
                                                borderRadius: '8px',
                                                fontWeight: 600,
                                                '&:hover': {
                                                    bgcolor: 'var(--bg-page)',
                                                    borderColor: 'var(--text-dim)'
                                                }
                                            }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                navigate(`/clubs/${club.clubId}`);
                                            }}
                                        >
                                            Showcase
                                        </Button>

                                        {status === 'NONE' && (
                                            <GradientButton 
                                                sx={{ flex: 1.5 }}
                                                onClick={(e) => handleJoinClub(club.clubId, e)}
                                                disabled={isJoining}
                                            >
                                                {isJoining ? 'Joining...' : 'Join Club'}
                                            </GradientButton>
                                        )}
                                        {(status === 'MEMBER' || status === 'OFFICER') && (
                                            <Button 
                                                disabled 
                                                sx={{ 
                                                    flex: 1.5,
                                                    bgcolor: 'rgba(5, 150, 105, 0.08) !important', 
                                                    color: '#2F7A52 !important',
                                                    border: '1px solid rgba(5, 150, 105, 0.25)',
                                                    borderRadius: '8px',
                                                    fontWeight: 600,
                                                    fontSize: '0.85rem',
                                                    textTransform: 'none'
                                                }}
                                            >
                                                Joined
                                            </Button>
                                        )}
                                    </Box>
                                </GlassCard>
                            </Grid>
                        );
                    })
                ) : (
                    <Grid item xs={12}>
                        <Box sx={{ textAlign: 'center', py: 10 }}>
                            <GroupsIcon sx={{ fontSize: '3.5rem', color: 'var(--text-dim)', mb: 2 }} />
                            <Typography sx={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                                No clubs found matching the search or category filters.
                            </Typography>
                        </Box>
                    </Grid>
                )}
            </Grid>
        </Box>
    );
};
