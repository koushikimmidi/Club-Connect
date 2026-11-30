import React, { useEffect, useState } from 'react';
import { Box, Typography, Button, TextField, Alert, Grid, Chip } from '@mui/material';
import { AccountTree, Add, Groups, ArrowForward } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { GlassCard } from '../shared/DesignSystem';
import { Club } from '../../types';
import { subClubManager } from '../../services/subClubManager';
import { membershipService } from '../../services/membershipService';
import { catalogService } from '../../services/catalogService';

import { PageLoader } from '../shared/PageLoader';
interface Props {
    club: Club;
    userId: string;
    canManage: boolean;
    color: string;
}

/** Sub-clubs for niche activities. Parent-club officers create them; anyone can join. */
export const SubClubsTab: React.FC<Props> = ({ club, userId, canManage, color }) => {
    const navigate = useNavigate();
    const [subClubs, setSubClubs] = useState<Club[]>([]);
    const [loading, setLoading] = useState(true);
    const [showForm, setShowForm] = useState(false);
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [busy, setBusy] = useState(false);
    const [joining, setJoining] = useState<string | null>(null);
    const [error, setError] = useState('');

    const load = async () => {
        setLoading(true);
        try {
            setSubClubs(await subClubManager.getSubClubs(club.clubId));
        } catch (e) {
            console.error('Failed to load sub-clubs:', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [club.clubId]);

    const handleCreate = async () => {
        setBusy(true);
        setError('');
        try {
            await subClubManager.createSubClub(name, description, club.clubId, userId);
            catalogService.invalidate();
            setName('');
            setDescription('');
            setShowForm(false);
            await load();
        } catch (e: any) {
            setError(e?.message || 'Could not create sub-club.');
        } finally {
            setBusy(false);
        }
    };

    const handleJoin = async (sub: Club) => {
        setJoining(sub.clubId);
        setError('');
        try {
            await membershipService.joinClub(userId, sub.clubId);
            catalogService.invalidate();
            setSubClubs((prev) =>
                prev.map((c) => (c.clubId === sub.clubId ? { ...c, memberIds: [...(c.memberIds || []), userId] } : c))
            );
        } catch (e: any) {
            setError(e?.message || 'Could not join.');
        } finally {
            setJoining(null);
        }
    };

    return (
        <GlassCard sx={{ p: 4, background: 'var(--bg-card)', borderRadius: '20px', border: '1px solid var(--border-light)' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, gap: 2, flexWrap: 'wrap' }}>
                <Typography variant="h5" sx={{ fontWeight: 850, display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                    <AccountTree sx={{ color }} /> Sub-clubs
                </Typography>
                {canManage && !showForm && (
                    <Button startIcon={<Add />} onClick={() => setShowForm(true)} sx={{ textTransform: 'none', color }}>
                        New sub-club
                    </Button>
                )}
            </Box>
            <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.88rem', mb: 3 }}>
                Smaller groups inside {club.name} for focused activities. Joining is open to everyone.
            </Typography>

            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}

            {showForm && (
                <Box sx={{ p: 2.5, mb: 3, borderRadius: '14px', border: `1px dashed ${color}55`, bgcolor: `${color}06` }}>
                    <TextField fullWidth size="small" label="Sub-club name" value={name} onChange={(e) => setName(e.target.value)} sx={{ mb: 1.5 }} />
                    <TextField
                        fullWidth size="small" multiline minRows={2} label="What will this group do?"
                        value={description} onChange={(e) => setDescription(e.target.value)} sx={{ mb: 1.5 }}
                    />
                    <Box sx={{ display: 'flex', gap: 1 }}>
                        <Button
                            variant="contained" disabled={busy || !name.trim() || !description.trim()} onClick={handleCreate}
                            sx={{ textTransform: 'none', bgcolor: color, '&:hover': { bgcolor: color } }}
                        >
                            {busy ? 'Creating…' : 'Create'}
                        </Button>
                        <Button onClick={() => setShowForm(false)} sx={{ textTransform: 'none' }}>Cancel</Button>
                    </Box>
                </Box>
            )}

            {loading ? (
                <PageLoader inline minHeight={160} />
            ) : subClubs.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)', textAlign: 'center', py: 4 }}>No sub-clubs yet.</Typography>
            ) : (
                <Grid container spacing={2}>
                    {subClubs.map((sub) => {
                        const isMember = (sub.memberIds || []).includes(userId);
                        return (
                            <Grid item xs={12} sm={6} key={sub.clubId}>
                                <Box sx={{ p: 2.2, borderRadius: '14px', border: '1px solid var(--border-light)', height: '100%', display: 'flex', flexDirection: 'column', gap: 1 }}>
                                    <Typography sx={{ fontWeight: 800 }}>{sub.name}</Typography>
                                    <Typography sx={{ fontSize: '0.84rem', color: 'var(--text-secondary)', flex: 1 }}>{sub.description}</Typography>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'space-between' }}>
                                        <Chip size="small" icon={<Groups sx={{ fontSize: '1rem' }} />} label={`${(sub.memberIds || []).length} members`} />
                                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                                            {!isMember && (
                                                <Button size="small" disabled={joining === sub.clubId} onClick={() => handleJoin(sub)} sx={{ textTransform: 'none', color }}>
                                                    {joining === sub.clubId ? 'Joining…' : 'Join'}
                                                </Button>
                                            )}
                                            <Button size="small" endIcon={<ArrowForward />} onClick={() => navigate(`/clubs/${sub.clubId}`)} sx={{ textTransform: 'none' }}>
                                                Open
                                            </Button>
                                        </Box>
                                    </Box>
                                </Box>
                            </Grid>
                        );
                    })}
                </Grid>
            )}
        </GlassCard>
    );
};
