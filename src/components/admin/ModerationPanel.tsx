import React, { useEffect, useState } from 'react';
import { Box, Typography, Button, Chip, Alert } from '@mui/material';
import { Flag, Delete, DoneAll, Refresh } from '@mui/icons-material';
import { GlassCard } from '../shared/DesignSystem';
import { moderationService, Report } from '../../services/moderationService';
import { userRepository } from '../../repositories/userRepository';
import { User } from '../../types';
import { useAuth } from '../../context/AuthContext';

import { PageLoader } from '../shared/PageLoader';
const typeLabel: Record<string, string> = {
    MESSAGE: 'Direct message',
    FORUM_THREAD: 'Discussion topic',
    FORUM_REPLY: 'Discussion reply',
    USER: 'User',
};

/** Admin moderation queue: reported messages and posts. */
export const ModerationPanel: React.FC = () => {
    const { user } = useAuth();
    const [reports, setReports] = useState<Report[]>([]);
    const [people, setPeople] = useState<Record<string, User>>({});
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState('');

    const name = (id: string) => {
        const u = people[id];
        return u ? `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || u.email : id.slice(0, 8);
    };

    const load = async () => {
        setLoading(true);
        try {
            const list = await moderationService.getOpenReports();
            setReports(list);
            const users = await userRepository.getUsersByIds(list.flatMap((r) => [r.reporterId, r.targetUserId]));
            const map: Record<string, User> = {};
            users.forEach((u) => (map[u.userId] = u));
            setPeople(map);
        } catch (e) {
            console.error(e);
            setError('Could not load reports.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load();
    }, []);

    const act = async (r: Report, remove: boolean) => {
        if (!user) return;
        setBusy(r.reportId);
        try {
            if (remove) await moderationService.removeContent(r, user.userId);
            else await moderationService.dismiss(r, user.userId);
            setReports((prev) => prev.filter((x) => x.reportId !== r.reportId));
        } catch (e: any) {
            setError(e?.message || 'Action failed.');
        } finally {
            setBusy(null);
        }
    };

    return (
        <GlassCard sx={{ p: 3 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography variant="h6" sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Flag sx={{ color: '#dc2626' }} /> Reported content
                    {reports.length > 0 && <Chip size="small" color="error" label={reports.length} />}
                </Typography>
                <Button size="small" startIcon={<Refresh />} onClick={load} sx={{ textTransform: 'none' }}>Refresh</Button>
            </Box>
            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
            {loading ? (
                <PageLoader inline minHeight={160} />
            ) : reports.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)' }}>Nothing to review. 🎉</Typography>
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    {reports.map((r) => (
                        <Box key={r.reportId} sx={{ p: 2, borderRadius: '12px', border: '1px solid var(--border-light)' }}>
                            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
                                <Chip size="small" label={typeLabel[r.targetType] || r.targetType} />
                                <Chip size="small" color="error" variant="outlined" label={r.reason} />
                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                                    {r.createdAt?.toDate?.().toLocaleString()}
                                </Typography>
                            </Box>
                            {r.snippet && (
                                <Typography sx={{ fontSize: '0.9rem', p: 1.2, borderRadius: '8px', bgcolor: 'rgba(220,38,38,0.05)', mb: 1, whiteSpace: 'pre-wrap' }}>
                                    “{r.snippet}”
                                </Typography>
                            )}
                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-secondary)', mb: 1 }}>
                                Posted by <strong>{name(r.targetUserId)}</strong> · reported by {name(r.reporterId)}
                            </Typography>
                            <Box sx={{ display: 'flex', gap: 1 }}>
                                <Button size="small" variant="contained" color="error" startIcon={<Delete />} disabled={busy === r.reportId} onClick={() => act(r, true)} sx={{ textTransform: 'none' }}>
                                    Remove content
                                </Button>
                                <Button size="small" variant="outlined" startIcon={<DoneAll />} disabled={busy === r.reportId} onClick={() => act(r, false)} sx={{ textTransform: 'none' }}>
                                    Dismiss
                                </Button>
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}
        </GlassCard>
    );
};
