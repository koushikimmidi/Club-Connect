import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Autocomplete, Box, Button, Chip, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { CloudUpload, Description, FolderOpen, Lock, Search } from '@mui/icons-material';
import { Timestamp, addDoc, collection, deleteDoc, doc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { MAX_DOCUMENT_BYTES, uploadDocument } from '../../services/uploadService';
import { GlassCard } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';
import { AdminDoc, AdminDocRow, DeleteDocDialog, docTime, fmtSize } from './AdminDocItems';

/**
 * Files that belong to no club live beside the per-club admin documents under this reserved id, so the
 * same admin-only protection applies: Firestore rules on `adminClubDocs`, and the Worker's rule for
 * `clubs/{id}/admin` folders.
 */
export const ADMIN_FILES_ID = '_admin';
const OTHER = 'Other';
const SUGGESTED = ['Student achievements', 'Certificates & awards', 'Circulars & notices', 'Reports', 'Finance', OTHER];

/** Admin → Documents → Admin files: any file, not tied to a club. Visible to admins only. */
export const AdminFilesPanel: React.FC = () => {
    const { user } = useAuth();
    const [docs, setDocs] = useState<AdminDoc[] | null>(null);
    const [file, setFile] = useState<File | null>(null);
    const [title, setTitle] = useState('');
    const [note, setNote] = useState('');
    const [category, setCategory] = useState(SUGGESTED[0]);
    const [show, setShow] = useState<string | null>(null); // null = every category
    const [search, setSearch] = useState('');
    const [busy, setBusy] = useState(false);
    const [toDelete, setToDelete] = useState<AdminDoc | null>(null);
    const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    const load = useCallback(async () => {
        try {
            const snap = await getDocs(query(collection(db, 'adminClubDocs'), where('clubId', '==', ADMIN_FILES_ID)));
            setDocs(snap.docs.map((d) => ({ ...(d.data() as any), id: d.id })).sort((a, b) => docTime(b) - docTime(a)));
        } catch (e: any) {
            console.error(e);
            setDocs((d) => d || []);
            setNotice({ ok: false, text: e?.message || 'Could not load documents.' });
        }
    }, []);
    useEffect(() => { load(); }, [load]);

    const counts = useMemo(() => {
        const m = new Map<string, number>();
        (docs || []).forEach((d) => m.set(d.category || OTHER, (m.get(d.category || OTHER) || 0) + 1));
        return m;
    }, [docs]);
    const used = [...counts.keys()].sort((a, b) => a.localeCompare(b));
    const options = [...SUGGESTED, ...used.filter((c) => !SUGGESTED.includes(c))];

    const upload = async () => {
        if (!user || !file) return;
        if (file.size > MAX_DOCUMENT_BYTES) { setNotice({ ok: false, text: `Files must be ${fmtSize(MAX_DOCUMENT_BYTES)} or smaller.` }); return; }
        setBusy(true);
        try {
            // Reuse an existing category's spelling so "reports" doesn't become a second "Reports".
            const typed = category.trim().slice(0, 60) || OTHER;
            const cat = options.find((o) => o.toLowerCase() === typed.toLowerCase()) || typed;
            const up = await uploadDocument(file, `clubs/${ADMIN_FILES_ID}/admin`, { keepOriginal: true });
            await addDoc(collection(db, 'adminClubDocs'), {
                clubId: ADMIN_FILES_ID,
                category: cat,
                name: file.name.slice(0, 150),
                title: (title.trim() || file.name.replace(/\.[^.]+$/, '')).slice(0, 150),
                ...(note.trim() ? { note: note.trim().slice(0, 300) } : {}),
                url: up.url,
                size: up.bytes || file.size,
                uploadedBy: user.userId,
                uploadedByName: `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim().slice(0, 80),
                createdAt: Timestamp.now(),
            });
            setFile(null); setTitle(''); setNote(''); setShow(null); setSearch('');
            if (fileRef.current) fileRef.current.value = '';
            setNotice({ ok: true, text: `Saved under ${cat}.` });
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
            // If that was the category's last file, its filter chip disappears, so show everything again.
            if (show && (counts.get(show) || 0) <= 1) setShow(null);
            setDocs((d) => (d || []).filter((x) => x.id !== toDelete.id));
            setNotice({ ok: true, text: `Deleted ${toDelete.title}.` });
        } catch (e: any) {
            setNotice({ ok: false, text: e?.message || 'Could not delete.' });
        } finally {
            setToDelete(null);
        }
    };

    const q = search.trim().toLowerCase();
    const shown = (docs || []).filter((d) => (!show || (d.category || OTHER) === show)
        && (!q || `${d.title} ${d.name} ${d.note || ''} ${d.category || ''}`.toLowerCase().includes(q)));
    const groups = used.map((c) => ({ label: c, items: shown.filter((d) => (d.category || OTHER) === c) })).filter((g) => g.items.length);

    return (
        <>
            <GlassCard sx={{ p: { xs: 2, sm: 2.5 }, mb: 3 }}>
                <Typography sx={{ fontWeight: 600, mb: 0.3, display: 'flex', alignItems: 'center', gap: 0.8 }}>
                    <Lock fontSize="small" sx={{ color: 'var(--accent-text)' }} /> Add an admin file
                </Typography>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)', mb: 2 }}>
                    Student achievements, circulars, reports or anything else, not tied to a club. Club managers and students can't see these.
                </Typography>
                <Stack spacing={1.5}>
                    <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                        <input ref={fileRef} hidden type="file" aria-label="Admin file" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                        <Button variant="outlined" startIcon={<Description />} onClick={() => fileRef.current?.click()} sx={{ textTransform: 'none' }}>
                            {file ? `${file.name.slice(0, 32)} (${fmtSize(file.size)})` : 'Choose file'}
                        </Button>
                        <TextField size="small" label="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} inputProps={{ maxLength: 150 }} sx={{ flex: '1 1 220px' }} />
                    </Box>
                    <Autocomplete freeSolo disableClearable options={options} inputValue={category} onInputChange={(_, v) => setCategory(v)}
                        filterOptions={(o) => o} sx={{ maxWidth: 520 }}
                        renderInput={(params) => <TextField {...params} size="small" label="Category" helperText="Pick one, or type your own" />} />
                    <TextField size="small" label="Note (optional)" placeholder="e.g. First prize, Smart India Hackathon 2026" value={note} onChange={(e) => setNote(e.target.value)} inputProps={{ maxLength: 300 }} />
                    <Box>
                        <Button variant="contained" disabled={busy || !file} onClick={upload} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <CloudUpload />} sx={{ textTransform: 'none', fontWeight: 600 }}>
                            {busy ? 'Saving…' : 'Save file'}
                        </Button>
                    </Box>
                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Any file type, up to {fmtSize(MAX_DOCUMENT_BYTES)}. Photos are kept at full quality.</Typography>
                </Stack>
            </GlassCard>

            {notice && <Alert severity={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)} sx={{ mb: 2 }}>{notice.text}</Alert>}

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5, flexWrap: 'wrap' }}>
                <Typography sx={{ fontWeight: 600, flex: 1 }}>{docs ? `${docs.length} file${docs.length === 1 ? '' : 's'}` : ''}</Typography>
                <TextField size="small" placeholder="Search admin files" value={search} onChange={(e) => setSearch(e.target.value)}
                    InputProps={{ startAdornment: <Search fontSize="small" sx={{ mr: 0.5, color: 'var(--text-muted)' }} /> }} sx={{ width: 240 }} />
            </Box>
            {used.length > 1 && (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
                    <Chip label="All" color={show ? 'default' : 'primary'} onClick={() => setShow(null)} />
                    {used.map((c) => <Chip key={c} label={`${c} (${counts.get(c)})`} color={show === c ? 'primary' : 'default'} onClick={() => setShow(c)} />)}
                </Box>
            )}

            {docs === null ? <PageLoader inline minHeight={160} /> : shown.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)', py: 3 }}>{docs.length === 0 ? 'No admin files yet. Add the first one above.' : 'Nothing matches your search.'}</Typography>
            ) : (
                <Stack spacing={2.5}>
                    {groups.map((g) => (
                        <Box key={g.label}>
                            <Typography sx={{ fontWeight: 600, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', mb: 1, display: 'flex', alignItems: 'center', gap: 0.6 }}>
                                <FolderOpen sx={{ fontSize: 16 }} /> {g.label} · {g.items.length}
                            </Typography>
                            <Stack spacing={1}>
                                {g.items.map((d) => <AdminDocRow key={d.id} d={d} onDelete={setToDelete} onError={(text) => setNotice({ ok: false, text })} />)}
                            </Stack>
                        </Box>
                    ))}
                </Stack>
            )}
            <DeleteDocDialog target={toDelete} onClose={() => setToDelete(null)} onConfirm={remove} />
        </>
    );
};
