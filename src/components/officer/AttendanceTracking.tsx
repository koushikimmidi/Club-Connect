// AttendanceTracking.tsx
import { issueCertificatesForEvent } from '../../services/certificateTemplateService';
import { QRScanner } from '../shared/QRScanner';
import { officerCheckIn, parseStudentQR, resolveStudentQr, saveAttendance } from '../../services/checkInService';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
    Typography, Box, Grid, Avatar, List, ListItem, ListItemAvatar, ListItemText, IconButton, Alert, Divider, Dialog, DialogTitle, DialogContent, Button, Tabs, Tab, Chip, LinearProgress, Stack, MenuItem,
} from '@mui/material';
import {
    QrCodeScanner,
    CheckCircle,
    PersonSearch,
    RadioButtonUnchecked,
    Close,
    ArrowBack,
    HowToReg,
    Input,
} from '@mui/icons-material';
import { GlassCard, GradientButton, StyledInput } from '../shared/DesignSystem';
import { eventRepository } from '../../repositories/eventRepository';
import { clubRepository } from '../../repositories/clubRepository';
import { rsvpRepository } from '../../repositories/rsvpRepository';
import { userRepository } from '../../repositories/userRepository';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Event, User, RSVP, RSVPStatus, AttendanceRecord, UserRole } from '../../types';
import { Timestamp } from 'firebase/firestore';

import { isCampusEvent } from '../../utils/eventUtils';
import { PageLoader } from '../shared/PageLoader';
export const AttendanceTracking: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();
    const { eventId } = useParams<{ eventId: string }>();

    // Database states
    const [event, setEvent] = useState<Event | null>(null);
    const [rsvps, setRsvps] = useState<RSVP[]>([]);
    const [students, setStudents] = useState<Record<string, User>>({});
    const [attendance, setAttendance] = useState<Record<string, boolean>>({});
    const [allStudents, setAllStudents] = useState<User[]>([]);
    
    // UI states
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [scannerOpen, setScannerOpen] = useState(false);
    const [activeTab, setActiveTab] = useState(0);

    // Instant check-in inputs
    const [instantInput, setInstantInput] = useState('');
    const [walkinStudentId, setWalkinStudentId] = useState('');

    useEffect(() => {
        const fetchAttendanceData = async () => {
            if (!eventId) return;
            try {
                // Event details
                const eventData = await eventRepository.getEventById(eventId);
                setEvent(eventData);

                // Registered RSVPs
                const eventRsvps = await rsvpRepository.getRSVPsByEvent(eventId);
                const confirmedRsvps = eventRsvps.filter(r => r.status === RSVPStatus.CONFIRMED);
                setRsvps(confirmedRsvps);

                // Student profiles mapped
                const studentData = await Promise.all(
                    confirmedRsvps.map(r => userRepository.getUserById(r.studentId))
                );
                const studentMap: Record<string, User> = {};
                studentData.forEach(s => { if (s) studentMap[s.userId] = s; });
                setStudents(studentMap);

                // Attendance logs
                const records = await attendanceRepository.getAttendanceByEvent(eventId);
                const attendanceMap: Record<string, boolean> = {};
                records.forEach((r: AttendanceRecord) => { attendanceMap[r.studentId] = true; });
                setAttendance(attendanceMap);

                // Walk-in candidates: members of the event's club (not the whole university,
                // which would cost 5,000+ reads). Anyone else is looked up by email/ID on demand.
                try {
                    const ev = await eventRepository.getEventById(eventId);
                    const club = ev?.clubId ? await clubRepository.getClubById(ev.clubId) : null;
                    const memberIds = club?.memberIds || [];
                    const members = await userRepository.getUsersByIds(memberIds.slice(0, 500));
                    setAllStudents(members.filter(u => u.role === UserRole.STUDENT));
                } catch (e) {
                    console.error('Error loading club members for walk-ins:', e);
                }
            } catch (error) {
                console.error('Error fetching attendance data:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchAttendanceData();
    }, [eventId]);

    const handleCheckIn = async (studentId: string) => {
        if (!eventId || !user) return;
        try {
            await officerCheckIn(eventId, studentId, user.userId, 'MANUAL');
            setAttendance(prev => ({ ...prev, [studentId]: true }));
            
            const student = students[studentId] || allStudents.find(s => s.userId === studentId);
            const name = student ? `${student.profile.firstName} ${student.profile.lastName}` : 'Student';
            showToast(`${name} checked in successfully!`, 'success');
        } catch (error) {
            console.error('Error checking in:', error);
            showToast('Failed to register check-in.', 'error');
        }
    };

    // Finalise: notify present / absent students and open feedback for attendees.
    const [savingAtt, setSavingAtt] = useState(false);
    const handleSaveAttendance = async () => {
        if (!eventId || !event || !user) return;
        setSavingAtt(true);
        try {
            const r = await saveAttendance({ eventId, name: event.name }, user.userId);
            showToast(`Attendance saved: ${r.present} present, ${r.absent} absent. Students were notified and feedback is open.`, 'success');
        } catch (e: any) {
            showToast(e?.message || 'Could not save attendance.', 'error');
        } finally {
            setSavingAtt(false);
        }
    };

    // Issue certificates now for everyone checked in (the Worker also does this nightly)
    const [issuing, setIssuing] = useState(false);
    const handleIssueCertificates = async () => {
        if (!eventId || !event) return;
        const ids = Object.keys(attendance).filter(id => attendance[id]);
        if (ids.length === 0) return;
        if (!window.confirm(`Issue certificates to ${ids.length} checked-in student(s)?`)) return;
        setIssuing(true);
        try {
            const known: Record<string, User> = { ...students };
            allStudents.forEach(s => { known[s.userId] = s; });
            const missing = ids.filter(id => !known[id]);
            (await userRepository.getUsersByIds(missing)).forEach(u => { known[u.userId] = u; });
            const club = event.clubId ? await clubRepository.getClubById(event.clubId) : null;
            const count = await issueCertificatesForEvent({
                eventId,
                eventName: event.name,
                clubName: club?.name || event.clubName || '',
                eventDate: event.startTime,
                templateId: event.clubId ? `club_${event.clubId}` : 'default',
                attendees: ids.map(id => ({
                    userId: id,
                    name: `${known[id]?.profile?.firstName || ''} ${known[id]?.profile?.lastName || ''}`.trim() || known[id]?.email || 'Student',
                })),
            });
            showToast(count > 0 ? `Issued ${count} certificate(s). Students were notified.` : 'Everyone already has a certificate.', 'success');
        } catch (e: any) {
            console.error('Issuing certificates failed:', e);
            showToast(e?.message || 'Could not issue certificates.', 'error');
        } finally {
            setIssuing(false);
        }
    };

    // Camera scan of a student's permanent attendance QR (shown on their dashboard)
    const [scanBusy, setScanBusy] = useState(false);
    const [lastScan, setLastScan] = useState<{ name: string; ok: boolean; msg: string } | null>(null);
    const lastTokenRef = React.useRef<{ token: string; at: number }>({ token: '', at: 0 });

    const handleScan = async (text: string) => {
        if (!eventId || !user || scanBusy) return;
        const token = parseStudentQR(text);
        if (!token) {
            setLastScan({ name: '', ok: false, msg: 'Not a ClubConnect student QR. Ask the student to open their dashboard.' });
            return;
        }
        // The camera reads the same code many times a second: ignore repeats for 4 seconds.
        if (lastTokenRef.current.token === token && Date.now() - lastTokenRef.current.at < 4000) return;
        lastTokenRef.current = { token, at: Date.now() };
        setScanBusy(true);
        try {
            const studentId = await resolveStudentQr(token);
            if (!studentId) {
                setLastScan({ name: '', ok: false, msg: 'This QR is not linked to any ClubConnect account.' });
                return;
            }
            let student: User | undefined = students[studentId] || allStudents.find(s => s.userId === studentId);
            if (!student) {
                student = (await userRepository.getUserById(studentId)) || undefined;
            }
            if (!student) {
                setLastScan({ name: '', ok: false, msg: 'Student not found.' });
                return;
            }
            const name = `${student.profile?.firstName || ''} ${student.profile?.lastName || ''}`.trim() || student.email;
            const { alreadyCheckedIn } = await officerCheckIn(eventId, studentId, user.userId, 'QR_CODE');
            setAttendance(prev => ({ ...prev, [studentId]: true }));
            if (!students[studentId]) {
                const found = student;
                setStudents(prev => ({ ...prev, [studentId]: found }));
            }
            const registered = rsvps.some(r => r.studentId === studentId);
            setLastScan({
                name,
                ok: true,
                msg: alreadyCheckedIn
                    ? 'was already checked in'
                    : registered ? 'checked in' : 'checked in (walk-in: not registered for this event)',
            });
        } catch (error: any) {
            console.error('Scan check-in failed:', error);
            setLastScan({ name: '', ok: false, msg: error?.message || 'Check-in failed.' });
        } finally {
            setScanBusy(false);
        }
    };

    const handleInstantCheckIn = async (e: React.FormEvent) => {
        e.preventDefault();
        const value = instantInput.trim();
        if (!value || !eventId || !user) return;

        // Search loaded club members first, then look the student up directly (1 read)
        let found = allStudents.find(s =>
            s.userId.toLowerCase() === value.toLowerCase() ||
            (s.email || '').toLowerCase() === value.toLowerCase()
        );
        if (!found) {
            try {
                found = value.includes('@')
                    ? (await userRepository.getUserByEmail(value.toLowerCase())) || (await userRepository.getUserByEmail(value)) || undefined
                    : (await userRepository.getUserByCollegeId(value)) || (await userRepository.getUserById(value)) || undefined;
                if (found) {
                    const extra = found;
                    setAllStudents(prev => (prev.some(p => p.userId === extra.userId) ? prev : [...prev, extra]));
                }
            } catch (lookupErr) {
                console.error('Student lookup failed:', lookupErr);
            }
        }

        if (!found) {
            showToast('Student not found in university directory.', 'error');
            return;
        }

        const sid = found.userId;
        const name = `${found.profile.firstName} ${found.profile.lastName}`;

        if (attendance[sid]) {
            showToast(`${name} is already checked in.`, 'info');
            setInstantInput('');
            return;
        }

        const hasRsvp = rsvps.some(r => r.studentId === sid);
        if (hasRsvp) {
            await handleCheckIn(sid);
        } else {
            // Auto Walk-in registration
            await handleWalkInCheckIn(sid, found);
        }
        setInstantInput('');
    };

    const handleWalkInCheckIn = async (studentId: string, known?: User) => {
        if (!eventId || !user || !studentId) return;
        try {
            // `known` is a student just looked up, who isn't in the loaded club list yet.
            const student = known || allStudents.find(s => s.userId === studentId);
            if (!student) return;

            // 1. Create RSVP
            const rsvpId = `walkin-${Date.now()}`;
            const newRsvp: RSVP = {
                rsvpId,
                eventId,
                studentId,
                status: RSVPStatus.CONFIRMED,
                waitlistPosition: 0,
                registeredAt: Timestamp.now(),
            };
            await rsvpRepository.createRSVP(newRsvp);

            // 2. Log attendance
            await officerCheckIn(eventId, studentId, user.userId, 'MANUAL');

            // 3. Update states
            setRsvps(prev => [...prev, newRsvp]);
            setStudents(prev => ({ ...prev, [studentId]: student }));
            setAttendance(prev => ({ ...prev, [studentId]: true }));
            setWalkinStudentId('');
            showToast(`Registered and checked in walk-in student: ${student.profile.firstName} ${student.profile.lastName}`, 'success');
        } catch (error) {
            console.error('Walk-in error:', error);
            showToast('Failed to check in walk-in student.', 'error');
        }
    };

    if (loading) return <PageLoader />;
    if (!event) return <Alert severity="error">Event not found.</Alert>;

    // Walk-in filter list
    const rsvpStudentIds = new Set(rsvps.map(r => r.studentId));
    const walkinCandidates = allStudents.filter(s => !rsvpStudentIds.has(s.userId));

    // Stats calculations
    const checkedInCount = Object.keys(attendance).length;
    const walkinCount = rsvps.filter(r => r.rsvpId.startsWith('walkin-')).length;
    const rsvpConversion = rsvps.length > 0 ? Math.round((checkedInCount / rsvps.length) * 100) : 0;

    // Filter RSVP list
    const filteredRsvps = rsvps.filter(r => {
        const student = students[r.studentId];
        if (!student) return false;
        const name = `${student.profile.firstName} ${student.profile.lastName}`.toLowerCase();
        const matchesSearch = name.includes(search.toLowerCase()) || student.email.toLowerCase().includes(search.toLowerCase());
        
        if (!matchesSearch) return false;

        const isCheckedIn = attendance[r.studentId];
        if (activeTab === 1) return isCheckedIn; // Checked-In tab
        if (activeTab === 2) return !isCheckedIn; // Absent tab
        return true; // All tab
    });

    return (
        <Box>
            {/* Header */}
            <Box sx={{ mb: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <IconButton onClick={() => navigate(user?.role === UserRole.ADMINISTRATOR ? '/admin/events' : '/officer/events')} sx={{ color: 'var(--text-main)', border: '1px solid var(--border-glass)' }}>
                        <ArrowBack />
                    </IconButton>
                    <Box>
                        <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5 }}>Event Attendance Center</Typography>
                        <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
                            {event.name} &nbsp;·&nbsp; {event.startTime.toDate().toLocaleDateString(undefined, { dateStyle: 'long' })}
                        </Typography>
                    </Box>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    <Button variant="outlined" disabled={issuing || Object.keys(attendance).length === 0} onClick={handleIssueCertificates} sx={{ textTransform: 'none' }}>
                        {issuing ? 'Issuing…' : 'Issue certificates'}
                    </Button>
                    <Button variant="outlined" disabled={savingAtt} onClick={handleSaveAttendance} sx={{ textTransform: 'none' }}>
                        {savingAtt ? 'Saving…' : 'Save attendance'}
                    </Button>
                    <GradientButton startIcon={<QrCodeScanner />} onClick={() => setScannerOpen(true)}>
                        Launch Live Scanner
                    </GradientButton>
                </Box>
            </Box>

            {/* Stats Summary Slot */}
            <Grid container spacing={3} sx={{ mb: 4 }}>
                <Grid item xs={12} sm={4}>
                    <GlassCard sx={{ p: 2.5, textAlign: 'center', border: '1px solid var(--border-glass)' }}>
                        <Typography variant="h3" sx={{ fontWeight: 600, color: 'var(--accent-text)', mb: 0.5 }}>
                            {checkedInCount} / {rsvps.length}
                        </Typography>
                        <Typography variant="body2" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>Total Checked In</Typography>
                        <LinearProgress 
                            variant="determinate" 
                            value={rsvpConversion} 
                            sx={{ mt: 2, height: 6, borderRadius: 3, bgcolor: 'rgba(0,0,0,0.05)' }} 
                        />
                    </GlassCard>
                </Grid>
                <Grid item xs={12} sm={4}>
                    <GlassCard sx={{ p: 2.5, textAlign: 'center', border: '1px solid var(--border-glass)' }}>
                        <Typography variant="h3" sx={{ fontWeight: 600, color: 'var(--accent-gold)', mb: 0.5 }}>
                            {walkinCount}
                        </Typography>
                        <Typography variant="body2" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>Walk-In Attendees</Typography>
                        <Box sx={{ mt: 2.5, height: 6, width: '100%' }} />
                    </GlassCard>
                </Grid>
                <Grid item xs={12} sm={4}>
                    <GlassCard sx={{ p: 2.5, textAlign: 'center', border: '1px solid var(--border-glass)' }}>
                        <Typography variant="h3" sx={{ fontWeight: 600, color: '#2F7A52', mb: 0.5 }}>
                            {rsvpConversion}%
                        </Typography>
                        <Typography variant="body2" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>Attendance Rate</Typography>
                        <Box sx={{ mt: 2.5, height: 6, width: '100%' }} />
                    </GlassCard>
                </Grid>
            </Grid>

            {/* Main Interactive Slot Container */}
            <Grid container spacing={4}>
                {/* Left Column: Instant controls slot */}
                <Grid item xs={12} md={5}>
                    <Stack spacing={3}>
                        {/* Instant check-in slot */}
                        <GlassCard sx={{ p: 3, border: '1px solid var(--border-glass)' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                                <Input sx={{ color: 'var(--accent-text)' }} />
                                <Typography variant="h6" sx={{ fontWeight: 600 }}>Instant ID / Email Check-In</Typography>
                            </Box>
                            <form onSubmit={handleInstantCheckIn}>
                                <Typography variant="body2" sx={{ color: 'var(--text-secondary)', mb: 2 }}>
                                    Search by student ID or registered email address to check them in instantly.
                                </Typography>
                                <StyledInput 
                                    fullWidth
                                    placeholder="e.g. 101 or sarah.johnson@university.edu"
                                    value={instantInput}
                                    onChange={e => setInstantInput(e.target.value)}
                                    sx={{ mb: 2 }}
                                />
                                <GradientButton fullWidth type="submit" disabled={!instantInput.trim()}>
                                    Check In Student
                                </GradientButton>
                            </form>
                        </GlassCard>

                        {/* Walk-in slot: lists the club's members, so it doesn't apply to campus events (use the box above). */}
                        {!isCampusEvent(event) && <GlassCard sx={{ p: 3, border: '1px solid var(--border-glass)' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                                <HowToReg sx={{ color: 'var(--accent-text)' }} />
                                <Typography variant="h6" sx={{ fontWeight: 600 }}>Walk-In Registration</Typography>
                            </Box>
                            <Typography variant="body2" sx={{ color: 'var(--text-secondary)', mb: 2 }}>
                                Register and check in walk-in students who did not RSVP beforehand.
                            </Typography>
                            <StyledInput
                                select
                                fullWidth
                                label="Search Student Directory"
                                value={walkinStudentId}
                                onChange={e => setWalkinStudentId(e.target.value)}
                                sx={{ mb: 2 }}
                            >
                                <MenuItem value=""><em>Select student...</em></MenuItem>
                                {walkinCandidates.map(s => (
                                    <MenuItem key={s.userId} value={s.userId}>
                                        {s.profile.firstName} {s.profile.lastName} ({s.email})
                                    </MenuItem>
                                ))}
                            </StyledInput>
                            <Button 
                                fullWidth 
                                variant="contained"
                                onClick={() => handleWalkInCheckIn(walkinStudentId)}
                                disabled={!walkinStudentId}
                                sx={{ 
                                    textTransform: 'none', 
                                    bgcolor: 'var(--accent-gold)', 
                                    fontWeight: 600, 
                                    borderRadius: '8px',
                                    color: 'white',
                                    '&:hover': { bgcolor: 'rgba(245,165,36,0.9)' }
                                }}
                            >
                                Register & Check In
                            </Button>
                        </GlassCard>}
                    </Stack>
                </Grid>

                {/* Right Column: Searchable attendee directories list */}
                <Grid item xs={12} md={7}>
                    {/* Search Input bar */}
                    <Box sx={{ mb: 3 }}>
                        <StyledInput
                            fullWidth
                            placeholder="Search attendee by name or email..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            InputProps={{ startAdornment: <PersonSearch sx={{ mr: 1, color: 'var(--text-dim)' }} /> }}
                        />
                    </Box>

                    {/* Directory Tabs */}
                    <Box sx={{ borderBottom: 1, borderColor: 'var(--border-glass)', mb: 2 }}>
                        <Tabs 
                            value={activeTab} 
                            onChange={(_, val) => setActiveTab(val)}
                            textColor="inherit"
                            sx={{
                                '& .MuiTabs-indicator': {
                                    bgcolor: 'var(--primary)'
                                }
                            }}
                        >
                            <Tab label="All RSVPs" sx={{ textTransform: 'none', fontWeight: 600 }} />
                            <Tab label={`Checked-In (${checkedInCount})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
                            <Tab label={`Absent (${Math.max(0, rsvps.length - checkedInCount)})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
                        </Tabs>
                    </Box>

                    {/* Attendee List */}
                    <GlassCard sx={{ p: 0, border: '1px solid var(--border-glass)' }}>
                        <List sx={{ p: 0 }}>
                            {filteredRsvps.length > 0 ? (
                                filteredRsvps.map((rsvp, idx) => {
                                    const student = students[rsvp.studentId];
                                    const isCheckedIn = attendance[rsvp.studentId];
                                    const isWalkin = rsvp.rsvpId.startsWith('walkin-');

                                    return (
                                        <React.Fragment key={rsvp.rsvpId}>
                                            <ListItem
                                                secondaryAction={
                                                    isCheckedIn ? (
                                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                            <Chip 
                                                                label={isWalkin ? "Walk-In" : "Checked-In"} 
                                                                size="small" 
                                                                color="success" 
                                                                sx={{ fontWeight: 600, fontSize: '0.65rem', height: 20 }} 
                                                            />
                                                            <IconButton disabled sx={{ color: '#2F7A52' }}>
                                                                <CheckCircle />
                                                            </IconButton>
                                                        </Box>
                                                    ) : (
                                                        <IconButton 
                                                            onClick={() => handleCheckIn(rsvp.studentId)} 
                                                            sx={{ color: 'var(--text-dim)', '&:hover': { color: 'var(--accent-text)' } }}
                                                            title="Mark Present"
                                                        >
                                                            <RadioButtonUnchecked />
                                                        </IconButton>
                                                    )
                                                }
                                            >
                                                <ListItemAvatar>
                                                    <Avatar sx={{ 
                                                        bgcolor: isCheckedIn ? 'var(--primary-glow)' : 'rgba(0,0,0,0.03)', 
                                                        color: isCheckedIn ? 'var(--primary)' : 'var(--text-dim)',
                                                        fontWeight: 600
                                                    }}>
                                                        {student?.profile.firstName ? student.profile.firstName[0].toUpperCase() : '?'}
                                                    </Avatar>
                                                </ListItemAvatar>
                                                <ListItemText
                                                    primary={`${student?.profile.firstName} ${student?.profile.lastName}`}
                                                    secondary={student?.email}
                                                    primaryTypographyProps={{ 
                                                        fontWeight: 600, 
                                                        color: isCheckedIn ? 'var(--text-dim)' : 'var(--text-main)',
                                                        fontSize: '0.92rem'
                                                    }}
                                                    secondaryTypographyProps={{
                                                        fontSize: '0.8rem'
                                                    }}
                                                />
                                            </ListItem>
                                            {idx < filteredRsvps.length - 1 && <Divider sx={{ borderColor: 'var(--border-glass)' }} />}
                                        </React.Fragment>
                                    );
                                })
                            ) : (
                                <Box sx={{ p: 5, textAlign: 'center', color: 'var(--text-muted)', fontWeight: 500 }}>
                                    No attendees match current filter criteria.
                                </Box>
                            )}
                        </List>
                    </GlassCard>
                </Grid>
            </Grid>

            {/* QR attendance: scan each student's permanent QR */}
            <Dialog
                open={scannerOpen}
                onClose={() => setScannerOpen(false)}
                fullWidth
                maxWidth="sm"
                PaperProps={{ sx: { borderRadius: 4, background: 'var(--bg-main)', border: '1px solid var(--border-glass)' } }}
            >
                <DialogTitle sx={{ fontWeight: 600, color: 'var(--text-main)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    Scan student QR
                    <IconButton onClick={() => setScannerOpen(false)}><Close /></IconButton>
                </DialogTitle>
                <DialogContent>
                    <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.85rem', mb: 1.5 }}>
                        Ask each student to open their <strong>dashboard</strong> and show <strong>My attendance QR</strong>. Hold it in front of the camera; you'll see their name when they're checked in for <strong>{event.name}</strong>.
                    </Typography>
                    {scannerOpen && <QRScanner onScan={handleScan} paused={scanBusy} />}
                    {lastScan && (
                        <Alert severity={lastScan.ok ? 'success' : 'error'} sx={{ mt: 2 }}>
                            {lastScan.ok ? <><strong>{lastScan.name}</strong> {lastScan.msg}</> : lastScan.msg}
                        </Alert>
                    )}
                </DialogContent>
            </Dialog>

            <style>{`
                @keyframes scanLine {
                    0% { top: 0% }
                    50% { top: 100% }
                    100% { top: 0% }
                }
            `}</style>
        </Box>
    );
};
