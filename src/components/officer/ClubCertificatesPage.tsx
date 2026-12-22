import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert, Box, Button, Chip, CircularProgress, FormControlLabel, Grid, MenuItem, Stack, Switch, TextField, Typography,
} from '@mui/material';
import { CheckCircle, PictureAsPdf, Save, WorkspacePremium } from '@mui/icons-material';
import { Timestamp, collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { CertificateTemplate, Club, Event } from '../../types';
import { clubRepository } from '../../repositories/clubRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { userRepository } from '../../repositories/userRepository';
import {
    PLACEHOLDERS, getClubTemplate, issueCertificatesForEvent, renderCertificatePdf, saveClubTemplate,
} from '../../services/certificateTemplateService';

const ms = (t: any) => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() : 0);

const STYLES: Array<{ id: NonNullable<CertificateTemplate['style']>; name: string; hint: string }> = [
    { id: 'classic', name: 'Classic', hint: 'Double frame, colour header' },
    { id: 'modern', name: 'Modern', hint: 'Bold side band' },
    { id: 'elegant', name: 'Elegant', hint: 'Cream paper, gold corners' },
    { id: 'minimal', name: 'Minimal', hint: 'Clean, thin bars' },
];
const PALETTES: Array<[string, string]> = [
    ['#6b0f1a', '#c9a227'], ['#1e3a8a', '#B07A12'], ['#14532d', '#a3e635'], ['#A3133F', '#E891A8'], ['#111827', '#9ca3af'], ['#7c2d12', '#fbbf24'],
];

/** Tiny drawing of each layout for the style picker. */
const StyleThumb: React.FC<{ id: string; a: string; b: string }> = ({ id, a, b }) => (
    <Box sx={{ position: 'relative', width: '100%', aspectRatio: '1.414', borderRadius: '6px', overflow: 'hidden', background: id === 'elegant' ? '#fdfaf2' : '#fff', border: '1px solid #ddd' }}>
        {id === 'classic' && <><Box sx={{ position: 'absolute', inset: 4, border: `2px solid ${a}` }} /><Box sx={{ position: 'absolute', left: 6, right: 6, top: 6, height: 9, background: a }} /></>}
        {id === 'modern' && <><Box sx={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '24%', background: a }} /><Box sx={{ position: 'absolute', left: '24%', top: 0, bottom: 0, width: 3, background: b }} /></>}
        {id === 'elegant' && <><Box sx={{ position: 'absolute', inset: 4, border: `1.5px solid ${b}` }} />{[{ left: 6, top: 6 }, { right: 6, top: 6 }, { left: 6, bottom: 6 }, { right: 6, bottom: 6 }].map((p, i) => <Box key={i} sx={{ position: 'absolute', width: 8, height: 8, background: b, ...p }} />)}</>}
        {id === 'minimal' && <><Box sx={{ position: 'absolute', left: 0, right: 0, top: 0, height: 4, background: a }} /><Box sx={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, background: b }} /></>}
        <Box sx={{ position: 'absolute', left: id === 'modern' ? '38%' : '25%', right: id === 'modern' ? '10%' : '25%', top: '42%', height: 5, background: a, borderRadius: 2 }} />
        <Box sx={{ position: 'absolute', left: id === 'modern' ? '42%' : '32%', right: id === 'modern' ? '14%' : '32%', top: '56%', height: 3, background: '#bbb', borderRadius: 2 }} />
    </Box>
);

/**
 * Club Manager Portal → Certificates: design the club's certificate (layout, colours, wording, signatory)
 * with a live preview of exactly what students download, then issue certificates for a completed event
 * to everyone who attended.
 */
export const ClubCertificatesPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const [club, setClub] = useState<Club | null>(null);
    const [t, setT] = useState<CertificateTemplate | null>(null);
    const [saved, setSaved] = useState(true);
    const [hasSavedOnce, setHasSavedOnce] = useState(false);
    const [saving, setSaving] = useState(false);
    const [loading, setLoading] = useState(true);
    const [events, setEvents] = useState<Event[]>([]);
    const [eventId, setEventId] = useState('');
    const [counts, setCounts] = useState<{ attended: number; issued: number; names: Record<string, string> } | null>(null);
    const [counting, setCounting] = useState(false);
    const [issuing, setIssuing] = useState(false);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const lastUrl = useRef<string | null>(null);

    useEffect(() => {
        if (!user) return;
        (async () => {
            try {
                const c = (await clubRepository.getClubsByOfficer(user.userId))[0] || null;
                setClub(c);
                if (c) {
                    const [{ template, saved: s }, evs] = await Promise.all([getClubTemplate(c.clubId, c.name), eventRepository.getEventsByClub(c.clubId)]);
                    setT(template);
                    setHasSavedOnce(s);
                    setSaved(s);
                    const now = Date.now();
                    const done = evs.filter((e) => e.status !== 'CANCELLED' && (e.status === 'COMPLETED' || ms(e.endTime || e.startTime) <= now)).sort((a, b) => ms(b.startTime) - ms(a.startTime));
                    setEvents(done);
                    setEventId(done[0]?.eventId || '');
                }
            } catch (e) {
                console.error(e);
                showToast('Could not load certificates.', 'error');
            } finally {
                setLoading(false);
            }
        })();
    }, [user, showToast]);

    const event = events.find((e) => e.eventId === eventId) || null;
    const sample = useMemo(() => ({
        certificateId: 'preview',
        studentId: 'preview',
        eventId: event?.eventId || 'preview',
        studentName: 'Aarav Sharma',
        eventName: event?.name || 'Your Event Name',
        clubName: club?.name || 'Your Club',
        eventDate: (event?.startTime as Timestamp) || Timestamp.now(),
        organizerSignature: club?.name || '',
        pdfUrl: '',
        generatedAt: Timestamp.now(),
        verificationCode: 'SAMPLE1234',
    }), [event, club]);

    // Live preview: re-draw the real PDF shortly after each change.
    useEffect(() => {
        if (!t) return;
        const h = setTimeout(() => {
            try {
                const pdf = renderCertificatePdf(sample as any, t, `${window.location.origin}/verify/…`);
                const url = URL.createObjectURL(pdf.output('blob'));
                if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
                lastUrl.current = url;
                setPreviewUrl(url);
            } catch (e) { console.error('Preview failed', e); }
        }, 350);
        return () => clearTimeout(h);
    }, [t, sample]);
    useEffect(() => () => { if (lastUrl.current) URL.revokeObjectURL(lastUrl.current); }, []);

    const loadCounts = useCallback(async () => {
        if (!eventId) { setCounts(null); return; }
        setCounting(true);
        try {
            const [att, certs] = await Promise.all([
                attendanceRepository.getAttendanceByEvent(eventId),
                getDocs(query(collection(db, 'certificates'), where('eventId', '==', eventId))),
            ]);
            const ids = Array.from(new Set(att.map((a: any) => a.studentId).filter(Boolean)));
            const users = ids.length ? await userRepository.getUsersByIds(ids) : [];
            const names: Record<string, string> = {};
            ids.forEach((id) => { const u = users.find((x) => x.userId === id); names[id] = u ? `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || u.email : 'Student'; });
            setCounts({ attended: ids.length, issued: certs.size, names });
        } catch (e) {
            console.error(e);
            setCounts(null);
        } finally {
            setCounting(false);
        }
    }, [eventId]);
    useEffect(() => { loadCounts(); }, [loadCounts]);

    const update = (patch: Partial<CertificateTemplate>) => { setT((x) => (x ? { ...x, ...patch } : x)); setSaved(false); };

    const save = async (quiet = false) => {
        if (!club || !t) return false;
        setSaving(true);
        try {
            await saveClubTemplate(club.clubId, t);
            setSaved(true);
            setHasSavedOnce(true);
            if (!quiet) showToast('Certificate design saved.', 'success');
            return true;
        } catch (e: any) {
            showToast(e?.code === 'permission-denied' ? 'Only this club\'s officers can change its certificate.' : e?.message || 'Could not save.', 'error');
            return false;
        } finally {
            setSaving(false);
        }
    };

    const issue = async () => {
        if (!club || !event || !counts) return;
        const todo = counts.attended - counts.issued;
        if (todo <= 0) { showToast('Everyone who attended already has a certificate.', 'info'); return; }
        if (!window.confirm(`Issue certificates for "${event.name}" to ${todo} student(s) who attended? They'll be notified.`)) return;
        setIssuing(true);
        try {
            if ((!saved || !hasSavedOnce) && !(await save(true))) return;
            const n = await issueCertificatesForEvent({
                eventId: event.eventId,
                eventName: event.name,
                clubName: club.name,
                eventDate: event.startTime as Timestamp,
                templateId: `club_${club.clubId}`,
                attendees: Object.entries(counts.names).map(([userId, name]) => ({ userId, name })),
            });
            showToast(n > 0 ? `Issued ${n} certificate(s). Students can download them under Certificates.` : 'Everyone already has a certificate.', 'success');
            loadCounts();
        } catch (e: any) {
            console.error(e);
            showToast(e?.message || 'Could not issue certificates.', 'error');
        } finally {
            setIssuing(false);
        }
    };

    if (loading) return <CircularProgress />;
    if (!club || !t) return <Alert severity="info">Your account isn’t linked to a club yet.</Alert>;

    const card = { background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '16px', boxShadow: 'var(--pop-shadow)', p: 2.5 };
    const label = { fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase' as const, color: 'var(--text-muted)', mb: 1 };

    return (
        <Box sx={{ maxWidth: 1250, mx: 'auto' }}>
            {!embedded && <Typography variant="h4" sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}><WorkspacePremium /> Certificates</Typography>}
            <Typography sx={{ color: 'var(--text-muted)', mb: 2.5 }}>
                Design {club.name}'s certificate, check the preview, then issue it to students who attended an event.
            </Typography>

            <Grid container spacing={2.5}>
                <Grid item xs={12} lg={5}>
                    <Box sx={card}>
                        <Typography sx={label}>Template</Typography>
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, mb: 2.5 }}>
                            {STYLES.map((s) => {
                                const sel = (t.style || 'classic') === s.id;
                                return (
                                    <Box key={s.id} role="button" tabIndex={0} aria-pressed={sel} title={s.hint}
                                        onClick={() => update({ style: s.id })} onKeyDown={(e) => { if (e.key === 'Enter') update({ style: s.id }); }}
                                        sx={{ cursor: 'pointer', p: 0.6, borderRadius: '10px', border: sel ? '2px solid var(--indigo)' : '2px solid var(--border-light)', background: sel ? 'var(--indigo-soft)' : 'transparent' }}>
                                        <StyleThumb id={s.id} a={t.accentColor || '#6b0f1a'} b={t.secondaryColor || '#c9a227'} />
                                        <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, textAlign: 'center', mt: 0.5 }}>{s.name}</Typography>
                                    </Box>
                                );
                            })}
                        </Box>

                        <Typography sx={label}>Colours</Typography>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
                            {PALETTES.map(([a, b]) => (
                                <Box key={a} role="button" tabIndex={0} aria-label={`Colours ${a} and ${b}`} onClick={() => update({ accentColor: a, secondaryColor: b })}
                                    sx={{ display: 'flex', width: 44, height: 26, borderRadius: '8px', overflow: 'hidden', cursor: 'pointer', border: t.accentColor === a && t.secondaryColor === b ? '1px solid var(--line-strong)' : '2px solid var(--border-light)' }}>
                                    <Box sx={{ flex: 2, background: a }} /><Box sx={{ flex: 1, background: b }} />
                                </Box>
                            ))}
                        </Box>
                        <Stack direction="row" spacing={1.5} sx={{ mb: 2.5 }}>
                            <TextField size="small" type="color" label="Main colour" value={t.accentColor || '#6b0f1a'} onChange={(e) => update({ accentColor: e.target.value })} sx={{ flex: 1 }} />
                            <TextField size="small" type="color" label="Second colour" value={t.secondaryColor || '#c9a227'} onChange={(e) => update({ secondaryColor: e.target.value })} sx={{ flex: 1 }} />
                        </Stack>

                        <Typography sx={label}>Wording</Typography>
                        <Stack spacing={1.5}>
                            <TextField size="small" label="Header (club or institution name)" value={t.institutionName || ''} onChange={(e) => update({ institutionName: e.target.value })} inputProps={{ maxLength: 80 }} />
                            <TextField size="small" label="Title" value={t.title || ''} onChange={(e) => update({ title: e.target.value })} inputProps={{ maxLength: 60 }} />
                            <TextField size="small" multiline minRows={3} label="Certificate text" value={t.body || ''} onChange={(e) => update({ body: e.target.value })} inputProps={{ maxLength: 400 }} />
                            <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap', alignItems: 'center' }}>
                                <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Insert:</Typography>
                                {PLACEHOLDERS.map((p) => <Chip key={p} size="small" label={p} onClick={() => update({ body: `${t.body || ''} ${p}`.trim() })} />)}
                            </Box>
                            <Stack direction="row" spacing={1.5}>
                                <TextField size="small" label="Signed by" value={t.signatoryName || ''} onChange={(e) => update({ signatoryName: e.target.value })} sx={{ flex: 1 }} inputProps={{ maxLength: 60 }} />
                                <TextField size="small" label="Their title" value={t.signatoryTitle || ''} onChange={(e) => update({ signatoryTitle: e.target.value })} sx={{ flex: 1 }} inputProps={{ maxLength: 60 }} />
                            </Stack>
                            <FormControlLabel
                                control={<Switch checked={t.autoIssue === true} onChange={(e) => update({ autoIssue: e.target.checked })} />}
                                label={<Typography sx={{ fontSize: '0.85rem' }}>Issue automatically to attendees the night after each event</Typography>}
                            />
                        </Stack>
                        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', mt: 2 }}>
                            <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <Save />} disabled={saving || (saved && hasSavedOnce)} onClick={() => save()}>
                                {saved && hasSavedOnce ? 'Saved' : 'Save design'}
                            </Button>
                            {!saved && <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Unsaved changes</Typography>}
                        </Box>
                    </Box>
                </Grid>

                <Grid item xs={12} lg={7}>
                    <Box sx={{ ...card, display: 'flex', flexDirection: 'column', gap: 1, height: '100%' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography sx={{ ...label, mb: 0, flex: 1 }}>Preview: what students download</Typography>
                            {previewUrl && <Button size="small" startIcon={<PictureAsPdf />} component="a" href={previewUrl} target="_blank" rel="noopener noreferrer">Open full size</Button>}
                        </Box>
                        <Box sx={{ flex: 1, minHeight: { xs: 280, md: 460 }, border: '1.5px solid var(--border-light)', borderRadius: '10px', overflow: 'hidden', background: '#525659' }}>
                            {previewUrl ? (
                                <iframe title="Certificate preview" src={`${previewUrl}#toolbar=0&navpanes=0&view=Fit`} style={{ width: '100%', height: '100%', minHeight: 460, border: 'none' }} />
                            ) : <Box sx={{ display: 'grid', placeItems: 'center', height: '100%' }}><CircularProgress /></Box>}
                        </Box>
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Sample student and code shown. Real certificates use each student's name and a unique verification code.</Typography>
                    </Box>
                </Grid>

                <Grid item xs={12}>
                    <Box sx={card}>
                        <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Issue certificates</Typography>
                        <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mb: 2 }}>
                            Pick a completed event. Everyone marked present gets a certificate with your design and a notification.
                        </Typography>
                        {events.length === 0 ? <Alert severity="info">No completed events yet.</Alert> : (
                            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
                                <TextField select size="small" label="Completed event" value={eventId} onChange={(e) => setEventId(e.target.value)} sx={{ minWidth: 300, flex: '1 1 300px', maxWidth: 520 }}>
                                    {events.map((e) => <MenuItem key={e.eventId} value={e.eventId}>{e.name} · {new Date(ms(e.startTime)).toLocaleDateString([], { dateStyle: 'medium' })}</MenuItem>)}
                                </TextField>
                                {counting ? <CircularProgress size={20} /> : counts && (
                                    <Stack direction="row" spacing={1}>
                                        <Chip label={`${counts.attended} attended`} />
                                        <Chip icon={<CheckCircle />} label={`${counts.issued} issued`} color={counts.issued >= counts.attended && counts.attended > 0 ? 'success' : 'default'} />
                                    </Stack>
                                )}
                                <Button variant="contained" startIcon={issuing ? <CircularProgress size={16} color="inherit" /> : <WorkspacePremium />}
                                    disabled={issuing || !counts || counts.attended - counts.issued <= 0} onClick={issue}>
                                    {counts && counts.attended - counts.issued > 0 ? `Issue to ${counts.attended - counts.issued} student(s)` : 'All issued'}
                                </Button>
                            </Box>
                        )}
                        {counts && counts.attended === 0 && <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', mt: 1 }}>Nobody was marked present for this event, so there's no one to issue to.</Typography>}
                    </Box>
                </Grid>
            </Grid>
        </Box>
    );
};
