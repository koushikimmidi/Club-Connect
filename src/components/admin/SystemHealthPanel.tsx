import React, { useEffect, useState } from 'react';
import { Box, Typography, Grid, LinearProgress, Alert, Button, CircularProgress } from '@mui/material';
import { MonitorHeart, Refresh, CheckCircle, Warning, Error as ErrorIcon } from '@mui/icons-material';
import { GlassCard } from '../shared/DesignSystem';
import { getFreeTierUsage, runAdminJob } from '../../services/adminConsoleService';
import { isWorkerConfigured } from '../../services/workerClient';
import { ClientError, getRecentErrors } from '../../services/errorReporter';

const Gauge: React.FC<{ label: string; used: number | null; limit: number; note?: string }> = ({ label, used, limit, note }) => {
    const pct = used === null ? 0 : Math.min(100, Math.round((used / limit) * 100));
    const level = used === null ? 'unknown' : pct >= 85 ? 'critical' : pct >= 60 ? 'warning' : 'good';
    const Icon = level === 'critical' ? ErrorIcon : level === 'warning' ? Warning : CheckCircle;
    const color = level === 'critical' ? '#B42318' : level === 'warning' ? '#c98500' : '#0ca30c';
    return (
        <GlassCard sx={{ p: 2.5, height: '100%' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{label}</Typography>
                {used !== null && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color }}>
                        <Icon fontSize="small" />
                        <Typography sx={{ fontSize: '0.75rem', fontWeight: 600 }}>{level === 'good' ? 'OK' : level === 'warning' ? 'Watch' : 'Near limit'}</Typography>
                    </Box>
                )}
            </Box>
            <Typography sx={{ fontSize: '1.5rem', fontWeight: 600, mt: 0.5 }}>
                {used === null ? '—' : used.toLocaleString('en-IN')} <span style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-muted)' }}>/ {limit.toLocaleString('en-IN')}</span>
            </Typography>
            <LinearProgress variant="determinate" value={pct} sx={{ height: 8, borderRadius: 4, mt: 1, '& .MuiLinearProgress-bar': { bgcolor: used === null ? '#c3c2b7' : '#2a78d6' } }} />
            {note && <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)', mt: 0.8 }}>{note}</Typography>}
        </GlassCard>
    );
};

const ago = (ms: number | null) => {
    if (!ms) return 'never';
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

const RecentErrors: React.FC = () => {
    const [errors, setErrors] = useState<ClientError[] | null>(null);
    useEffect(() => { getRecentErrors().then(setErrors).catch(() => setErrors([])); }, []);
    return (
        <GlassCard sx={{ p: 2.5, mb: 2 }}>
            <Typography sx={{ fontWeight: 600, mb: 1 }}>Recent app errors</Typography>
            {errors === null ? <CircularProgress size={20} /> : errors.length === 0 ? (
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No errors reported. 🎉</Typography>
            ) : errors.map((e) => (
                <Box key={e.id} sx={{ py: 0.8, borderBottom: '1px solid var(--border-light)' }}>
                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, wordBreak: 'break-word' }}>{e.message}</Typography>
                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {e.createdAt?.toDate?.().toLocaleString('en-IN')} · {e.url} · {e.context} · {/Mobile|Android|iPhone/.test(e.userAgent) ? 'phone' : 'desktop'}
                    </Typography>
                </Box>
            ))}
        </GlassCard>
    );
};

/** Free-tier health: today's usage against every free limit, plus job freshness. */
export const SystemHealthPanel: React.FC = () => {
    const [data, setData] = useState<any>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [jobMsg, setJobMsg] = useState('');

    const load = async () => {
        setLoading(true);
        setError('');
        try {
            setData(await getFreeTierUsage());
        } catch (e: any) {
            setError(e?.message || 'Could not load usage.');
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => { if (isWorkerConfigured()) load(); }, []);

    const run = async (job: 'nightly' | 'analytics' | 'catalog' | 'tick') => {
        setJobMsg(`Running ${job}…`);
        try {
            const r = await runAdminJob(job);
            setJobMsg(`${job} finished: ${JSON.stringify(r).slice(0, 160)}`);
            load();
        } catch (e: any) {
            setJobMsg(`${job} failed: ${e?.message || e}`);
        }
    };

    if (!isWorkerConfigured()) {
        return (
            <Box>
                <Alert severity="info" sx={{ mb: 2 }}>Usage gauges need the Cloudflare Worker (set VITE_WORKER_URL).</Alert>
                <RecentErrors />
            </Box>
        );
    }

    const u = data?.usage;
    return (
        <Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}><MonitorHeart sx={{ color: 'var(--accent-text)' }} /> Free-tier health</Typography>
                <Button size="small" startIcon={loading ? <CircularProgress size={14} /> : <Refresh />} disabled={loading} onClick={load} sx={{ textTransform: 'none' }}>Refresh</Button>
            </Box>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {u?.firestore?.error && (
                <Alert severity="warning" sx={{ mb: 2 }}>
                    Firestore usage isn't readable yet. In Google Cloud IAM, give the Worker's service account the free <strong>Monitoring Viewer</strong> role.
                </Alert>
            )}
            <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} sm={6} md={4}><Gauge label="Firestore reads today" used={u?.firestore?.reads ?? null} limit={50000} note="Resets ~1:30 pm IST" /></Grid>
                <Grid item xs={12} sm={6} md={4}><Gauge label="Firestore writes today" used={u?.firestore?.writes ?? null} limit={20000} /></Grid>
                <Grid item xs={12} sm={6} md={4}><Gauge label="Firestore deletes today" used={u?.firestore?.deletes ?? null} limit={20000} /></Grid>
                <Grid item xs={12} sm={6} md={4}><Gauge label="AI requests today" used={u?.ai?.today ?? null} limit={data?.limits?.aiGlobal || 450} note="Campus cap (Settings)" /></Grid>
                <Grid item xs={12} sm={6} md={4}><Gauge label="Emails today" used={u?.email?.today ?? null} limit={data?.limits?.email || 280} note="Brevo free: 300/day" /></Grid>
                <Grid item xs={12} sm={6} md={4}>
                    <GlassCard sx={{ p: 2.5, height: '100%' }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', mb: 1 }}>Scheduled jobs</Typography>
                        <Typography sx={{ fontSize: '0.82rem' }}>Analytics: {ago(u?.jobs?.analyticsUpdatedAt ?? null)}</Typography>
                        <Typography sx={{ fontSize: '0.82rem' }}>Leaderboard & badges: {ago(u?.jobs?.leaderboardUpdatedAt ?? null)}</Typography>
                        <Typography sx={{ fontSize: '0.82rem' }}>Last push batch: {ago(u?.jobs?.lastPushAt ?? null)}</Typography>
                    </GlassCard>
                </Grid>
            </Grid>
            <RecentErrors />
            <GlassCard sx={{ p: 2.5 }}>
                <Typography sx={{ fontWeight: 600, mb: 1 }}>Run a job now</Typography>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    <Button size="small" variant="outlined" onClick={() => run('catalog')} sx={{ textTransform: 'none' }}>Refresh catalog</Button>
                    <Button size="small" variant="outlined" onClick={() => run('tick')} sx={{ textTransform: 'none' }}>Send reminders & pushes</Button>
                    <Button size="small" variant="outlined" onClick={() => run('nightly')} sx={{ textTransform: 'none' }}>Badges & leaderboard</Button>
                    <Button size="small" variant="outlined" onClick={() => run('analytics')} sx={{ textTransform: 'none' }}>Analytics</Button>
                </Box>
                {jobMsg && <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 1, wordBreak: 'break-all' }}>{jobMsg}</Typography>}
            </GlassCard>
        </Box>
    );
};
