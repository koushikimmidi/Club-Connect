import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { Download, FactCheck, RateReview } from '@mui/icons-material';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { Club, Event, User } from '../../types';
import { eventRepository } from '../../repositories/eventRepository';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { feedbackRepository } from '../../repositories/feedbackRepository';
import { userRepository } from '../../repositories/userRepository';
import { downloadCsv, downloadPdfTable } from '../../utils/exportUtils';
import { GlassCard } from '../shared/DesignSystem';

const ms = (t: any) => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() : 0);
const when = (t: any) => (ms(t) ? new Date(ms(t)).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'event';

/**
 * Reports → event-wise downloads: pick an event the club has held and download its attendance sheet or its
 * feedback (CSV for spreadsheets, PDF for printing). Data is read fresh for the chosen event only.
 */
export const EventReportDownloads: React.FC<{ clubs: Club[] }> = ({ clubs }) => {
    const [events, setEvents] = useState<Event[]>([]);
    const [eventId, setEventId] = useState('');
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const clubKey = clubs.map((c) => c.clubId).join(',');

    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const all = (await Promise.all(clubs.map((c) => eventRepository.getEventsByClub(c.clubId)))).flat();
                const held = all.filter((e) => ms(e.startTime) && ms(e.startTime) <= Date.now() && e.status !== 'CANCELLED')
                    .sort((a, b) => ms(b.startTime) - ms(a.startTime));
                if (!cancelled) { setEvents(held); setEventId((cur) => (held.some((e) => e.eventId === cur) ? cur : held[0]?.eventId || '')); }
            } catch (e) {
                console.error(e);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [clubKey]);

    const event = useMemo(() => events.find((e) => e.eventId === eventId) || null, [events, eventId]);
    const usersById = async (ids: string[]) => {
        const users = ids.length ? await userRepository.getUsersByIds(Array.from(new Set(ids))) : [];
        return new Map<string, User>(users.map((u) => [u.userId, u]));
    };
    const nameOf = (u?: User) => (u ? `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || u.email : 'Unknown student');

    const attendance = async (format: 'csv' | 'pdf') => {
        if (!event) return;
        setBusy(`att-${format}`); setMsg(null);
        try {
            const [att, regSnap] = await Promise.all([
                attendanceRepository.getAttendanceByEvent(event.eventId),
                getDocs(query(collection(db, 'eventRegistrations'), where('eventId', '==', event.eventId))),
            ]);
            const regs = regSnap.docs.map((d) => d.data() as any).filter((r) => String(r.status).toUpperCase() === 'CONFIRMED');
            const present = new Map(att.map((a: any) => [a.studentId, a]));
            const ids = [...att.map((a: any) => a.studentId), ...regs.map((r) => r.studentId)];
            const users = await usersById(ids);
            const registered = new Set(regs.map((r) => r.studentId));
            const rows = Array.from(new Set(ids)).map((id) => {
                const a: any = present.get(id);
                const u = users.get(id);
                return [nameOf(u), u?.profile?.collegeId || '', u?.email || '', registered.has(id) ? 'Yes' : 'No (walk-in)', a ? 'Present' : 'Absent', a ? when(a.timestamp) : '', a?.method === 'MANUAL' ? 'Manual' : a ? 'QR scan' : ''];
            }).sort((x, y) => String(x[4]).localeCompare(String(y[4])) * -1 || String(x[0]).localeCompare(String(y[0])));
            if (rows.length === 0) { setMsg({ ok: false, text: 'Nobody registered for or attended this event.' }); return; }
            const headers = ['Name', 'Student ID', 'Email', 'Registered', 'Status', 'Checked in at', 'Method'];
            const name = `attendance_${safe(event.name)}`;
            if (format === 'csv') downloadCsv(name, headers, rows);
            else downloadPdfTable(`Attendance: ${event.name} (${when(event.startTime)})`, headers, rows, name);
            const p = rows.filter((r) => r[4] === 'Present').length;
            setMsg({ ok: true, text: `Downloaded: ${p} present, ${rows.length - p} absent.` });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not build the attendance report.' });
        } finally {
            setBusy(null);
        }
    };

    const feedback = async (format: 'csv' | 'pdf') => {
        if (!event) return;
        setBusy(`fb-${format}`); setMsg(null);
        try {
            const form = await feedbackRepository.getFormByEvent(event.eventId);
            const responses: any[] = form ? await feedbackRepository.getResponsesByForm(form.formId) : [];
            if (responses.length === 0) { setMsg({ ok: false, text: 'No feedback has been submitted for this event yet.' }); return; }
            const users = await usersById(responses.map((r) => r.studentId));
            const rows = responses.map((r) => {
                const u = users.get(r.studentId);
                const a = r.answers || {};
                return [nameOf(u), u?.profile?.collegeId || '', r.overallRating ?? '', a.q_comments || '', a.q_recommend ? (String(a.q_recommend).toLowerCase() === 'yes' ? 'Yes' : 'No') : '', a.q_suggestions || '', when(r.submittedAt)];
            });
            const avg = (() => { const rated = responses.filter((r) => typeof r.overallRating === 'number'); return rated.length ? (rated.reduce((s, r) => s + r.overallRating, 0) / rated.length).toFixed(1) : '–'; })();
            const headers = ['Name', 'Student ID', 'Rating (1-5)', 'Comments', 'Would recommend', 'Suggestions', 'Submitted at'];
            const name = `feedback_${safe(event.name)}`;
            if (format === 'csv') downloadCsv(name, headers, rows);
            else downloadPdfTable(`Feedback: ${event.name} (average ${avg}/5, ${rows.length} responses)`, headers, rows, name);
            setMsg({ ok: true, text: `Downloaded ${rows.length} feedback response(s). Average rating ${avg}/5.` });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not build the feedback report.' });
        } finally {
            setBusy(null);
        }
    };

    const btn = (key: string, label: string, onClick: () => void) => (
        <Button size="small" variant={key.endsWith('csv') ? 'contained' : 'outlined'} startIcon={busy === key ? <CircularProgress size={14} color="inherit" /> : <Download />} disabled={!event || !!busy} onClick={onClick}>
            {label}
        </Button>
    );

    return (
        <GlassCard sx={{ p: 3, mb: 4 }}>
            <Typography variant="h6" sx={{ fontWeight: 800, mb: 0.5 }}>Event reports</Typography>
            <Typography sx={{ fontSize: '0.88rem', color: 'var(--text-muted)', mb: 2 }}>
                Choose an event your club has held, then download its attendance sheet or its feedback.
            </Typography>
            {loading ? <CircularProgress size={22} /> : events.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)' }}>No events have been held yet.</Typography>
            ) : (
                <>
                    <TextField select fullWidth label="Event" value={eventId} onChange={(e) => setEventId(e.target.value)} sx={{ mb: 2, maxWidth: 560 }}>
                        {events.map((e) => (
                            <MenuItem key={e.eventId} value={e.eventId}>
                                {e.name} · {new Date(ms(e.startTime)).toLocaleDateString([], { dateStyle: 'medium' })}{clubs.length > 1 && e.clubName ? ` · ${e.clubName}` : ''}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
                        <Box>
                            <Typography sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 0.7, mb: 1 }}><FactCheck fontSize="small" /> Attendance</Typography>
                            <Stack direction="row" spacing={1}>{btn('att-csv', 'CSV', () => attendance('csv'))}{btn('att-pdf', 'PDF', () => attendance('pdf'))}</Stack>
                        </Box>
                        <Box>
                            <Typography sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 0.7, mb: 1 }}><RateReview fontSize="small" /> Feedback</Typography>
                            <Stack direction="row" spacing={1}>{btn('fb-csv', 'CSV', () => feedback('csv'))}{btn('fb-pdf', 'PDF', () => feedback('pdf'))}</Stack>
                        </Box>
                    </Stack>
                    {msg && <Alert severity={msg.ok ? 'success' : 'info'} sx={{ mt: 2 }}>{msg.text}</Alert>}
                </>
            )}
        </GlassCard>
    );
};
