import React, { useEffect, useState } from 'react';
import { usePendingVenues } from '../../hooks/usePendingVenues';
import { Box, Typography, Chip, Skeleton, Grid } from '@mui/material';
import { AutoAwesome, CalendarMonth, Place } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { GlassCard } from '../shared/DesignSystem';
import { User } from '../../types';
import { catalogService } from '../../services/catalogService';
import { eventRecommendationEngine, EventRecommendation } from '../../services/eventRecommendationEngine';
import { venueLabel } from '../../utils/eventUtils';

/**
 * "Recommended for you": ranks upcoming events from the cached catalog using the student's
 * clubs, branch and interests. Costs no extra database reads.
 */
export const RecommendedEvents: React.FC<{ user: User; excludeEventIds?: string[] }> = ({ user, excludeEventIds = [] }) => {
    const navigate = useNavigate();
    usePendingVenues();
    const [recs, setRecs] = useState<EventRecommendation[] | null>(null);
    const excludeKey = excludeEventIds.join(',');

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const { clubs, events } = await catalogService.getCatalog();
                const myClubIds = new Set(
                    clubs.filter((c) => (c.memberIds || []).includes(user.userId) || (c.officerIds || []).includes(user.userId)).map((c) => c.clubId)
                );
                (user.joinedClubs || []).forEach((id) => myClubIds.add(id));
                const list = eventRecommendationEngine.rankEvents(user, events, myClubIds, 6, new Set(excludeEventIds));
                if (!cancelled) setRecs(list);
            } catch (e) {
                console.error('Failed to build recommendations:', e);
                if (!cancelled) setRecs([]);
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user.userId, excludeKey]);

    if (recs && recs.length === 0) return null;

    return (
        <GlassCard sx={{ p: 3, mb: 3 }}>
            <Typography variant="h6" sx={{ fontWeight: 600, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                <AutoAwesome sx={{ color: 'var(--accent-text)' }} /> Recommended for you
            </Typography>
            <Grid container spacing={2}>
                {(recs ?? Array.from({ length: 3 })).map((rec: any, i: number) => (
                    <Grid item xs={12} sm={6} md={4} key={rec?.event?.eventId || i}>
                        {!rec ? (
                            <Skeleton variant="rounded" height={110} />
                        ) : (
                            <Box
                                onClick={() => navigate(`/events/${rec.event.eventId}`)}
                                sx={{
                                    p: 2, borderRadius: '14px', border: '1px solid var(--border-light)', cursor: 'pointer', height: '100%',
                                    display: 'flex', flexDirection: 'column', gap: 0.8, '&:hover': { borderColor: 'var(--primary)' },
                                }}
                            >
                                <Typography sx={{ fontWeight: 750, fontSize: '0.92rem', lineHeight: 1.3 }}>{rec.event.name}</Typography>
                                <Typography sx={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                    <CalendarMonth sx={{ fontSize: '0.9rem' }} />
                                    {rec.event.startTime?.toDate?.().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                                </Typography>
                                {rec.event.pitch && (
                                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>{rec.event.pitch}</Typography>
                                )}
                                {venueLabel(rec.event, '') && (
                                    <Typography sx={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                        <Place sx={{ fontSize: '0.9rem' }} /> {venueLabel(rec.event)}
                                    </Typography>
                                )}
                                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 'auto' }}>
                                    {rec.reason.slice(0, 2).map((r: string) => (
                                        <Chip key={r} size="small" label={r.length > 32 ? r.slice(0, 30) + '…' : r} sx={{ fontSize: '0.68rem' }} />
                                    ))}
                                </Box>
                            </Box>
                        )}
                    </Grid>
                ))}
            </Grid>
        </GlassCard>
    );
};
