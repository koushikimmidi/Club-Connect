import React, { useEffect, useMemo, useState } from 'react';
import { Box, Typography, Grid, Button, Alert, Skeleton, TextField, Chip, Tooltip as MuiTooltip } from '@mui/material';
import { Refresh, AutoAwesome, Download, Insights } from '@mui/icons-material';
import {
    ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { GlassCard } from '../shared/DesignSystem';
import { AnalyticsSummary, getAnalyticsSummary, getWeeklyDigest, runAdminJob } from '../../services/adminConsoleService';
import { aiService } from '../../services/aiService';
import { isWorkerConfigured } from '../../services/workerClient';
import { downloadCsv, downloadPdfTable } from '../../utils/exportUtils';

// Reference palette (validated): single-series blue, blue sequential ramp, recessive axes.
const SERIES = '#2a78d6';
const GRID = '#e1e0d9';
const AXIS = '#898781';
const RAMP = ['#f3f7fd', '#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95', '#0d366b'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const axisProps = { tick: { fill: AXIS, fontSize: 11 }, axisLine: { stroke: '#c3c2b7' }, tickLine: false };
const tooltipStyle = { contentStyle: { borderRadius: 8, border: '1px solid #e1e0d9', fontSize: 12 }, cursor: { fill: 'rgba(42,120,214,0.06)' } };

const ChartCard: React.FC<{ title: string; subtitle?: string; children: React.ReactNode; height?: number }> = ({ title, subtitle, children, height = 220 }) => (
    <GlassCard sx={{ p: 2.5, height: '100%' }}>
        <Typography sx={{ fontWeight: 750, fontSize: '0.95rem' }}>{title}</Typography>
        {subtitle && <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mb: 1 }}>{subtitle}</Typography>}
        <Box sx={{ height, mt: subtitle ? 0 : 1 }}>{children}</Box>
    </GlassCard>
);

const Stat: React.FC<{ label: string; value: string | number; hint?: string }> = ({ label, value, hint }) => (
    <GlassCard sx={{ p: 2, height: '100%' }}>
        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>{label}</Typography>
        <Typography sx={{ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1.2 }}>{value}</Typography>
        {hint && <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{hint}</Typography>}
    </GlassCard>
);

/** Category label on one line, truncated (Recharts would otherwise wrap and overlap). */
const SingleLineTick: React.FC<any> = ({ x, y, payload }) => {
    const v = String(payload?.value ?? '');
    return (
        <text x={x} y={y} dy={4} textAnchor="end" fill={AXIS} fontSize={11}>
            <title>{v}</title>
            {v.length > 17 ? v.slice(0, 16) + '…' : v}
        </text>
    );
};

const SimpleBar: React.FC<{ data: any[]; x: string; y: string; horizontal?: boolean; unit?: string }> = ({ data, x, y, horizontal, unit }) => (
    <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 4, right: 12, bottom: 4, left: horizontal ? 8 : -12 }} barCategoryGap={horizontal ? 6 : '25%'}>
            <CartesianGrid stroke={GRID} vertical={!!horizontal} horizontal={!horizontal} />
            {horizontal ? (
                <>
                    <XAxis type="number" {...axisProps} allowDecimals={false} unit={unit} />
                    <YAxis type="category" dataKey={x} {...axisProps} width={120} interval={0} tick={<SingleLineTick />} />
                </>
            ) : (
                <>
                    <XAxis dataKey={x} {...axisProps} interval="preserveStartEnd" />
                    <YAxis {...axisProps} allowDecimals={false} unit={unit} />
                </>
            )}
            <Tooltip {...tooltipStyle} />
            <Bar dataKey={y} fill={SERIES} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
    </ResponsiveContainer>
);

export const AnalyticsDashboard: React.FC<{ demoSummary?: AnalyticsSummary }> = ({ demoSummary }) => {
    const [summary, setSummary] = useState<AnalyticsSummary | null | undefined>(demoSummary);
    const [digest, setDigest] = useState<{ text: string; createdAt: Date | null } | null>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const [question, setQuestion] = useState('');
    const [answer, setAnswer] = useState('');
    const [asking, setAsking] = useState(false);

    const load = async () => {
        try {
            const [s, d] = await Promise.all([getAnalyticsSummary(), getWeeklyDigest().catch(() => null)]);
            setSummary(s);
            setDigest(d);
        } catch (e) {
            console.error(e);
            setSummary(null);
        }
    };
    useEffect(() => { if (!demoSummary) load(); }, []);

    const refreshNow = async () => {
        setBusy(true);
        setMsg(null);
        try {
            await runAdminJob('analytics');
            await load();
            setMsg({ ok: true, text: 'Analytics refreshed.' });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Refresh failed.' });
        } finally {
            setBusy(false);
        }
    };

    const now = Date.now();
    const derived = useMemo(() => {
        if (!summary) return null;
        const past = summary.events.filter((e) => e.end && e.end < now && e.status !== 'CANCELLED');
        const withReg = past.filter((e) => e.registered > 0);
        const showUp = withReg.length ? Math.round((withReg.reduce((a, e) => a + Math.min(e.attended, e.registered), 0) / withReg.reduce((a, e) => a + e.registered, 0)) * 100) : null;
        const rated = past.filter((e) => e.ratingAvg !== null);
        const avgRating = rated.length ? (rated.reduce((a, e) => a + (e.ratingAvg || 0), 0) / rated.length).toFixed(1) : '—';
        const fill = withReg.length ? Math.round((withReg.reduce((a, e) => a + e.registered, 0) / Math.max(1, withReg.reduce((a, e) => a + (e.capacity || e.registered), 0))) * 100) : null;

        const weeks: Record<string, number> = {};
        summary.events.forEach((e) => {
            if (!e.start) return;
            const d = new Date(e.start);
            const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
            const key = monday.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
            weeks[key] = (weeks[key] || 0) + 1;
        });
        const perWeek = Object.entries(weeks).map(([week, events]) => ({ week, events }));

        const types: Record<string, number> = {};
        past.forEach((e) => (types[e.type] = (types[e.type] || 0) + 1));
        const typeMix = Object.entries(types).map(([type, events]) => ({ type: type.charAt(0) + type.slice(1).toLowerCase(), events })).sort((a, b) => b.events - a.events);

        const topEvents = [...past].sort((a, b) => b.attended - a.attended).slice(0, 8).map((e) => ({ name: e.name, attended: e.attended }));
        const lowShow = withReg.filter((e) => e.registered >= 5).map((e) => ({ ...e, rate: Math.round((e.attended / e.registered) * 100) })).sort((a, b) => a.rate - b.rate).slice(0, 5);

        const branches = Object.entries(summary.branches || {}).map(([branch, v]) => ({ branch, students: v.students, activePct: v.students ? Math.round((v.active30 / v.students) * 100) : 0 })).sort((a, b) => b.students - a.students);
        const engagement = [
            { bucket: '0 events', students: summary.engagement?.none || 0 },
            { bucket: '1–2', students: summary.engagement?.one || 0 },
            { bucket: '3–4', students: summary.engagement?.three || 0 },
            { bucket: '5+', students: summary.engagement?.five || 0 },
        ];
        const clubs = [...summary.clubs].sort((a, b) => b.members - a.members);
        const trend = (summary.trend || []).slice(-30).map((p) => ({ ...p, day: p.date.slice(5) }));
        const heatMax = Math.max(1, ...summary.venueHeatmap.flatMap((r) => r.h));
        const ai = (summary.ai || []).map((d) => ({ day: d.date.slice(5), requests: d.total }));
        const aiByFeature: Record<string, number> = {};
        (summary.ai || []).forEach((d) => Object.entries(d.byFeature || {}).forEach(([f, n]) => (aiByFeature[f] = (aiByFeature[f] || 0) + Number(n))));
        return { past, showUp, avgRating, fill, perWeek, typeMix, topEvents, lowShow, branches, engagement, clubs, trend, heatMax, ai, aiByFeature };
    }, [summary]);

    const ask = async () => {
        if (!summary || !question.trim()) return;
        setAsking(true);
        setAnswer('');
        const compact = {
            users: summary.users,
            totals: summary.totals,
            branches: summary.branches,
            clubs: summary.clubs.map((c) => ({ name: c.name, members: c.members, weekAgo: c.membersWeekAgo })),
            events: summary.events.map((e) => ({ name: e.name, club: e.clubName, type: e.type, date: e.start ? new Date(e.start).toISOString().slice(0, 10) : '', cap: e.capacity, reg: e.registered, att: e.attended, rating: e.ratingAvg })),
            venues: summary.venues.map((v) => ({ name: v.name, util: v.utilisation })),
            engagement: summary.engagement,
            last14days: summary.trend.slice(-14),
        };
        const text = await aiService.generateText(
            `You answer questions about a university clubs platform using ONLY this JSON data (no other knowledge):\n${JSON.stringify(compact).slice(0, 7000)}\n\n` +
            `Question: ${question.trim()}\nAnswer in under 120 words. Quote the numbers you use. If the data can't answer it, say exactly what's missing.`,
            'ask-your-data'
        );
        setAnswer(text || 'AI is unavailable right now (or the daily AI limit was reached).');
        setAsking(false);
    };

    const exportEvents = (kind: 'csv' | 'pdf') => {
        if (!summary) return;
        const headers = ['Event', 'Club', 'Type', 'Date', 'Capacity', 'Registered', 'Attended', 'Show-up %', 'Rating'];
        const rows = summary.events.map((e) => [
            e.name, e.clubName, e.type, e.start ? new Date(e.start).toLocaleDateString('en-IN') : '', e.capacity, e.registered, e.attended,
            e.registered ? Math.round((e.attended / e.registered) * 100) : '', e.ratingAvg ?? '',
        ]);
        if (kind === 'csv') downloadCsv(`event_analytics_${new Date().toISOString().slice(0, 10)}`, headers, rows);
        else downloadPdfTable('Event analytics (last 60 days)', headers, rows);
    };

    if (summary === undefined) {
        return <Grid container spacing={2}>{[0, 1, 2, 3].map((i) => <Grid item xs={6} md={3} key={i}><Skeleton variant="rounded" height={90} /></Grid>)}</Grid>;
    }

    if (!summary || !derived) {
        return (
            <GlassCard sx={{ p: 4, textAlign: 'center' }}>
                <Insights sx={{ fontSize: '2.5rem', color: 'var(--text-muted)' }} />
                <Typography sx={{ fontWeight: 700, mt: 1 }}>No analytics yet</Typography>
                <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.88rem', mb: 2 }}>
                    The Worker builds analytics every night at 02:00 IST.
                </Typography>
                {isWorkerConfigured() && <Button variant="contained" disabled={busy} onClick={refreshNow}>{busy ? 'Building…' : 'Build analytics now'}</Button>}
                {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mt: 2 }}>{msg.text}</Alert>}
            </GlassCard>
        );
    }

    const s = summary;
    const updated = (s.updatedAt as any)?.toDate?.() as Date | undefined;

    return (
        <Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Updated {updated ? updated.toLocaleString('en-IN') : '—'} · numbers refresh nightly
                </Typography>
                <Box sx={{ display: 'flex', gap: 1 }}>
                    <Button size="small" startIcon={<Download />} onClick={() => exportEvents('csv')} sx={{ textTransform: 'none' }}>CSV</Button>
                    <Button size="small" startIcon={<Download />} onClick={() => exportEvents('pdf')} sx={{ textTransform: 'none' }}>PDF</Button>
                    {isWorkerConfigured() && (
                        <Button size="small" variant="outlined" startIcon={<Refresh />} disabled={busy} onClick={refreshNow} sx={{ textTransform: 'none' }}>
                            {busy ? 'Refreshing…' : 'Refresh now'}
                        </Button>
                    )}
                </Box>
            </Box>
            {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}

            {/* KPIs */}
            <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={6} md={2}><Stat label="Students" value={s.users.students.toLocaleString('en-IN')} hint={`${s.users.officers} officers`} /></Grid>
                <Grid item xs={6} md={2}><Stat label="Active today" value={s.users.dau} hint={`${s.users.wau} this week · ${s.users.mau} this month`} /></Grid>
                <Grid item xs={6} md={2}><Stat label="Events (60 days)" value={derived.past.length} hint={`${s.totals.events} all time`} /></Grid>
                <Grid item xs={6} md={2}><Stat label="Check-ins" value={s.totals.attendance.toLocaleString('en-IN')} hint={`${s.totals.rsvps.toLocaleString('en-IN')} RSVPs`} /></Grid>
                <Grid item xs={6} md={2}><Stat label="Show-up rate" value={derived.showUp !== null ? `${derived.showUp}%` : '—'} hint={derived.fill !== null ? `Seats filled ${derived.fill}%` : 'Checked in ÷ registered'} /></Grid>
                <Grid item xs={6} md={2}><Stat label="Avg rating" value={derived.avgRating} hint={`${s.totals.feedback} feedback responses`} /></Grid>
            </Grid>

            {/* Digest + Ask */}
            <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} md={6}>
                    <GlassCard sx={{ p: 2.5, height: '100%' }}>
                        <Typography sx={{ fontWeight: 750, display: 'flex', alignItems: 'center', gap: 1 }}><AutoAwesome sx={{ color: SERIES }} /> Weekly digest</Typography>
                        {digest?.text ? (
                            <>
                                <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{digest.createdAt?.toLocaleDateString('en-IN')}</Typography>
                                <Typography component="div" sx={{ whiteSpace: 'pre-wrap', fontSize: '0.86rem', mt: 1, maxHeight: 260, overflow: 'auto' }}>{digest.text.replace(/\*\*/g, '')}</Typography>
                            </>
                        ) : (
                            <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mt: 1 }}>Arrives every Monday morning.</Typography>
                        )}
                        {isWorkerConfigured() && (
                            <Button size="small" sx={{ mt: 1, textTransform: 'none' }} disabled={busy} onClick={async () => {
                                setBusy(true);
                                try { await runAdminJob('digest'); await load(); } catch (e: any) { setMsg({ ok: false, text: e?.message || 'Digest failed' }); } finally { setBusy(false); }
                            }}>Generate now</Button>
                        )}
                    </GlassCard>
                </Grid>
                <Grid item xs={12} md={6}>
                    <GlassCard sx={{ p: 2.5, height: '100%' }}>
                        <Typography sx={{ fontWeight: 750, display: 'flex', alignItems: 'center', gap: 1 }}><Insights sx={{ color: SERIES }} /> Ask your data</Typography>
                        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', my: 1 }}>
                            {['Which clubs are growing fastest?', 'Which events had poor turnout?', 'Which branch is least engaged?'].map((q) => (
                                <Chip key={q} size="small" label={q} onClick={() => setQuestion(q)} />
                            ))}
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1 }}>
                            <TextField fullWidth size="small" placeholder="Ask a question about campus activity" value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask()} />
                            <Button variant="contained" disabled={asking || !question.trim() || !aiService.isAvailable()} onClick={ask}>{asking ? '…' : 'Ask'}</Button>
                        </Box>
                        {!aiService.isAvailable() && <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mt: 1 }}>Needs the Worker (AI) to be configured.</Typography>}
                        {answer && <Typography sx={{ whiteSpace: 'pre-wrap', fontSize: '0.86rem', mt: 1.5 }}>{answer.replace(/\*\*/g, '')}</Typography>}
                    </GlassCard>
                </Grid>
            </Grid>

            {/* Activity */}
            <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} md={6}>
                    <ChartCard title="Daily active users" subtitle="Signed in within the last 24 hours, last 30 days">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={derived.trend} margin={{ top: 4, right: 12, bottom: 4, left: -12 }}>
                                <CartesianGrid stroke={GRID} vertical={false} />
                                <XAxis dataKey="day" {...axisProps} interval="preserveStartEnd" />
                                <YAxis {...axisProps} allowDecimals={false} />
                                <Tooltip {...tooltipStyle} cursor={{ stroke: AXIS, strokeDasharray: '3 3' }} />
                                <Line type="monotone" dataKey="dau" name="Active users" stroke={SERIES} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                            </LineChart>
                        </ResponsiveContainer>
                    </ChartCard>
                </Grid>
                <Grid item xs={12} md={6}>
                    <ChartCard title="Daily check-ins" subtitle="Event attendance recorded per day">
                        <SimpleBar data={derived.trend} x="day" y="attendance" />
                    </ChartCard>
                </Grid>
            </Grid>

            {/* Events */}
            <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} md={4}>
                    <ChartCard title="Events per week"><SimpleBar data={derived.perWeek} x="week" y="events" /></ChartCard>
                </Grid>
                <Grid item xs={12} md={4}>
                    <ChartCard title="Top events by attendance" subtitle="Last 60 days"><SimpleBar data={derived.topEvents} x="name" y="attended" horizontal /></ChartCard>
                </Grid>
                <Grid item xs={12} md={4}>
                    <ChartCard title="Event types held" subtitle="Last 60 days"><SimpleBar data={derived.typeMix} x="type" y="events" horizontal /></ChartCard>
                </Grid>
            </Grid>

            {derived.lowShow.length > 0 && (
                <GlassCard sx={{ p: 2.5, mb: 2 }}>
                    <Typography sx={{ fontWeight: 750, mb: 1 }}>Lowest show-up rates</Typography>
                    {derived.lowShow.map((e) => (
                        <Box key={e.eventId} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.6, borderBottom: '1px solid var(--border-light)' }}>
                            <Typography sx={{ fontSize: '0.85rem' }}>{e.name} <span style={{ color: 'var(--text-muted)' }}>· {e.clubName}</span></Typography>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 700 }}>{e.rate}% <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>({e.attended}/{e.registered})</span></Typography>
                        </Box>
                    ))}
                </GlassCard>
            )}

            {/* Students */}
            <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} md={6}>
                    <ChartCard title="Participation" subtitle="Students by number of events attended (all time)"><SimpleBar data={derived.engagement} x="bucket" y="students" /></ChartCard>
                </Grid>
                <Grid item xs={12} md={6}>
                    <ChartCard title="Students by branch" subtitle="Hover for share active in the last 30 days">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={derived.branches} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 8 }} barCategoryGap={6}>
                                <CartesianGrid stroke={GRID} horizontal={false} />
                                <XAxis type="number" {...axisProps} allowDecimals={false} />
                                <YAxis type="category" dataKey="branch" {...axisProps} width={110} />
                                <Tooltip {...tooltipStyle} formatter={(v: any, _n: any, p: any) => [`${v} students · ${p.payload.activePct}% active`, 'Students']} />
                                <Bar dataKey="students" fill={SERIES} radius={[0, 4, 4, 0]} maxBarSize={22} />
                            </BarChart>
                        </ResponsiveContainer>
                    </ChartCard>
                </Grid>
            </Grid>

            {/* Clubs + venues */}
            <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={12} md={6}>
                    <GlassCard sx={{ p: 2.5, height: '100%' }}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 750 }}>Clubs</Typography>
                            <Button size="small" startIcon={<Download />} sx={{ textTransform: 'none' }} onClick={() => downloadCsv('clubs', ['Club', 'Category', 'Members', 'Change vs last week'], derived.clubs.map((c) => [c.name, c.category, c.members, c.membersWeekAgo === null ? '' : c.members - c.membersWeekAgo]))}>CSV</Button>
                        </Box>
                        <Box sx={{ maxHeight: 260, overflow: 'auto', mt: 1 }}>
                            {derived.clubs.map((c, i) => {
                                const delta = c.membersWeekAgo === null ? null : c.members - c.membersWeekAgo;
                                return (
                                    <Box key={c.clubId} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.6, borderBottom: '1px solid var(--border-light)' }}>
                                        <Typography sx={{ width: 22, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{i + 1}</Typography>
                                        <Typography sx={{ flex: 1, fontSize: '0.85rem' }}>{c.name}{c.isSubClub ? ' (sub-club)' : ''}</Typography>
                                        <Typography sx={{ fontSize: '0.85rem', fontWeight: 700 }}>{c.members}</Typography>
                                        <Typography sx={{ width: 48, textAlign: 'right', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                            {delta === null ? '' : delta > 0 ? `▲ ${delta}` : delta < 0 ? `▼ ${-delta}` : '–'}
                                        </Typography>
                                    </Box>
                                );
                            })}
                        </Box>
                    </GlassCard>
                </Grid>
                <Grid item xs={12} md={6}>
                    <ChartCard title="Venue utilisation" subtitle="Approved bookings, last 30 days (12 bookable hours/day)">
                        <SimpleBar data={s.venues} x="name" y="utilisation" horizontal unit="%" />
                    </ChartCard>
                </Grid>
            </Grid>

            <Grid container spacing={2}>
                <Grid item xs={12} md={7}>
                    <GlassCard sx={{ p: 2.5 }}>
                        <Typography sx={{ fontWeight: 750 }}>Busiest venue hours</Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mb: 1 }}>Booked hours by weekday and time (IST), last 30 days</Typography>
                        <Box sx={{ overflowX: 'auto' }}>
                            <Box sx={{ display: 'grid', gridTemplateColumns: '36px repeat(16, minmax(18px, 1fr))', gap: '2px', minWidth: 420 }}>
                                <span />
                                {Array.from({ length: 16 }, (_, i) => i + 7).map((h) => (
                                    <Typography key={h} sx={{ fontSize: '0.62rem', color: AXIS, textAlign: 'center' }}>{h}</Typography>
                                ))}
                                {s.venueHeatmap.map((row, d) => (
                                    <React.Fragment key={d}>
                                        <Typography sx={{ fontSize: '0.7rem', color: AXIS }}>{DAYS[d]}</Typography>
                                        {row.h.slice(7, 23).map((v, i) => {
                                            const step = v === 0 ? 0 : Math.min(RAMP.length - 1, 1 + Math.floor((v / derived.heatMax) * (RAMP.length - 2)));
                                            return (
                                                <MuiTooltip key={i} title={`${DAYS[d]} ${i + 7}:00 · ${v} booked hour${v === 1 ? '' : 's'}`}>
                                                    <Box sx={{ height: 18, borderRadius: '3px', bgcolor: RAMP[step] }} />
                                                </MuiTooltip>
                                            );
                                        })}
                                    </React.Fragment>
                                ))}
                            </Box>
                        </Box>
                    </GlassCard>
                </Grid>
                <Grid item xs={12} md={5}>
                    <ChartCard title="AI requests" subtitle={`Last 7 days · ${Object.entries(derived.aiByFeature).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, n]) => `${f} ${n}`).join(', ') || 'no usage yet'}`}>
                        <SimpleBar data={derived.ai} x="day" y="requests" />
                    </ChartCard>
                </Grid>
            </Grid>
        </Box>
    );
};
