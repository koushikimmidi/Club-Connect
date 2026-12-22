import React, { useEffect, useState } from 'react';
import { Box, Typography, TextField, Button, Grid, FormControlLabel, Switch, Alert } from '@mui/material';
import { Settings, Save } from '@mui/icons-material';
import { GlassCard } from '../shared/DesignSystem';
import { AppConfig, DEFAULT_CONFIG, getAppConfig, saveAppConfig } from '../../services/adminConsoleService';

import { PageLoader } from '../shared/PageLoader';
/** Admin settings stored in config/app (read by the security rules and the Worker). */
export const SettingsPanel: React.FC = () => {
    const [cfg, setCfg] = useState<AppConfig | null>(null);
    const [domains, setDomains] = useState('');
    const [saving, setSaving] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

    useEffect(() => {
        getAppConfig()
            .then((c) => { setCfg(c); setDomains(c.allowedEmailDomains.join(', ')); })
            .catch(() => setCfg(DEFAULT_CONFIG));
    }, []);

    if (!cfg) return <PageLoader inline minHeight={160} />;

    const setLimit = (key: keyof AppConfig['aiLimits'], v: string) => setCfg({ ...cfg, aiLimits: { ...cfg.aiLimits, [key]: Math.max(0, Number(v) || 0) } });
    const setFeature = (key: keyof AppConfig['features'], v: boolean) => setCfg({ ...cfg, features: { ...cfg.features, [key]: v } });

    const save = async () => {
        const list = domains.split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
        if (list.some((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))) {
            setMsg({ ok: false, text: 'Email domains look wrong. Use e.g. youruniversity.edu' });
            return;
        }
        setSaving(true);
        try {
            await saveAppConfig({ ...cfg, allowedEmailDomains: list });
            setMsg({ ok: true, text: 'Settings saved. AI limits apply within 5 minutes; sign-up restriction applies immediately.' });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not save.' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <GlassCard sx={{ p: 3 }}>
            <Typography sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}><Settings sx={{ color: 'var(--accent-text)' }} /> Settings</Typography>
            {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}

            <Typography sx={{ fontWeight: 600, mb: 1 }}>Sign-up</Typography>
            <TextField fullWidth label="Allowed college email domains" placeholder="youruniversity.edu, students.youruniversity.edu" value={domains} onChange={(e) => setDomains(e.target.value)}
                helperText="New accounts must use one of these. Leave empty to allow any email (not recommended for launch)." sx={{ mb: 3 }} />

            <Typography sx={{ fontWeight: 600, mb: 1 }}>AI requests per person per day</Typography>
            <Grid container spacing={2} sx={{ mb: 1 }}>
                <Grid item xs={6} sm={3}><TextField fullWidth type="number" label="Students" value={cfg.aiLimits.STUDENT ?? ''} onChange={(e) => setLimit('STUDENT', e.target.value)} /></Grid>
                <Grid item xs={6} sm={3}><TextField fullWidth type="number" label="Officers" value={cfg.aiLimits.CLUB_OFFICER ?? ''} onChange={(e) => setLimit('CLUB_OFFICER', e.target.value)} /></Grid>
                <Grid item xs={6} sm={3}><TextField fullWidth type="number" label="Admins" value={cfg.aiLimits.ADMINISTRATOR ?? ''} onChange={(e) => setLimit('ADMINISTRATOR', e.target.value)} /></Grid>
                <Grid item xs={6} sm={3}><TextField fullWidth type="number" label="Campus total" value={cfg.aiLimits.global ?? ''} onChange={(e) => setLimit('global', e.target.value)} /></Grid>
            </Grid>
            <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mb: 3 }}>
                Keep the campus total about 10% below your Gemini free-tier daily cap (see Google AI Studio → rate limits).
            </Typography>

            <Typography sx={{ fontWeight: 600, mb: 1 }}>Features</Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', mb: 3 }}>
                <FormControlLabel control={<Switch checked={cfg.features.ai} onChange={(e) => setFeature('ai', e.target.checked)} />} label="AI features for students and officers" />
                <FormControlLabel control={<Switch checked={cfg.features.selfCheckIn} onChange={(e) => setFeature('selfCheckIn', e.target.checked)} />} label="Student self check-in (rotating QR)" />
                <FormControlLabel control={<Switch checked={cfg.features.emailReminders} onChange={(e) => setFeature('emailReminders', e.target.checked)} />} label="Email reminders and certificate emails" />
            </Box>

            <Typography sx={{ fontWeight: 600, mb: 1 }}>Academic term</Typography>
            <Grid container spacing={2} sx={{ mb: 3 }}>
                <Grid item xs={12} sm={4}><TextField fullWidth label="Name" placeholder="Odd semester 2026" value={cfg.term.name} onChange={(e) => setCfg({ ...cfg, term: { ...cfg.term, name: e.target.value } })} /></Grid>
                <Grid item xs={6} sm={4}><TextField fullWidth type="date" label="Starts" InputLabelProps={{ shrink: true }} value={cfg.term.start} onChange={(e) => setCfg({ ...cfg, term: { ...cfg.term, start: e.target.value } })} /></Grid>
                <Grid item xs={6} sm={4}><TextField fullWidth type="date" label="Ends" InputLabelProps={{ shrink: true }} value={cfg.term.end} onChange={(e) => setCfg({ ...cfg, term: { ...cfg.term, end: e.target.value } })} /></Grid>
            </Grid>

            <Button variant="contained" startIcon={<Save />} disabled={saving} onClick={save} sx={{ textTransform: 'none' }}>{saving ? 'Saving…' : 'Save settings'}</Button>
        </GlassCard>
    );
};
