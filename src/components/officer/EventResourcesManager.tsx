import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { CloudUpload, DeleteOutline, Description, OpenInNew, Public } from '@mui/icons-material';
import { Timestamp, collection, doc, getDocs, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useToast } from '../../context/ToastContext';
import { Club, ClubDocument, Event, User } from '../../types';
import { eventRepository } from '../../repositories/eventRepository';
import { clubDocumentService } from '../../services/clubDocumentService';
import { MAX_DOCUMENT_BYTES, fileClick } from '../../services/uploadService';

import { PageLoader } from '../shared/PageLoader';
const ms = (t: any) => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() : 0);
const fmtSize = (b?: number) => (!b ? '' : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,image/*';

/**
 * Club Manager Portal → Documents → "Shared with students": pick a completed event, upload its resources
 * (slides, notes, recordings list...) and they appear for every student on the club page under Documents,
 * grouped by event. Club members get a notification.
 */
export const EventResourcesManager: React.FC<{ club: Club; user: User }> = ({ club, user }) => {
    const { showToast } = useToast();
    const [events, setEvents] = useState<Event[]>([]);
    const [docs, setDocs] = useState<ClubDocument[]>([]);
    const [loading, setLoading] = useState(true);
    const [eventId, setEventId] = useState('');
    const [title, setTitle] = useState('');
    const [note, setNote] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [notify, setNotify] = useState(true);
    const [busy, setBusy] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [evs, snap] = await Promise.all([
                eventRepository.getEventsByClub(club.clubId),
                getDocs(query(collection(db, 'clubDocuments'), where('clubId', '==', club.clubId))),
            ]);
            const now = Date.now();
            setEvents(evs.filter((e) => e.status !== 'CANCELLED' && (e.status === 'COMPLETED' || ms(e.endTime || e.startTime) <= now)).sort((a, b) => ms(b.startTime) - ms(a.startTime)));
            setDocs(snap.docs.map((d) => ({ ...(d.data() as any), documentId: d.id })).sort((a, b) => ms(b.uploadedAt) - ms(a.uploadedAt)));
        } catch (e) {
            console.error(e);
            showToast('Could not load shared documents.', 'error');
        } finally {
            setLoading(false);
        }
    }, [club.clubId, showToast]);
    useEffect(() => { load(); }, [load]);

    const event = events.find((e) => e.eventId === eventId) || null;
    const isGeneral = eventId === '_general';
    const grouped = useMemo(() => {
        const m = new Map<string, { name: string; items: ClubDocument[] }>();
        docs.forEach((d) => {
            const k = d.eventId || '_general';
            if (!m.has(k)) m.set(k, { name: d.eventName || 'General club documents', items: [] });
            m.get(k)!.items.push(d);
        });
        return Array.from(m.entries());
    }, [docs]);

    const share = async () => {
        if (!event && !isGeneral) { showToast('Choose the completed event (or General) first.', 'error'); return; }
        if (!file) { showToast('Choose the file to share.', 'error'); return; }
        if (file.size > MAX_DOCUMENT_BYTES) { showToast(`Files must be ${fmtSize(MAX_DOCUMENT_BYTES)} or smaller.`, 'error'); return; }
        setBusy(true);
        try {
            const docTitle = (title.trim() || file.name.replace(/\.[^.]+$/, '')).slice(0, 200);
            await clubDocumentService.uploadDocument(club.clubId, file, docTitle, user.userId,
                event ? { eventId: event.eventId, eventName: event.name, eventDate: event.startTime as Timestamp, note } : { note });
            if (notify) {
                const ids = Array.from(new Set([...(club.memberIds || []), ...(club.officerIds || [])])).filter((id) => id !== user.userId);
                for (let i = 0; i < ids.length; i += 450) {
                    const batch = writeBatch(db);
                    ids.slice(i, i + 450).forEach((uid) => batch.set(doc(collection(db, 'notifications')), {
                        userId: uid, type: 'ANNOUNCEMENT', title: event ? `New resource: ${event.name}` : `New document from ${club.name}`,
                        message: event ? `${club.name} shared "${docTitle}" from ${event.name}.` : `${club.name} shared "${docTitle}".`,
                        data: { link: `/clubs/${club.clubId}`, clubId: club.clubId, ...(event ? { eventId: event.eventId } : {}) },
                        isRead: false, createdAt: Timestamp.now(), retryCount: 0,
                    }));
                    await batch.commit();
                }
            }
            setTitle(''); setNote(''); setFile(null);
            if (fileRef.current) fileRef.current.value = '';
            showToast('Shared with students. They can find it on the club page under Documents.', 'success');
            load();
        } catch (e: any) {
            console.error(e);
            showToast(e?.message || 'Upload failed.', 'error');
        } finally {
            setBusy(false);
        }
    };

    const remove = async (d: ClubDocument) => {
        if (!window.confirm(`Stop sharing "${d.title}" and delete it?`)) return;
        try { await clubDocumentService.deleteDocument(d.documentId, club.clubId); setDocs((x) => x.filter((y) => y.documentId !== d.documentId)); showToast('Deleted.', 'success'); }
        catch (e: any) { showToast(e?.message || 'Could not delete.', 'error'); }
    };

    if (loading) return <PageLoader />;

    return (
        <Box>
            <Box sx={{ background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '16px', boxShadow: 'var(--pop-shadow)', p: 2.5, mb: 3 }}>
                <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Share event resources with students</Typography>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)', mb: 2 }}>
                    1. Pick a completed event · 2. Upload the file · 3. Share. Every student sees it on {club.name}'s page under Documents.
                </Typography>
                {(
                    <Stack spacing={1.5}>
                        {events.length === 0 && <Alert severity="info">No completed events yet: you can still share general club documents.</Alert>}
                        <TextField select size="small" label="1. Completed event (or General)" value={eventId} onChange={(e) => setEventId(e.target.value)} sx={{ maxWidth: 520 }}>
                            <MenuItem value="_general">General club document (not tied to an event)</MenuItem>
                            {events.map((e) => (
                                <MenuItem key={e.eventId} value={e.eventId}>{e.name} · {new Date(ms(e.startTime)).toLocaleDateString([], { dateStyle: 'medium' })}</MenuItem>
                            ))}
                        </TextField>
                        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                            <input ref={fileRef} hidden type="file" accept={ACCEPT} onChange={(e) => { setFile(e.target.files?.[0] || null); }} />
                            <Button variant="outlined" startIcon={<Description />} onClick={() => fileRef.current?.click()} sx={{ textTransform: 'none' }}>
                                {file ? `${file.name.slice(0, 32)} (${fmtSize(file.size)})` : '2. Choose file'}
                            </Button>
                            <TextField size="small" label="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} inputProps={{ maxLength: 200 }} sx={{ flex: '1 1 220px' }} />
                        </Box>
                        <TextField size="small" label="Note for students (optional)" placeholder="e.g. Slides and links from the workshop" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 300 }} />
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                            <Button variant="contained" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <CloudUpload />} disabled={busy || (!event && !isGeneral) || !file} onClick={share}>
                                {busy ? 'Sharing…' : '3. Share with students'}
                            </Button>
                            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', cursor: 'pointer' }}>
                                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Notify club members
                            </label>
                        </Box>
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>PDF, Word, Excel, PowerPoint, text or images, up to {fmtSize(MAX_DOCUMENT_BYTES)}.</Typography>
                    </Stack>
                )}
            </Box>

            {grouped.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)' }}>Nothing shared with students yet.</Typography>
            ) : grouped.map(([key, g]) => (
                <Box key={key} sx={{ mb: 2.5 }}>
                    <Typography sx={{ fontWeight: 600, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', mb: 1, display: 'flex', alignItems: 'center', gap: 0.6 }}>
                        <Public sx={{ fontSize: 15 }} /> {g.name}
                    </Typography>
                    <Stack spacing={1}>
                        {g.items.map((d) => (
                            <Box key={d.documentId} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, background: 'var(--bg-card)', border: '2px solid var(--border-light)', borderRadius: '12px' }}>
                                <Description sx={{ color: 'var(--accent-text)' }} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography noWrap sx={{ fontWeight: 600 }}>{d.title}</Typography>
                                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                        {d.note ? `${d.note} · ` : ''}{fmtSize(d.fileSize)} · {new Date(ms(d.uploadedAt)).toLocaleDateString()}
                                    </Typography>
                                </Box>
                                <Tooltip title="Open"><IconButton aria-label={`Open ${d.title}`} component="a" href={d.fileUrl} target="_blank" rel="noopener noreferrer" onClick={fileClick(d.fileUrl, (m) => showToast(m, 'error'))}><OpenInNew fontSize="small" /></IconButton></Tooltip>
                                <Tooltip title="Delete"><IconButton aria-label={`Delete ${d.title}`} onClick={() => remove(d)}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
                            </Box>
                        ))}
                    </Stack>
                </Box>
            ))}
        </Box>
    );
};
