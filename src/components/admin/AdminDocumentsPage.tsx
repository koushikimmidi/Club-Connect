import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import { CloudUpload, DeleteOutline, Description, Event as EventIcon, Folder, FolderOpen, Lock, OpenInNew, Search } from '@mui/icons-material';
import { Timestamp, addDoc, collection, deleteDoc, doc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { Club, Event } from '../../types';
import { eventRepository } from '../../repositories/eventRepository';
import { useAuth } from '../../context/AuthContext';
import { catalogService } from '../../services/catalogService';
import { MAX_DOCUMENT_BYTES, fileClick, uploadDocument } from '../../services/uploadService';
import { GlassCard } from '../shared/DesignSystem';
import { AdminPageHeader } from './AdminDashboard';
import { ClubPicker } from './AdminCertificatesPage';

import { PageLoader } from '../shared/PageLoader';
interface AdminDoc { id: string; clubId: string; name: string; title: string; note?: string; url: string; size: number; uploadedBy: string; uploadedByName?: string; createdAt: Timestamp; eventId?: string; eventName?: string }
const GENERAL = 'general';
const evDate = (e: Event) => (e.startTime?.toDate ? e.startTime.toDate().toLocaleDateString([], { dateStyle: 'medium' }) : '');
const fmtSize = (b: number) => (!b ? '' : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const ms = (t: any) => (t?.toMillis ? t.toMillis() : 0);
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,image/*';

/**
 * Admin → Documents: the admin's own files about each club (approvals, MoUs, budgets, audit papers...).
 * Private to admins: club managers and students can't see them. Sharing with students stays with club managers.
 */
export const AdminDocumentsPage: React.FC = () => {
    const { user } = useAuth();
    const [clubs, setClubs] = useState<Club[] | null>(null);
    const [clubId, setClubId] = useState('');
    const [docs, setDocs] = useState<AdminDoc[] | null>(null);
    const [file, setFile] = useState<File | null>(null);
    const [title, setTitle] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [search, setSearch] = useState('');
    const [toDelete, setToDelete] = useState<AdminDoc | null>(null);
    const [events, setEvents] = useState<Event[]>([]);
    const [category, setCategory] = useState(GENERAL);      // where a new upload goes
    const [viewCategory, setViewCategory] = useState('all'); // which documents are listed
    const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const club = clubs?.find((c) => c.clubId === clubId) || null;

    useEffect(() => {
        catalogService.getClubs().then((c) => {
            const sorted = [...c].sort((a, b) => (a.name || '').trim().localeCompare((b.name || '').trim()));
            setClubs(sorted);
            if (sorted[0]) setClubId(sorted[0].clubId);
        }).catch(() => setClubs([]));
    }, []);

    // The club's listed events (any status), newest first, for the category dropdowns.
    useEffect(() => {
        if (!clubId) return;
        setCategory(GENERAL);
        setViewCategory('all');
        eventRepository.getEventsByClub(clubId)
            .then((evs) => setEvents(evs.filter((e) => e.status !== 'CANCELLED').sort((a, b) => (b.startTime?.toMillis?.() || 0) - (a.startTime?.toMillis?.() || 0))))
            .catch(() => setEvents([]));
    }, [clubId]);

    const load = useCallback(async () => {
        if (!clubId) return;
        setDocs(null);
        try {
            const snap = await getDocs(query(collection(db, 'adminClubDocs'), where('clubId', '==', clubId)));
            setDocs(snap.docs.map((d) => ({ ...(d.data() as any), id: d.id })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)));
        } catch (e: any) {
            console.error(e);
            setDocs([]);
            setNotice({ ok: false, text: e?.message || 'Could not load documents.' });
        }
    }, [clubId]);
    useEffect(() => { load(); }, [load]);

    const upload = async () => {
        if (!club || !user || !file) return;
        if (file.size > MAX_DOCUMENT_BYTES) { setNotice({ ok: false, text: `Files must be ${fmtSize(MAX_DOCUMENT_BYTES)} or smaller.` }); return; }
        setBusy(true);
        try {
            const up = await uploadDocument(file, `clubs/${club.clubId}/admin`);
            const ev = category !== GENERAL ? events.find((e) => e.eventId === category) : undefined;
            await addDoc(collection(db, 'adminClubDocs'), {
                clubId: club.clubId,
                ...(ev ? { eventId: ev.eventId, eventName: ev.name.slice(0, 150) } : {}),
                name: file.name.slice(0, 150),
                title: (title.trim() || file.name.replace(/\.[^.]+$/, '')).slice(0, 150),
                ...(note.trim() ? { note: note.trim().slice(0, 300) } : {}),
                url: up.url,
                size: up.bytes || file.size,
                uploadedBy: user.userId,
                uploadedByName: `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim().slice(0, 80),
                createdAt: Timestamp.now(),
            });
            setFile(null); setTitle(''); setNote('');
            if (fileRef.current) fileRef.current.value = '';
            setNotice({ ok: true, text: `Saved under ${ev ? ev.name : 'General'} for ${(club.name || '').trim()}.` });
            load();
        } catch (e: any) {
            console.error(e);
            setNotice({ ok: false, text: e?.message || 'Upload failed.' });
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!toDelete) return;
        try {
            await deleteDoc(doc(db, 'adminClubDocs', toDelete.id));
            setDocs((d) => (d || []).filter((x) => x.id !== toDelete.id));
            setNotice({ ok: true, text: `Deleted ${toDelete.title}.` });
        } catch (e: any) {
            setNotice({ ok: false, text: e?.message || 'Could not delete.' });
        } finally {
            setToDelete(null);
        }
    };

    const shown = (docs || []).filter((d) =>
        (viewCategory === 'all' || (viewCategory === GENERAL ? !d.eventId : d.eventId === viewCategory))
        && (!search.trim() || `${d.title} ${d.name} ${d.note || ''} ${d.eventName || ''}`.toLowerCase().includes(search.trim().toLowerCase())));
    // Group: General first, then each event (newest event first), as listed in the dropdown.
    const groups = (() => {
        const order = [GENERAL, ...events.map((e) => e.eventId)];
        const m = new Map<string, { label: string; items: AdminDoc[] }>();
        shown.forEach((d) => {
            const k = d.eventId || GENERAL;
            if (!m.has(k)) m.set(k, { label: d.eventId ? (events.find((e) => e.eventId === d.eventId)?.name || d.eventName || 'Event') : 'General', items: [] });
            m.get(k)!.items.push(d);
        });
        return Array.from(m.entries()).sort((a, b) => {
            const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]);
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        });
    })();
    const countFor = (k: string) => (docs || []).filter((d) => (k === GENERAL ? !d.eventId : d.eventId === k)).length;
    const categoryItems = [
        <MenuItem key={GENERAL} value={GENERAL}><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><FolderOpen fontSize="small" sx={{ color: 'var(--indigo)' }} />General</Box></MenuItem>,
        ...events.map((e) => (
            <MenuItem key={e.eventId} value={e.eventId}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                    <EventIcon fontSize="small" sx={{ color: 'var(--text-muted)' }} />
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</Box>
                    <Box component="span" sx={{ color: 'var(--text-muted)', fontSize: '0.8rem', flexShrink: 0 }}>· {evDate(e)}</Box>
                </Box>
            </MenuItem>
        )),
    ];

    return (
        <Box>
            <AdminPageHeader
                icon={<Folder />}
                title="Documents"
                subtitle="Your own files for each club: only admins can see them"
                actions={clubs && clubs.length > 0 ? <ClubPicker clubs={clubs} value={clubId} onChange={setClubId} /> : undefined}
            />

            {clubs === null ? <PageLoader inline minHeight={160} /> : clubs.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)' }}>No clubs yet. Create one under Clubs.</Typography>
            ) : (
                <>
                    <GlassCard sx={{ p: { xs: 2, sm: 2.5 }, mb: 3 }}>
                        <Typography sx={{ fontWeight: 800, mb: 0.3, display: 'flex', alignItems: 'center', gap: 0.8 }}>
                            <Lock fontSize="small" sx={{ color: 'var(--indigo)' }} /> Add a document for {(club?.name || '').trim()}
                        </Typography>
                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)', mb: 2 }}>
                            Approvals, MoUs, budgets, audit papers… Kept privately in your admin portal. Club managers and students can't see them.
                        </Typography>
                        <Stack spacing={1.5}>
                            <TextField select size="small" label="Category" value={category} onChange={(e) => setCategory(e.target.value)} sx={{ maxWidth: 520 }}
                                helperText={events.length === 0 ? 'This club has no events yet, so documents go under General.' : 'General, or one of the club\'s events'}>
                                {categoryItems}
                            </TextField>
                            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                                <input ref={fileRef} hidden type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] || null)} />
                                <Button variant="outlined" startIcon={<Description />} onClick={() => fileRef.current?.click()} sx={{ textTransform: 'none' }}>
                                    {file ? `${file.name.slice(0, 32)} (${fmtSize(file.size)})` : 'Choose file'}
                                </Button>
                                <TextField size="small" label="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} inputProps={{ maxLength: 150 }} sx={{ flex: '1 1 220px' }} />
                            </Box>
                            <TextField size="small" label="Note (optional)" placeholder="e.g. Signed by the Dean, valid till March 2027" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 300 }} />
                            <Box>
                                <Button variant="contained" disabled={busy || !file} onClick={upload} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <CloudUpload />} sx={{ textTransform: 'none', fontWeight: 700 }}>
                                    {busy ? 'Saving…' : 'Save document'}
                                </Button>
                            </Box>
                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>PDF, Word, Excel, PowerPoint, text, ZIP or images, up to {fmtSize(MAX_DOCUMENT_BYTES)}.</Typography>
                        </Stack>
                    </GlassCard>

                    {notice && <Alert severity={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)} sx={{ mb: 2 }}>{notice.text}</Alert>}

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontWeight: 800, flex: 1 }}>{(club?.name || '').trim()} · {docs ? `${docs.length} document${docs.length === 1 ? '' : 's'}` : ''}</Typography>
                        <TextField select size="small" label="Show" value={viewCategory} onChange={(e) => setViewCategory(e.target.value)} sx={{ minWidth: 220 }}>
                            <MenuItem value="all">All categories</MenuItem>
                            <MenuItem value={GENERAL}>General ({countFor(GENERAL)})</MenuItem>
                            {events.filter((e) => countFor(e.eventId) > 0).map((e) => <MenuItem key={e.eventId} value={e.eventId}>{e.name} ({countFor(e.eventId)})</MenuItem>)}
                        </TextField>
                        <TextField size="small" placeholder="Search documents" value={search} onChange={(e) => setSearch(e.target.value)}
                            InputProps={{ startAdornment: <Search fontSize="small" sx={{ mr: 0.5, color: 'var(--text-muted)' }} /> }} sx={{ width: 240 }} />
                    </Box>

                    {docs === null ? <PageLoader inline minHeight={160} /> : shown.length === 0 ? (
                        <Typography sx={{ color: 'var(--text-muted)', py: 3 }}>{docs.length === 0 ? 'No documents for this club yet.' : 'Nothing matches your search.'}</Typography>
                    ) : (
                        <Stack spacing={2.5}>
                          {groups.map(([key, g]) => (
                            <Box key={key}>
                                <Typography sx={{ fontWeight: 800, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', mb: 1, display: 'flex', alignItems: 'center', gap: 0.6 }}>
                                    {key === GENERAL ? <FolderOpen sx={{ fontSize: 16 }} /> : <EventIcon sx={{ fontSize: 16 }} />} {g.label} · {g.items.length}
                                </Typography>
                                <Stack spacing={1}>
                            {g.items.map((d) => (
                                <Box key={d.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, background: 'var(--bg-card)', border: '2px solid var(--border-light)', borderRadius: '12px' }}>
                                    <Description sx={{ color: 'var(--indigo)' }} />
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Typography noWrap sx={{ fontWeight: 700 }}>{d.title}</Typography>
                                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                            {d.note ? `${d.note} · ` : ''}{fmtSize(d.size)} · {d.createdAt?.toDate ? d.createdAt.toDate().toLocaleDateString() : ''}{d.uploadedByName ? ` · ${d.uploadedByName}` : ''}
                                        </Typography>
                                    </Box>
                                    <Tooltip title="Open"><IconButton aria-label={`Open ${d.title}`} component="a" href={d.url} target="_blank" rel="noopener noreferrer" onClick={fileClick(d.url, (m) => setNotice({ ok: false, text: m }))}><OpenInNew fontSize="small" /></IconButton></Tooltip>
                                    <Tooltip title="Delete"><IconButton aria-label={`Delete ${d.title}`} onClick={() => setToDelete(d)} sx={{ color: '#dc2626' }}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
                                </Box>
                            ))}
                                </Stack>
                            </Box>
                          ))}
                        </Stack>
                    )}
                </>
            )}

            <Dialog open={!!toDelete} onClose={() => setToDelete(null)} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ fontWeight: 800 }}>Delete this document?</DialogTitle>
                <DialogContent><Typography><strong>{toDelete?.title}</strong> will be removed from your admin documents. This can't be undone.</Typography></DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setToDelete(null)} sx={{ textTransform: 'none' }}>Cancel</Button>
                    <Button variant="contained" color="error" onClick={remove} sx={{ textTransform: 'none' }}>Delete</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};
