import React, { useEffect, useState } from 'react';
import {
    Box, Typography, TextField, Button, Grid, Select, MenuItem, FormControlLabel, Switch, Alert, Chip, IconButton, Tooltip,
} from '@mui/material';
import { Campaign, Delete, Send, Schedule } from '@mui/icons-material';
import { Timestamp } from 'firebase/firestore';
import { GlassCard } from '../shared/DesignSystem';
import { AIWriteButton } from '../shared/AIWriteButton';
import { Announcement, createAnnouncement, deleteAnnouncement, listAnnouncements } from '../../services/adminConsoleService';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import { isWorkerConfigured } from '../../services/workerClient';

/**
 * Campus-wide announcements: one record everyone's dashboard shows (no per-student writes),
 * optionally pushed to phones by the Worker over the following minutes.
 */
export const CommunicationPanel: React.FC = () => {
    const { user } = useAuth();
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    const [audienceType, setAudienceType] = useState<'all' | 'role' | 'branch'>('all');
    const [audienceValue, setAudienceValue] = useState('');
    const [push, setPush] = useState(true);
    const [sendAt, setSendAt] = useState('');
    const [list, setList] = useState<Announcement[]>([]);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const load = () => listAnnouncements().then(setList).catch((e) => console.error(e));
    useEffect(() => { load(); }, []);

    const send = async () => {
        if (!user || !title.trim() || !body.trim()) return;
        if (audienceType !== 'all' && !audienceValue) {
            setMsg({ ok: false, text: 'Choose who should receive it.' });
            return;
        }
        const when = sendAt ? new Date(sendAt) : new Date();
        setBusy(true);
        try {
            await createAnnouncement({
                title: title.trim(),
                body: body.trim(),
                audience: audienceType === 'all' ? { type: 'all' } : { type: audienceType, value: audienceValue },
                push,
                sendAt: Timestamp.fromDate(when),
                createdBy: user.userId,
            }, !sendAt || when.getTime() <= Date.now());
            setTitle('');
            setBody('');
            setSendAt('');
            setMsg({
                ok: true,
                text: sendAt
                    ? `Scheduled for ${when.toLocaleString('en-IN')}.`
                    : push && !isWorkerConfigured()
                        ? 'Sent to dashboards. Phone pushes need the Worker, so they will go out once it is set up.'
                        : `Sent to dashboards${push ? '; phone pushes go out over the next few minutes' : ''}.`,
            });
            load();
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not save the announcement.' });
        } finally {
            setBusy(false);
        }
    };

    const remove = async (a: Announcement) => {
        if (!window.confirm(`Delete "${a.title}"? It will disappear from dashboards.`)) return;
        await deleteAnnouncement(a.id);
        load();
    };

    const statusChip = (a: Announcement) =>
        a.status === 'SENT' ? <Chip size="small" color="success" label={`Sent${a.pushSent ? ` · ${a.pushSent} devices checked` : ''}`} />
            : a.status === 'SENDING' ? <Chip size="small" color="info" label="Sending pushes" />
                : <Chip size="small" icon={<Schedule />} label={`Scheduled ${a.sendAt?.toDate?.().toLocaleString('en-IN') || ''}`} />;

    return (
        <Grid container spacing={2}>
            <Grid item xs={12} md={6}>
                <GlassCard sx={{ p: 2.5 }}>
                    <Typography sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}><Campaign sx={{ color: 'var(--accent-text)' }} /> New announcement</Typography>
                    {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}
                    <TextField fullWidth label="Title" value={title} onChange={(e) => setTitle(e.target.value)} sx={{ mb: 1.5 }} inputProps={{ maxLength: 100 }} />
                    <TextField fullWidth multiline minRows={4} label="Message" value={body} onChange={(e) => setBody(e.target.value)} inputProps={{ maxLength: 1000 }} />
                    <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <AIWriteButton
                            feature="announcement"
                            label={body.trim() ? 'Polish with AI' : 'Draft with AI'}
                            buildPrompt={() => title.trim() || body.trim()
                                ? `Write a clear, friendly campus-wide announcement for university students. Title: "${title}". ${body ? `Draft to improve (keep every fact): "${body}".` : ''} Under 120 words, plain text, no markdown.`
                                : null}
                            onResult={setBody}
                        />
                    </Box>
                    <Grid container spacing={1.5} sx={{ mt: 0.5 }}>
                        <Grid item xs={12} sm={5}>
                            <Select fullWidth size="small" value={audienceType} onChange={(e) => { setAudienceType(e.target.value as any); setAudienceValue(''); }}>
                                <MenuItem value="all">Everyone</MenuItem>
                                <MenuItem value="role">A role</MenuItem>
                                <MenuItem value="branch">A branch</MenuItem>
                            </Select>
                        </Grid>
                        <Grid item xs={12} sm={7}>
                            {audienceType === 'role' && (
                                <Select fullWidth size="small" value={audienceValue} displayEmpty onChange={(e) => setAudienceValue(e.target.value)}>
                                    <MenuItem value="">Choose role</MenuItem>
                                    <MenuItem value={UserRole.STUDENT}>Students</MenuItem>
                                    <MenuItem value={UserRole.CLUB_OFFICER}>Club officers</MenuItem>
                                </Select>
                            )}
                            {audienceType === 'branch' && <TextField fullWidth size="small" placeholder="Branch name (exact)" value={audienceValue} onChange={(e) => setAudienceValue(e.target.value)} />}
                        </Grid>
                        <Grid item xs={12} sm={7}>
                            <TextField fullWidth size="small" type="datetime-local" label="Send later (optional)" InputLabelProps={{ shrink: true }} value={sendAt} onChange={(e) => setSendAt(e.target.value)} />
                        </Grid>
                        <Grid item xs={12} sm={5}>
                            <FormControlLabel control={<Switch checked={push} onChange={(e) => setPush(e.target.checked)} />} label="Also push to phones" />
                        </Grid>
                    </Grid>
                    <Button fullWidth variant="contained" startIcon={<Send />} disabled={busy || !title.trim() || !body.trim()} onClick={send} sx={{ mt: 2, textTransform: 'none' }}>
                        {sendAt ? 'Schedule' : 'Send'}
                    </Button>
                </GlassCard>
            </Grid>
            <Grid item xs={12} md={6}>
                <GlassCard sx={{ p: 2.5 }}>
                    <Typography sx={{ fontWeight: 600, mb: 1.5 }}>Recent announcements</Typography>
                    {list.length === 0 && <Typography sx={{ color: 'var(--text-muted)' }}>None yet.</Typography>}
                    {list.map((a) => (
                        <Box key={a.id} sx={{ py: 1.2, borderBottom: '1px solid var(--border-light)' }}>
                            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
                                <Typography sx={{ fontWeight: 600 }}>{a.title}</Typography>
                                <Tooltip title="Delete"><IconButton size="small" onClick={() => remove(a)}><Delete fontSize="small" /></IconButton></Tooltip>
                            </Box>
                            <Typography sx={{ fontSize: '0.84rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{a.body}</Typography>
                            <Box sx={{ display: 'flex', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
                                {statusChip(a)}
                                <Chip size="small" variant="outlined" label={a.audience?.type === 'all' ? 'Everyone' : `${a.audience?.type}: ${a.audience?.value}`} />
                            </Box>
                        </Box>
                    ))}
                </GlassCard>
            </Grid>
        </Grid>
    );
};
