import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Avatar, Box, Button, Chip, Dialog, DialogContent, DialogTitle, IconButton, InputAdornment, Menu, MenuItem,
    Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { keyframes } from '@mui/system';
import { Close, Download, PictureAsPdf, Search, TableChart } from '@mui/icons-material';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { userRepository } from '../../repositories/userRepository';
import { Event, RSVPStatus, User } from '../../types';
import { downloadCsv, downloadPdfTable } from '../../utils/exportUtils';
import { PageLoader } from '../shared/PageLoader';

const pulse = keyframes`0%,100%{opacity:1}50%{opacity:.3}`;
const flash = keyframes`from{background-color:rgba(16,185,129,.22)}to{background-color:transparent}`;

type Filter = 'active' | 'CONFIRMED' | 'WAITLISTED' | 'CANCELLED' | 'all';
interface Row {
    id: string; studentId: string; status: RSVPStatus; waitlistPosition: number; registeredMs: number;
    name: string; collegeId: string; branch: string; email: string; phone: string; photo?: string;
}

const ms = (t: any) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : t ? new Date(t).getTime() : 0);
const when = (t: number) => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const STATUS: Record<RSVPStatus, { label: string; bg: string; fg: string }> = {
    [RSVPStatus.CONFIRMED]: { label: 'Confirmed', bg: 'rgba(16,185,129,.14)', fg: '#2F7A52' },
    [RSVPStatus.WAITLISTED]: { label: 'Waitlist', bg: 'rgba(245,158,11,.16)', fg: '#9A6A0E' },
    [RSVPStatus.CANCELLED]: { label: 'Cancelled', bg: 'rgba(148,163,184,.2)', fg: '#475569' },
};

/**
 * Club manager → event → Registrations. Live list of everyone who registered (updates as students
 * sign up or cancel, only while this is open), with search, status filters and CSV / PDF export.
 */
export const EventRegistrationsDialog: React.FC<{ event: Event | null; onClose: () => void; showAttendance?: boolean }> = ({ event, onClose, showAttendance }) => {
    // Who was checked in, and when (only loaded for the admin's report).
    const [present, setPresent] = useState<Map<string, number>>(new Map());
    useEffect(() => {
        setPresent(new Map());
        if (!event || !showAttendance) return;
        return onSnapshot(query(collection(db, 'attendance'), where('eventId', '==', event.eventId)),
            (snap) => setPresent(new Map(snap.docs.map((d) => [String(d.data().studentId), ms(d.data().timestamp)]))),
            (e) => console.error('Attendance listener failed:', e));
    }, [event, showAttendance]);
    const started = !!event && ms(event.startTime) <= Date.now();
    const attendanceOf = (r: { studentId: string; status: RSVPStatus }) =>
        present.has(r.studentId) ? 'Present' : started && r.status === RSVPStatus.CONFIRMED ? 'Absent' : '';
    const [regs, setRegs] = useState<Omit<Row, 'name' | 'collegeId' | 'branch' | 'email' | 'phone' | 'photo'>[] | null>(null);
    const [users, setUsers] = useState<Record<string, User>>({});
    const [filter, setFilter] = useState<Filter>('active');
    const [search, setSearch] = useState('');
    const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
    const [fresh, setFresh] = useState<Set<string>>(new Set());
    const seen = useRef<Set<string> | null>(null);

    useEffect(() => {
        if (!event) return;
        setRegs(null); setFilter('active'); setSearch(''); seen.current = null;
        const q = query(collection(db, 'eventRegistrations'), where('eventId', '==', event.eventId));
        return onSnapshot(q, (snap) => {
            const list = snap.docs.map((d) => {
                const x = d.data() as any;
                return { id: d.id, studentId: x.studentId, status: x.status as RSVPStatus, waitlistPosition: Number(x.waitlistPosition || 0), registeredMs: ms(x.registeredAt) };
            });
            // Highlight students who register while the list is open (not the first, possibly cached, load).
            if (snap.metadata.fromCache && !seen.current) { setRegs(list); return; }
            if (seen.current) {
                const added = list.filter((r) => !seen.current!.has(r.id)).map((r) => r.id);
                if (added.length) {
                    setFresh((s) => new Set([...s, ...added]));
                    setTimeout(() => setFresh((s) => { const n = new Set(s); added.forEach((a) => n.delete(a)); return n; }), 4000);
                }
            }
            seen.current = new Set(list.map((r) => r.id));
            setRegs(list);
        }, (e) => { console.error('Registrations listener failed:', e); setRegs([]); });
    }, [event]);

    // Student profiles (cached, batched 30 at a time).
    useEffect(() => {
        if (!regs) return;
        const missing = Array.from(new Set(regs.map((r) => r.studentId))).filter((id) => id && !users[id]);
        if (!missing.length) return;
        userRepository.getUsersByIds(missing).then((list) => setUsers((u) => {
            const n = { ...u };
            list.forEach((x) => { n[x.userId] = x; });
            return n;
        }));
    }, [regs]); // eslint-disable-line react-hooks/exhaustive-deps

    const rows: Row[] = useMemo(() => (regs || []).map((r) => {
        const u = users[r.studentId];
        const p: any = u?.profile || {};
        const name = [p.firstName, p.lastName].filter(Boolean).join(' ') || u?.displayName || 'Student';
        return {
            ...r, name, collegeId: p.collegeId || '', branch: p.branch || p.major || '', email: p.email || u?.email || '',
            phone: p.phoneNumber || '', photo: p.photoUrl,
        };
    }).sort((a, b) => b.registeredMs - a.registeredMs), [regs, users]);

    const counts = useMemo(() => ({
        CONFIRMED: rows.filter((r) => r.status === RSVPStatus.CONFIRMED).length,
        WAITLISTED: rows.filter((r) => r.status === RSVPStatus.WAITLISTED).length,
        CANCELLED: rows.filter((r) => r.status === RSVPStatus.CANCELLED).length,
    }), [rows]);

    const s = search.trim().toLowerCase();
    const shown = rows.filter((r) => {
        if (filter === 'active' && r.status === RSVPStatus.CANCELLED) return false;
        if (filter !== 'active' && filter !== 'all' && r.status !== filter) return false;
        return !s || [r.name, r.collegeId, r.branch, r.email].some((v) => v.toLowerCase().includes(s));
    });

    const HEADERS = ['S.No', 'Student ID', 'Student name', 'Branch', 'Email', 'Phone', 'Status', 'Waitlist position', 'Registered at', ...(showAttendance ? ['Attendance', 'Checked in at'] : [])];
    // A leading space keeps "+91 ..." as text in Excel (no formula, no visible apostrophe).
    const phoneCell = (p: string) => (/^\+[\d\s()-]+$/.test(p) ? ` ${p}` : p);
    const exportRows = () => shown.map((r, i) => [
        i + 1, r.collegeId, r.name, r.branch, r.email, phoneCell(r.phone), STATUS[r.status]?.label || r.status,
        r.status === RSVPStatus.WAITLISTED ? r.waitlistPosition : '', when(r.registeredMs),
        ...(showAttendance ? [attendanceOf(r), when(present.get(r.studentId) || 0)] : []),
    ]);
    const today = new Date();
    const localDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const fileBase = `${(event?.name || 'event').replace(/[^a-z0-9]+/gi, '_')}_registrations_${localDate}`;
    const doExport = (kind: 'csv' | 'pdf') => {
        setExportAnchor(null);
        if (kind === 'csv') downloadCsv(fileBase, HEADERS, exportRows());
        else downloadPdfTable(`${event?.name || 'Event'}: registered students (${shown.length})`, HEADERS.filter((h) => h !== 'Phone' && h !== 'Waitlist position' && h !== 'Checked in at'),
            exportRows().map((r) => [r[0], r[1], r[2], r[3], r[4], r[6], r[8], ...(showAttendance ? [r[9]] : [])]), `${fileBase}.pdf`);
    };

    const chip = (key: Filter, label: string, n?: number) => (
        <Chip key={key} label={n === undefined ? label : `${label} · ${n}`} onClick={() => setFilter(key)}
            color={filter === key ? 'primary' : 'default'} variant={filter === key ? 'filled' : 'outlined'} sx={{ fontWeight: 600 }} />
    );

    return (
        <Dialog open={!!event} onClose={onClose} maxWidth="lg" fullWidth scroll="paper">
            <DialogTitle sx={{ pr: 7, pb: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontWeight: 600, fontSize: '1.2rem' }}>Registered students</Typography>
                    <Chip size="small" icon={<Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#B42318', ml: '8px !important', animation: `${pulse} 1.4s ease-in-out infinite` }} />}
                        label="Live" sx={{ fontWeight: 600, bgcolor: 'rgba(239,68,68,.1)', color: '#B42318' }} />
                </Box>
                <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                    {event?.name}{event?.capacity ? ` · ${counts.CONFIRMED} of ${event.capacity} seats taken` : ''}
                </Typography>
                <IconButton aria-label="Close" onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}><Close /></IconButton>
            </DialogTitle>
            <DialogContent dividers>
                {regs === null ? <PageLoader inline minHeight={200} label="Loading registrations" /> : (
                    <>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 2 }}>
                            {chip('active', 'Registered', counts.CONFIRMED + counts.WAITLISTED)}
                            {chip('CONFIRMED', 'Confirmed', counts.CONFIRMED)}
                            {chip('WAITLISTED', 'Waitlist', counts.WAITLISTED)}
                            {chip('CANCELLED', 'Cancelled', counts.CANCELLED)}
                            {chip('all', 'All')}
                            <Box sx={{ flex: 1 }} />
                            <TextField size="small" placeholder="Search name, ID, branch, email" value={search} onChange={(e) => setSearch(e.target.value)}
                                InputProps={{ startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> }} sx={{ minWidth: { xs: '100%', sm: 280 } }} />
                            <Button variant="contained" startIcon={<Download />} disabled={!shown.length} onClick={(e) => setExportAnchor(e.currentTarget)} sx={{ textTransform: 'none', fontWeight: 600 }}>
                                Export ({shown.length})
                            </Button>
                            <Menu anchorEl={exportAnchor} open={!!exportAnchor} onClose={() => setExportAnchor(null)}>
                                <MenuItem onClick={() => doExport('csv')}><TableChart fontSize="small" sx={{ mr: 1 }} /> Excel / CSV (all details)</MenuItem>
                                <MenuItem onClick={() => doExport('pdf')}><PictureAsPdf fontSize="small" sx={{ mr: 1 }} /> PDF</MenuItem>
                            </Menu>
                        </Box>

                        {rows.length === 0 ? (
                            <Box sx={{ p: 5, textAlign: 'center', color: 'var(--text-muted)' }}>
                                <Typography sx={{ fontWeight: 600, mb: 0.5 }}>No registrations yet</Typography>
                                <Typography sx={{ fontSize: '0.9rem' }}>This list updates by itself as soon as a student registers.</Typography>
                            </Box>
                        ) : shown.length === 0 ? (
                            <Typography sx={{ p: 3, textAlign: 'center', color: 'var(--text-muted)' }}>Nothing matches this filter.</Typography>
                        ) : (
                            <TableContainer sx={{ border: '1px solid var(--line-strong)', borderRadius: '14px', maxHeight: '60vh' }}>
                                <Table size="small" stickyHeader>
                                    <TableHead>
                                        <TableRow>
                                            {['#', 'Student', 'Student ID', 'Branch', 'Email', 'Status', 'Registered at', ...(showAttendance ? ['Attendance'] : [])].map((h) => (
                                                <TableCell key={h} sx={{ fontWeight: 600, bgcolor: 'var(--bg-card)', whiteSpace: 'nowrap' }}>{h}</TableCell>
                                            ))}
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {shown.map((r, i) => (
                                            <TableRow key={r.id} hover sx={{ animation: fresh.has(r.id) ? `${flash} 4s ease-out` : undefined }}>
                                                <TableCell sx={{ color: 'var(--text-muted)' }}>{i + 1}</TableCell>
                                                <TableCell>
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2 }}>
                                                        <Avatar src={r.photo} sx={{ width: 30, height: 30, fontSize: '0.8rem', fontWeight: 600 }}>{r.name[0]}</Avatar>
                                                        <Typography sx={{ fontWeight: 600, fontSize: '0.88rem' }}>{r.name}</Typography>
                                                        {fresh.has(r.id) && <Chip size="small" label="New" color="success" sx={{ height: 18, fontSize: '0.65rem', fontWeight: 600 }} />}
                                                    </Box>
                                                </TableCell>
                                                <TableCell sx={{ fontFamily: 'monospace' }}>{r.collegeId || '–'}</TableCell>
                                                <TableCell>{r.branch || '–'}</TableCell>
                                                <TableCell><Tooltip title={r.phone ? `Phone: ${r.phone}` : ''}><span>{r.email || '–'}</span></Tooltip></TableCell>
                                                <TableCell>
                                                    <Chip size="small" label={r.status === RSVPStatus.WAITLISTED && r.waitlistPosition ? `Waitlist #${r.waitlistPosition}` : STATUS[r.status]?.label || r.status}
                                                        sx={{ fontWeight: 600, bgcolor: STATUS[r.status]?.bg, color: STATUS[r.status]?.fg }} />
                                                </TableCell>
                                                <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(r.registeredMs)}</TableCell>
                                                {showAttendance && <TableCell sx={{ fontWeight: 600, color: present.has(r.studentId) ? '#2F7A52' : 'var(--text-muted)' }}>{attendanceOf(r) || '–'}</TableCell>}
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        )}
                        <Typography sx={{ mt: 1.5, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            Newest first. The export includes the students shown with the current filter and search, with their phone number when they've added one.
                        </Typography>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
};
