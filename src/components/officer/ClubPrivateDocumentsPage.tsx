import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, Stack, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import { CloudUpload, DeleteOutline, Description, Lock, OpenInNew } from '@mui/icons-material';
import { Timestamp, addDoc, collection, deleteDoc, doc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Club } from '../../types';
import { clubRepository } from '../../repositories/clubRepository';
import { MAX_DOCUMENT_BYTES, fileClick, uploadDocument } from '../../services/uploadService';
import { isClubLeader } from '../../utils/clubPermissions';
import { EventResourcesManager } from './EventResourcesManager';

import { PageLoader } from '../shared/PageLoader';
interface PrivateDoc { id: string; clubId: string; name: string; note: string; url: string; size: number; type: string; uploadedBy: string; uploadedByName: string; createdAt: Timestamp }
const fmtSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/**
 * Club Manager Portal → Documents: a private file space for one club's officers (President, Vice President,
 * Secretary, Treasurer). Students and admins can't list or read these records (Firestore rules).
 */
export const ClubPrivateDocumentsPage: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const [club, setClub] = useState<Club | null>(null);
    const [docs, setDocs] = useState<PrivateDoc[]>([]);
    const [loading, setLoading] = useState(true);
    const [uploading, setUploading] = useState(false);
    const [note, setNote] = useState('');
    const [tab, setTab] = useState<'shared' | 'private'>('shared');
    const fileRef = useRef<HTMLInputElement>(null);

    const load = useCallback(async () => {
        if (!user) return;
        setLoading(true);
        try {
            const clubs = await clubRepository.getClubsByOfficer(user.userId);
            const c = clubs[0] || null;
            setClub(c);
            if (c) {
                const snap = await getDocs(query(collection(db, 'clubPrivateDocs'), where('clubId', '==', c.clubId)));
                setDocs(snap.docs.map((d) => ({ ...(d.data() as any), id: d.id })).sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
            }
        } catch (e) {
            console.error(e);
            showToast('Could not load documents.', 'error');
        } finally {
            setLoading(false);
        }
    }, [user, showToast]);
    useEffect(() => { load(); }, [load]);

    const onFile = async (file: File) => {
        if (!club || !user) return;
        if (file.size > MAX_DOCUMENT_BYTES) { showToast(`Files must be ${fmtSize(MAX_DOCUMENT_BYTES)} or smaller.`, 'error'); return; }
        setUploading(true);
        try {
            const up = await uploadDocument(file, `clubs/${club.clubId}/private`);
            await addDoc(collection(db, 'clubPrivateDocs'), {
                clubId: club.clubId,
                name: file.name.slice(0, 150),
                note: note.trim().slice(0, 200),
                url: up.url,
                size: file.size,
                type: file.type || 'application/octet-stream',
                uploadedBy: user.userId,
                uploadedByName: `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || user.email,
                createdAt: Timestamp.now(),
            });
            setNote('');
            showToast('Document uploaded.', 'success');
            load();
        } catch (e: any) {
            console.error(e);
            showToast(e?.message || 'Upload failed.', 'error');
        } finally {
            setUploading(false);
        }
    };

    const remove = async (d: PrivateDoc) => {
        if (!window.confirm(`Delete "${d.name}" from your club documents?`)) return;
        try { await deleteDoc(doc(db, 'clubPrivateDocs', d.id)); setDocs((x) => x.filter((y) => y.id !== d.id)); showToast('Deleted.', 'success'); }
        catch (e: any) { showToast(e?.code === 'permission-denied' ? 'Only the uploader or the President can delete this.' : e?.message || 'Could not delete.', 'error'); }
    };

    if (loading) return <PageLoader />;
    if (!club) return <Alert severity="info">Your account isn’t linked to a club yet.</Alert>;
    const leader = isClubLeader(club, user?.userId, false);

    return (
        <Box sx={{ maxWidth: 900, mx: 'auto' }}>
            <Typography variant="h4" sx={{ fontWeight: 600 }}>Documents</Typography>
            <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
                <Tab value="shared" label="Shared with students" />
                <Tab value="private" label="Private (officers only)" />
            </Tabs>
            {tab === 'shared' && user && <EventResourcesManager club={club} user={user} />}
            {tab === 'private' && (<>
            <Typography sx={{ color: 'var(--text-muted)', mb: 2, display: 'flex', alignItems: 'center', gap: 0.7 }}>
                <Lock sx={{ fontSize: '1rem' }} /> Private to {club.name}'s officers. Students and admins can't see these.
            </Typography>

            <Box sx={{ background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '16px', boxShadow: 'var(--pop-shadow)', p: 2.5, mb: 3 }}>
                <Typography sx={{ fontWeight: 600, mb: 1 }}>Upload a document</Typography>
                <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
                    <TextField size="small" placeholder="Short note (optional), e.g. Minutes, 21 Nov" value={note} onChange={(e) => setNote(e.target.value)} sx={{ flex: '1 1 260px' }} inputProps={{ maxLength: 200 }} />
                    <input ref={fileRef} hidden type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
                    <Button variant="contained" startIcon={uploading ? <CircularProgress size={16} color="inherit" /> : <CloudUpload />} disabled={uploading} onClick={() => fileRef.current?.click()}>
                        {uploading ? 'Uploading…' : 'Choose file'}
                    </Button>
                </Box>
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mt: 1 }}>PDF, Word, Excel, PowerPoint, text or images, up to {fmtSize(MAX_DOCUMENT_BYTES)}.</Typography>
            </Box>

            {docs.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)' }}>No documents yet.</Typography>
            ) : (
                <Stack spacing={1}>
                    {docs.map((d) => (
                        <Box key={d.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, background: 'var(--bg-card)', border: '2px solid var(--border-light)', borderRadius: '12px' }}>
                            <Description sx={{ color: 'var(--accent-text)' }} />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Typography noWrap sx={{ fontWeight: 600 }}>{d.name}</Typography>
                                <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                    {d.note ? `${d.note} · ` : ''}{fmtSize(d.size)} · {d.uploadedByName} · {d.createdAt?.toDate?.().toLocaleDateString()}
                                </Typography>
                            </Box>
                            <Tooltip title="Open"><IconButton aria-label={`Open ${d.name}`} component="a" href={d.url} target="_blank" rel="noopener noreferrer" onClick={fileClick(d.url, (m) => showToast(m, 'error'))}><OpenInNew fontSize="small" /></IconButton></Tooltip>
                            {(leader || d.uploadedBy === user?.userId) && (
                                <Tooltip title="Delete"><IconButton aria-label={`Delete ${d.name}`} onClick={() => remove(d)}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
                            )}
                        </Box>
                    ))}
                </Stack>
            )}
            </>)}
        </Box>
    );
};
