import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert, Avatar, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import { CardMembership, DeleteOutline, Download, Link as LinkIcon, Search } from '@mui/icons-material';
import { collection, deleteDoc, doc, getDocs, query, where } from 'firebase/firestore';
import { useSearchParams } from 'react-router-dom';
import { db } from '../../services/firebase';
import { Certificate, Club, Event } from '../../types';
import { catalogService } from '../../services/catalogService';
import { eventRepository } from '../../repositories/eventRepository';
import { downloadCertificate } from '../../services/certificateTemplateService';
import { audit } from '../../repositories/auditRepository';
import { clubLogo } from '../../utils/eventUtils';
import { GlassCard } from '../shared/DesignSystem';
import { AdminPageHeader } from './AdminDashboard';
import { CertificateTemplateEditor } from './CertificateTemplateEditor';
import { ClubBadgesManager } from '../officer/ClubBadgesManager';
import { clubRepository } from '../../repositories/clubRepository';
import { useAuth } from '../../context/AuthContext';

import { PageLoader } from '../shared/PageLoader';
const ms = (t: any) => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() : 0);
const dateStr = (t: any) => (ms(t) ? new Date(ms(t)).toLocaleDateString([], { dateStyle: 'medium' }) : '—');

/** A club picker with logos, shared by the admin Certificates and Documents pages. */
export const ClubPicker: React.FC<{ clubs: Club[]; value: string; onChange: (id: string) => void }> = ({ clubs, value, onChange }) => (
    <TextField select size="small" label="Club" value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 260, background: 'var(--bg-card)' }}>
        {clubs.length === 0 && <MenuItem value="" disabled>No clubs yet</MenuItem>}
        {clubs.map((c) => (
            <MenuItem key={c.clubId} value={c.clubId}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, minWidth: 0 }}>
                    <Avatar src={clubLogo(c) || undefined} alt="" sx={{ width: 24, height: 24, fontSize: '0.75rem', fontWeight: 600, bgcolor: 'var(--indigo-soft)', color: 'var(--accent-text)' }}>
                        {(c.name || '?').trim()[0]?.toUpperCase()}
                    </Avatar>
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(c.name || '').trim()}</Box>
                </Box>
            </MenuItem>
        ))}
    </TextField>
);

/** Admin → Certificates: every club's issued certificates (download, share, revoke) and the campus design. */
export const AdminCertificatesPage: React.FC = () => {
    const [params, setParams] = useSearchParams();
    const tab = params.get('tab') === 'design' ? 'design' : params.get('tab') === 'badges' ? 'badges' : 'issued';
    const { user } = useAuth();
    const [fullClub, setFullClub] = useState<Club | null>(null);
    const [clubs, setClubs] = useState<Club[]>([]);
    const [clubId, setClubId] = useState('');
    const [events, setEvents] = useState<Event[]>([]);
    const [certs, setCerts] = useState<Certificate[] | null>(null);
    const [eventFilter, setEventFilter] = useState('all');
    const [search, setSearch] = useState('');
    const [revoke, setRevoke] = useState<Certificate | null>(null);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

    useEffect(() => {
        catalogService.getClubs().then((c) => {
            const sorted = [...c].sort((a, b) => (a.name || '').trim().localeCompare((b.name || '').trim()));
            setClubs(sorted);
            if (sorted[0]) setClubId((id) => id || sorted[0].clubId);
        }).catch(() => setClubs([]));
    }, []);

    // A club's certificates = certificates for that club's events (certificates store the event, not the club).
    useEffect(() => {
        if (!clubId) return;
        let cancelled = false;
        (async () => {
            setCerts(null);
            setEventFilter('all');
            try {
                const evs = await eventRepository.getEventsByClub(clubId);
                if (cancelled) return;
                setEvents(evs.sort((a, b) => ms(b.startTime) - ms(a.startTime)));
                const ids = evs.map((e) => e.eventId);
                const out: Certificate[] = [];
                for (let i = 0; i < ids.length; i += 30) {
                    const snap = await getDocs(query(collection(db, 'certificates'), where('eventId', 'in', ids.slice(i, i + 30))));
                    snap.docs.forEach((d) => out.push({ ...(d.data() as any), certificateId: d.id }));
                }
                if (!cancelled) setCerts(out.sort((a, b) => ms(b.generatedAt) - ms(a.generatedAt)));
            } catch (e: any) {
                console.error(e);
                if (!cancelled) { setCerts([]); setNotice({ ok: false, text: e?.message || 'Could not load certificates.' }); }
            }
        })();
        return () => { cancelled = true; };
    }, [clubId]);

    // The badge tool needs the full club record (its member list).
    useEffect(() => {
        if (!clubId || tab !== 'badges') return;
        setFullClub(null);
        clubRepository.getClubById(clubId).then(setFullClub).catch(() => setFullClub(null));
    }, [clubId, tab]);

    const eventName = useMemo(() => new Map(events.map((e) => [e.eventId, e.name])), [events]);
    const shown = (certs || []).filter((c) =>
        (eventFilter === 'all' || c.eventId === eventFilter)
        && (!search.trim() || `${c.studentName} ${c.verificationCode || ''}`.toLowerCase().includes(search.trim().toLowerCase())));
    const issuedEvents = useMemo(() => {
        const withCerts = new Set((certs || []).map((c) => c.eventId));
        return events.filter((e) => withCerts.has(e.eventId));
    }, [events, certs]);

    const doRevoke = async () => {
        if (!revoke) return;
        setBusy(true);
        try {
            await deleteDoc(doc(db, 'certificates', revoke.certificateId));
            audit('CERTIFICATE_REVOKED', 'EVENT', revoke.eventId, `Revoked ${revoke.studentName}'s certificate for ${revoke.eventName}`);
            setCerts((list) => (list || []).filter((c) => c.certificateId !== revoke.certificateId));
            setNotice({ ok: true, text: `Revoked ${revoke.studentName}'s certificate. Its verification link no longer works.` });
            setRevoke(null);
        } catch (e: any) {
            setNotice({ ok: false, text: e?.message || 'Could not revoke the certificate.' });
        } finally {
            setBusy(false);
        }
    };

    const copyLink = (c: Certificate) => {
        const url = `${window.location.origin}/verify/${c.certificateId}`;
        navigator.clipboard.writeText(url).then(() => setNotice({ ok: true, text: 'Verification link copied.' })).catch(() => setNotice({ ok: false, text: url }));
    };

    return (
        <Box>
            <AdminPageHeader icon={<CardMembership />} title="Badges & Certificates" subtitle="Every club's badges and issued certificates, and the campus certificate design" />
            <Tabs value={tab} onChange={(_, v) => setParams(v === 'issued' ? {} : { tab: v }, { replace: true })}
                sx={{ mb: 3, borderBottom: '2px solid var(--border-light)', '& .MuiTab-root': { textTransform: 'none', fontWeight: 600 } }}>
                <Tab value="issued" label="Issued certificates" />
                <Tab value="badges" label="Badges" />
                <Tab value="design" label="Certificate design" />
            </Tabs>

            {tab === 'design' ? <CertificateTemplateEditor /> : tab === 'badges' ? (
                <Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
                        <ClubPicker clubs={clubs} value={clubId} onChange={setClubId} />
                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Create, edit, award, take back or delete this club's badges.</Typography>
                    </Box>
                    {fullClub && user ? <ClubBadgesManager key={fullClub.clubId} club={fullClub} user={user} /> : <PageLoader inline minHeight={160} />}
                </Box>
            ) : (
                <GlassCard sx={{ p: { xs: 2, sm: 2.5 } }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mb: 2 }}>
                        <ClubPicker clubs={clubs} value={clubId} onChange={setClubId} />
                        <TextField select size="small" label="Event" value={eventFilter} onChange={(e) => setEventFilter(e.target.value)} sx={{ minWidth: 220 }}>
                            <MenuItem value="all">All events</MenuItem>
                            {issuedEvents.map((e) => <MenuItem key={e.eventId} value={e.eventId}>{e.name}</MenuItem>)}
                        </TextField>
                        <TextField size="small" placeholder="Student name or code" value={search} onChange={(e) => setSearch(e.target.value)}
                            InputProps={{ startAdornment: <Search fontSize="small" sx={{ mr: 0.5, color: 'var(--text-muted)' }} /> }} sx={{ flex: '1 1 200px' }} />
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>{certs ? `${shown.length} certificate${shown.length === 1 ? '' : 's'}` : ''}</Typography>
                    </Box>

                    {notice && <Alert severity={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)} sx={{ mb: 2 }}>{notice.text}</Alert>}

                    {certs === null ? <PageLoader inline minHeight={160} /> : shown.length === 0 ? (
                        <Typography sx={{ py: 5, textAlign: 'center', color: 'var(--text-muted)' }}>
                            {(certs || []).length === 0 ? 'This club has not issued any certificates yet.' : 'No certificates match this filter.'}
                        </Typography>
                    ) : (
                        <TableContainer>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        {['Student', 'Event', 'Event date', 'Issued', 'Code', ''].map((h) => (
                                            <TableCell key={h} sx={{ fontWeight: 600, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{h}</TableCell>
                                        ))}
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {shown.map((c) => (
                                        <TableRow key={c.certificateId} hover>
                                            <TableCell sx={{ fontWeight: 600 }}>{c.studentName || '—'}</TableCell>
                                            <TableCell sx={{ fontSize: '0.85rem' }}>{c.eventName || eventName.get(c.eventId) || '—'}</TableCell>
                                            <TableCell sx={{ fontSize: '0.82rem' }}>{dateStr(c.eventDate)}</TableCell>
                                            <TableCell sx={{ fontSize: '0.82rem' }}>{dateStr(c.generatedAt)}</TableCell>
                                            <TableCell sx={{ fontSize: '0.8rem', fontFamily: 'monospace' }}>{c.verificationCode || '—'}</TableCell>
                                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                                <Tooltip title="Download PDF"><IconButton size="small" aria-label={`Download ${c.studentName}'s certificate`} onClick={() => downloadCertificate(c).catch(() => setNotice({ ok: false, text: 'Could not create the PDF.' }))}><Download fontSize="small" /></IconButton></Tooltip>
                                                <Tooltip title="Copy verification link"><IconButton size="small" aria-label="Copy verification link" onClick={() => copyLink(c)}><LinkIcon fontSize="small" /></IconButton></Tooltip>
                                                <Tooltip title="Revoke"><IconButton size="small" aria-label={`Revoke ${c.studentName}'s certificate`} onClick={() => setRevoke(c)} sx={{ color: '#B42318' }}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                </GlassCard>
            )}

            <Dialog open={!!revoke} onClose={() => !busy && setRevoke(null)} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ fontWeight: 600 }}>Revoke this certificate?</DialogTitle>
                <DialogContent>
                    <Typography><strong>{revoke?.studentName}</strong>'s certificate for <strong>{revoke?.eventName}</strong> will be removed from their account, and its verification link will stop working. This can't be undone.</Typography>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setRevoke(null)} disabled={busy} sx={{ textTransform: 'none' }}>Cancel</Button>
                    <Button variant="contained" color="error" onClick={doRevoke} disabled={busy} sx={{ textTransform: 'none' }}>{busy ? 'Revoking…' : 'Revoke certificate'}</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};

