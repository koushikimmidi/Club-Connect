import React, { useEffect, useRef, useState } from 'react';
import {
    Alert, Avatar, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Typography,
} from '@mui/material';
import { CheckCircle, Close, Info, Save, Warning } from '@mui/icons-material';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { QRScanner } from '../shared/QRScanner';
import { GradientButton } from '../shared/DesignSystem';
import { Event, User } from '../../types';
import { officerCheckIn, parseStudentQR, resolveStudentQr, saveAttendance } from '../../services/checkInService';
import { userRepository } from '../../repositories/userRepository';

interface Scanned { studentId: string; name: string; collegeId: string; status: 'present' | 'already' | 'walkin'; at: Date }

/**
 * Scan students' permanent attendance QRs for one event. Each valid scan is recorded straight away
 * (one record per student per event); "Save attendance" then notifies present and absent students
 * and opens feedback for those who attended.
 */
export const AttendanceScannerDialog: React.FC<{ event: Event | null; officer: User; open: boolean; onClose: () => void; onSaved?: () => void }> = ({
    event, officer, open, onClose, onSaved,
}) => {
    const [scanned, setScanned] = useState<Scanned[]>([]);
    const [registered, setRegistered] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);
    const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState<{ present: number; absent: number } | null>(null);
    const recent = useRef<{ token: string; at: number }>({ token: '', at: 0 });

    // Load who is registered and who is already checked in.
    useEffect(() => {
        if (!open || !event) return;
        setLast(null); setSaved(null);
        (async () => {
            try {
                const [regs, atts] = await Promise.all([
                    getDocs(query(collection(db, 'eventRegistrations'), where('eventId', '==', event.eventId))),
                    getDocs(query(collection(db, 'attendance'), where('eventId', '==', event.eventId))),
                ]);
                setRegistered(new Set(regs.docs.filter((d) => String(d.data().status).toUpperCase() === 'CONFIRMED').map((d) => String(d.data().studentId))));
                const ids = atts.docs.map((d) => String(d.data().studentId));
                const users = ids.length ? await userRepository.getUsersByIds(ids) : [];
                setScanned(users.map((u) => ({
                    studentId: u.userId, name: `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || u.email,
                    collegeId: u.profile?.collegeId || '', status: 'already' as const, at: new Date(),
                })));
            } catch (e) {
                console.error('Could not load attendance:', e);
            }
        })();
    }, [open, event]);

    const onScan = async (text: string) => {
        if (!event || busy) return;
        const token = parseStudentQR(text);
        if (!token) { setLast({ ok: false, text: 'Not a ClubConnect student QR. Ask the student to open "My attendance QR" on their dashboard.' }); return; }
        if (recent.current.token === token && Date.now() - recent.current.at < 4000) return;
        recent.current = { token, at: Date.now() };
        setBusy(true);
        try {
            const studentId = await resolveStudentQr(token);
            if (!studentId) { setLast({ ok: false, text: 'This QR is not linked to any ClubConnect account.' }); return; }
            const student = await userRepository.getUserById(studentId);
            if (!student) { setLast({ ok: false, text: 'Student account not found.' }); return; }
            const name = `${student.profile?.firstName || ''} ${student.profile?.lastName || ''}`.trim() || student.email;
            const { alreadyCheckedIn } = await officerCheckIn(event.eventId, studentId, officer.userId, 'QR_CODE');
            const status: Scanned['status'] = alreadyCheckedIn ? 'already' : registered.has(studentId) ? 'present' : 'walkin';
            setScanned((prev) => [{ studentId, name, collegeId: student.profile?.collegeId || '', status, at: new Date() }, ...prev.filter((p) => p.studentId !== studentId)]);
            setLast({ ok: true, text: alreadyCheckedIn ? `${name} was already checked in.` : `${name} checked in${status === 'walkin' ? ' (walk-in: not registered)' : ''}.` });
            setSaved(null);
        } catch (e: any) {
            console.error('Check-in failed:', e);
            setLast({ ok: false, text: e?.code === 'permission-denied' ? "You can only take attendance for your own club's events." : e?.message || 'Check-in failed. Try again.' });
        } finally {
            setBusy(false);
        }
    };

    const onSave = async () => {
        if (!event) return;
        setSaving(true);
        try {
            const r = await saveAttendance(event, officer.userId);
            setSaved(r);
            onSaved?.();
        } catch (e: any) {
            setLast({ ok: false, text: e?.message || 'Could not save attendance.' });
        } finally {
            setSaving(false);
        }
    };

    const absentCount = Array.from(registered).filter((id) => !scanned.some((s) => s.studentId === id)).length;

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ minWidth: 0 }}>
                    Attendance: {event?.name}
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {scanned.length} checked in · {registered.size} registered · {absentCount} not yet scanned
                    </Typography>
                </Box>
                <IconButton aria-label="Close" sx={{ ml: 'auto' }} onClick={onClose}><Close /></IconButton>
            </DialogTitle>
            <DialogContent>
                {open && <QRScanner onScan={onScan} paused={busy} height={260} />}
                {last && <Alert severity={last.ok ? 'success' : 'error'} sx={{ mt: 2 }}>{last.text}</Alert>}
                <Typography sx={{ fontWeight: 800, mt: 2.5, mb: 1 }}>Scanned students</Typography>
                {scanned.length === 0 ? (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Nobody yet. Point the camera at a student's dashboard QR.</Typography>
                ) : (
                    <Stack spacing={0.8} sx={{ maxHeight: 220, overflowY: 'auto' }}>
                        {scanned.map((s) => (
                            <Box key={s.studentId} sx={{ display: 'flex', alignItems: 'center', gap: 1.2, p: 1, border: '2px solid var(--border-light)', borderRadius: '10px' }}>
                                <Avatar sx={{ width: 30, height: 30, fontSize: '0.8rem', bgcolor: 'var(--indigo)' }}>{s.name[0]}</Avatar>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography noWrap sx={{ fontWeight: 700, fontSize: '0.88rem' }}>{s.name}</Typography>
                                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{s.collegeId ? `ID ${s.collegeId}` : ''}</Typography>
                                </Box>
                                {s.status === 'present' && <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: '#1fa89f', fontWeight: 800, fontSize: '0.78rem' }}><CheckCircle fontSize="small" /> Present</Box>}
                                {s.status === 'walkin' && <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: '#b07800', fontWeight: 800, fontSize: '0.78rem' }}><Warning fontSize="small" /> Walk-in</Box>}
                                {s.status === 'already' && <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontWeight: 800, fontSize: '0.78rem' }}><Info fontSize="small" /> Recorded</Box>}
                            </Box>
                        ))}
                    </Stack>
                )}
                {saved && (
                    <Alert severity="success" sx={{ mt: 2 }}>
                        Attendance saved: {saved.present} present, {saved.absent} absent. Students were notified, and feedback is open for everyone who attended.
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ p: 2.5 }}>
                <Button onClick={onClose}>Close</Button>
                <GradientButton startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <Save />} disabled={saving || !event} onClick={onSave}>
                    Save attendance
                </GradientButton>
            </DialogActions>
        </Dialog>
    );
};
