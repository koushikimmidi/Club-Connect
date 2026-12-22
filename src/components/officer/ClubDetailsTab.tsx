import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert, Avatar, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton,
    MenuItem, Stack, Tooltip, Typography,
} from '@mui/material';
import { CameraAlt, Close, Email, EventAvailable, Groups, MeetingRoom, PersonAdd, Refresh, Search } from '@mui/icons-material';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { GlassCard, GradientButton, StyledInput } from '../shared/DesignSystem';
import { Booking, BookingStatus, Club, ClubInvite, ClubRole, User, Venue } from '../../types';
import { uploadImage } from '../../services/uploadService';
import { cancelInvite, createInvite, emailInvite, InviteError, listClubInvites } from '../../services/clubInviteService';
import { venueBookingService, VenueConflictError, AvailabilityResult } from '../../services/venueBookingService';
import { APPROVAL_MESSAGE, ROLE_LABELS, clubRoleOf, invitableRoles, needsPresidentApproval } from '../../utils/clubPermissions';
import { requestApproval } from '../../services/clubApprovalService';
import { Timestamp } from 'firebase/firestore';
import { catalogService } from '../../services/catalogService';
import { VenueAvailabilityDialog } from './VenueAvailabilityDialog';

const ROLE_CARDS: { role: ClubRole; desc: string }[] = [
    { role: ClubRole.VICE_PRESIDENT, desc: 'Creates events and invites Secretary, Treasurer and Members' },
    { role: ClubRole.SECRETARY, desc: 'Edits events, takes attendance, runs engagements' },
    { role: ClubRole.TREASURER, desc: 'Takes attendance and views reports' },
    { role: ClubRole.MEMBER, desc: 'Regular club member (student portal)' },
];

const STATUS_CHIP: Record<string, { label: string; bg: string }> = {
    PENDING: { label: 'Pending', bg: 'var(--sun)' },
    ACCEPTED: { label: 'Accepted', bg: 'var(--mint)' },
    DECLINED: { label: 'Declined', bg: 'var(--coral-soft)' },
    CANCELLED: { label: 'Cancelled', bg: 'var(--paper-deep)' },
    [BookingStatus.CONFIRMED]: { label: 'Approved', bg: 'var(--mint)' },
    [BookingStatus.REJECTED]: { label: 'Rejected', bg: 'var(--coral-soft)' },
};
const Status: React.FC<{ s: string }> = ({ s }) => {
    const c = STATUS_CHIP[s] || { label: s, bg: 'var(--paper-deep)' };
    return <Chip size="small" label={c.label} sx={{ bgcolor: c.bg, color: 'var(--ink)', border: '1px solid var(--line-strong)', fontWeight: 600 }} />;
};
const fmt = (t: any) => (t?.toDate ? t.toDate() : new Date(t)).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Club Details (Create Content → first tab): the club's details from the manager's sign-up (read-only),
 * its logo, role invitations and venue requests for club meetings.
 */
export const ClubDetailsTab: React.FC<{
    clubs: Club[]; venues: Venue[]; user: User; isAdmin: boolean; onClubUpdated?: (club: Club) => void;
    showToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}> = ({ clubs, venues, user, isAdmin, onClubUpdated, showToast }) => {
    const [clubId, setClubId] = useState(clubs[0]?.clubId || '');
    useEffect(() => { if (!clubId && clubs[0]) setClubId(clubs[0].clubId); }, [clubs, clubId]);
    const club = clubs.find((c) => c.clubId === clubId) || null;
    const myRole = isAdmin ? ClubRole.PRESIDENT : clubRoleOf(club, user.userId);
    const allowedRoles = invitableRoles(club, user.userId, isAdmin);

    // ── Logo ──
    const fileRef = useRef<HTMLInputElement>(null);
    const [logo, setLogo] = useState<string>('');
    const [uploading, setUploading] = useState(false);
    useEffect(() => { setLogo((club as any)?.logo || ''); }, [club]);
    const onLogo = async (file: File) => {
        if (!club) return;
        if (!file.type.startsWith('image/')) { showToast('Please choose an image (PNG or JPG).', 'error'); return; }
        if (file.size > 2 * 1024 * 1024) { showToast('The image must be 2 MB or smaller.', 'error'); return; }
        setUploading(true);
        try {
            const { url } = await uploadImage(file, `clubs/${club.clubId}`, { maxDimension: 512 });
            await updateDoc(doc(db, 'clubs', club.clubId), { logo: url });
            setLogo(url);
            catalogService.invalidate();
            onClubUpdated?.({ ...club, logo: url } as any);
            showToast('Club logo updated.', 'success');
        } catch (e: any) {
            console.error(e);
            showToast(e?.message || 'Could not upload the logo.', 'error');
        } finally {
            setUploading(false);
        }
    };

    // ── Invitations ──
    const [invites, setInvites] = useState<ClubInvite[]>([]);
    const [invLoading, setInvLoading] = useState(false);
    const loadInvites = useCallback(async () => {
        if (!club) return;
        setInvLoading(true);
        try { setInvites(await listClubInvites(club.clubId)); } catch (e) { console.error(e); } finally { setInvLoading(false); }
    }, [club]);
    useEffect(() => { loadInvites(); }, [loadInvites]);

    const [inviteRole, setInviteRole] = useState<ClubRole | null>(null);
    const [invEmail, setInvEmail] = useState('');
    const [invId, setInvId] = useState('');
    const [invBusy, setInvBusy] = useState(false);
    const [invError, setInvError] = useState('');
    const openInvite = (role: ClubRole) => { setInviteRole(role); setInvEmail(''); setInvId(''); setInvError(''); };
    const sendInvite = async () => {
        if (!club || !inviteRole) return;
        setInvBusy(true);
        setInvError('');
        try {
            const inv = await createInvite({ club, inviter: user, isAdmin, role: inviteRole, email: invEmail, collegeId: invId });
            const mail = await emailInvite(inv.inviteId);
            setInviteRole(null);
            showToast(mail.sent
                ? `Invitation emailed to ${inv.studentEmail}. They'll also see it in their notifications.`
                : `Invitation sent to ${inv.studentName}'s notifications. ${mail.reason || ''}`, 'success');
            loadInvites();
        } catch (e: any) {
            setInvError(e instanceof InviteError ? e.message : e?.code === 'permission-denied'
                ? "You don't have permission to send this invitation."
                : e?.message || 'Could not send the invitation.');
        } finally {
            setInvBusy(false);
        }
    };
    const onCancel = async (inv: ClubInvite) => {
        if (!window.confirm(`Cancel the invitation for ${inv.studentName}?`)) return;
        try { await cancelInvite(inv.inviteId); loadInvites(); showToast('Invitation cancelled.', 'success'); } catch (e: any) { showToast(e?.message || 'Could not cancel.', 'error'); }
    };
    const onResend = async (inv: ClubInvite) => {
        const r = await emailInvite(inv.inviteId);
        showToast(r.sent ? `Email sent to ${inv.studentEmail}.` : r.reason || 'Email not sent.', r.sent ? 'success' : 'warning');
    };

    // ── Venue requests (club meetings) ──
    const [venueId, setVenueId] = useState('');
    const [date, setDate] = useState('');
    const [startT, setStartT] = useState('');
    const [endT, setEndT] = useState('');
    const [purpose, setPurpose] = useState('');
    const [attendees, setAttendees] = useState<number>(20);
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [reqBusy, setReqBusy] = useState(false);
    const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
    const [availOpen, setAvailOpen] = useState(false);
    const venueName = useMemo(() => Object.fromEntries(venues.map((v) => [v.venueId, v.name])), [venues]);
    const loadBookings = useCallback(async () => {
        if (!club) return;
        try { setBookings(await venueBookingService.getBookingsForClub(club.clubId)); } catch (e) { console.error(e); }
    }, [club]);
    useEffect(() => { loadBookings(); }, [loadBookings]);

    const slot = () => {
        if (!venueId || !date || !startT || !endT) { showToast('Choose a venue, date, start and end time.', 'warning'); return null; }
        const s = new Date(`${date}T${startT}`); const e = new Date(`${date}T${endT}`);
        if (isNaN(s.getTime()) || isNaN(e.getTime()) || e <= s) { showToast('The end time must be after the start time.', 'warning'); return null; }
        if (s.getTime() < Date.now()) { showToast('Choose a time in the future.', 'warning'); return null; }
        return { s, e };
    };
    const check = async () => {
        const t = slot(); if (!t) return;
        try { setAvailability(await venueBookingService.checkAvailability(venueId, t.s, t.e, attendees || undefined)); setAvailOpen(true); }
        catch (e) { console.error(e); showToast('Could not check availability.', 'error'); }
    };
    const request = async () => {
        const t = slot(); if (!t || !club) return;
        if (!purpose.trim()) { showToast('Say what the venue is for (e.g. "Weekly meeting").', 'warning'); return; }
        setReqBusy(true);
        try {
            if (needsPresidentApproval(club, user.userId, isAdmin)) {
                // Not the President: the President approves first, then it goes to the admin.
                const check = await venueBookingService.checkAvailability(venueId, t.s, t.e, attendees || undefined);
                if (!check.available) {
                    setAvailability(check); setAvailOpen(true);
                    showToast('That venue is taken at this time. Pick an alternative.', 'warning');
                    return;
                }
                await requestApproval({
                    club, requester: user, type: 'VENUE', title: `${club.name}: ${purpose.trim()}`,
                    details: [
                        `Venue: ${venueName[venueId] || venueId}`,
                        `When: ${t.s.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} – ${t.e.toLocaleTimeString([], { timeStyle: 'short' })}`,
                        `Expected people: ${attendees || 0}`,
                    ],
                    payload: { venueId, title: `${club.name}: ${purpose.trim()}`, start: Timestamp.fromDate(t.s), end: Timestamp.fromDate(t.e), expectedAttendees: attendees || 0 },
                });
                showToast('Sent to your club President for approval. After that it goes to the admin.', 'success');
                setPurpose('');
                return;
            }
            await venueBookingService.requestBooking({
                venueId, clubId: club.clubId, title: `${club.name}: ${purpose.trim()}`, start: t.s, end: t.e,
                requestedBy: user.userId, expectedAttendees: attendees || 0, kind: 'CLUB',
            });
            showToast('Venue request sent to the admin. You\'ll be notified when it\'s approved.', 'success');
            setPurpose('');
            loadBookings();
        } catch (e: any) {
            if (e instanceof VenueConflictError) {
                setAvailability({ available: false, venue: venues.find((v) => v.venueId === venueId) || null, conflicts: e.conflicts, alternatives: e.alternatives });
                setAvailOpen(true);
                showToast(e.message, 'warning');
            } else {
                showToast(e?.message || 'Could not send the request.', 'error');
            }
        } finally {
            setReqBusy(false);
        }
    };
    const withdraw = async (b: Booking) => {
        if (!window.confirm('Withdraw this venue request?')) return;
        try { await venueBookingService.cancel(b.bookingId); loadBookings(); showToast('Request withdrawn.', 'success'); } catch (e: any) { showToast(e?.message || 'Could not withdraw.', 'error'); }
    };

    if (!club) {
        return <Alert severity="info">Your account isn't linked to a club yet. Once an admin approves your club officer application, your club's details appear here.</Alert>;
    }

    return (
        <Stack spacing={3}>
            {isAdmin && clubs.length > 1 && (
                <StyledInput select fullWidth label="Club" value={clubId} onChange={(e) => setClubId(e.target.value)}>
                    {clubs.map((c) => <MenuItem key={c.clubId} value={c.clubId}>{c.name}</MenuItem>)}
                </StyledInput>
            )}

            {/* ── Details (read-only) + logo ── */}
            <GlassCard sx={{ p: 3 }}>
                <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                    <Box sx={{ textAlign: 'center' }}>
                        <Avatar src={logo || undefined} sx={{ width: 104, height: 104, border: '1px solid var(--line-strong)', bgcolor: 'var(--sun)', color: 'var(--ink)', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '2.4rem' }}>
                            {!logo && club.name?.[0]}
                        </Avatar>
                        <input ref={fileRef} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) onLogo(f); e.target.value = ''; }} />
                        <Button size="small" variant="outlined" startIcon={uploading ? <CircularProgress size={14} /> : <CameraAlt />} disabled={uploading} onClick={() => fileRef.current?.click()} sx={{ mt: 1.2 }}>
                            {uploading ? 'Uploading…' : logo ? 'Change logo' : 'Upload logo'}
                        </Button>
                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)', mt: 0.5 }}>PNG/JPG, max 2 MB</Typography>
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 240 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                            <Typography variant="h5" sx={{ fontWeight: 600 }}>{club.name}</Typography>
                            <Chip size="small" label={club.category || 'General'} sx={{ bgcolor: 'var(--mint)', border: '1px solid var(--line-strong)', fontWeight: 600 }} />
                            {myRole && <Chip size="small" label={`You: ${ROLE_LABELS[myRole]}`} sx={{ bgcolor: 'var(--sun)', border: '1px solid var(--line-strong)', fontWeight: 600 }} />}
                        </Box>
                        <Grid container spacing={2}>
                            <Grid item xs={12} sm={7}><StyledInput fullWidth disabled label="Club name" value={club.name} /></Grid>
                            <Grid item xs={12} sm={5}><StyledInput fullWidth disabled label="Category" value={club.category || 'General'} /></Grid>
                            <Grid item xs={12}><StyledInput fullWidth disabled multiline minRows={2} label="Description" value={club.description || ''} /></Grid>
                        </Grid>
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 1 }}>
                            These come from the club officer sign-up and can only be changed by an admin.
                        </Typography>
                    </Box>
                </Box>
            </GlassCard>

            {/* ── Roles ── */}
            <GlassCard sx={{ p: 3 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                    <Groups /><Typography variant="h6" sx={{ fontWeight: 600 }}>Assign roles</Typography>
                </Box>
                <Typography sx={{ fontSize: '0.88rem', color: 'var(--text-muted)', mb: 2 }}>
                    Invite an existing student by their college email and student ID. They accept or decline from the invitation (email and notifications).
                </Typography>
                <Grid container spacing={2}>
                    {ROLE_CARDS.map(({ role, desc }) => {
                        const can = allowedRoles.includes(role);
                        return (
                            <Grid item xs={12} sm={6} md={3} key={role}>
                                <Box sx={{ p: 2, height: '100%', border: '1px solid var(--line-strong)', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: 1, background: 'var(--bg-card)' }}>
                                    <Typography sx={{ fontWeight: 600 }}>{ROLE_LABELS[role]}</Typography>
                                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', flex: 1 }}>{desc}</Typography>
                                    <Tooltip title={can ? '' : role === ClubRole.VICE_PRESIDENT ? 'Only the President can invite a Vice President' : 'Only the President or Vice President can invite'}>
                                        <span>
                                            <Button fullWidth variant="contained" size="small" startIcon={<PersonAdd />} disabled={!can} onClick={() => openInvite(role)}>
                                                Invite
                                            </Button>
                                        </span>
                                    </Tooltip>
                                </Box>
                            </Grid>
                        );
                    })}
                </Grid>

                <Box sx={{ display: 'flex', alignItems: 'center', mt: 3, mb: 1 }}>
                    <Typography sx={{ fontWeight: 600, flex: 1 }}>Invitations</Typography>
                    <IconButton aria-label="Refresh invitations" size="small" onClick={loadInvites}><Refresh fontSize="small" /></IconButton>
                </Box>
                {invLoading ? <CircularProgress size={20} /> : invites.length === 0 ? (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No invitations yet.</Typography>
                ) : (
                    <Stack spacing={1}>
                        {invites.map((inv) => (
                            <Box key={inv.inviteId} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.2, border: '2px solid var(--border-light)', borderRadius: '12px', flexWrap: 'wrap' }}>
                                <Box sx={{ flex: 1, minWidth: 180 }}>
                                    <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{inv.studentName} · {ROLE_LABELS[inv.role]}</Typography>
                                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{inv.studentEmail} · ID {inv.collegeId} · sent {fmt(inv.createdAt)}{inv.emailSentAt ? ' · emailed' : ''}</Typography>
                                </Box>
                                <Status s={inv.status} />
                                {inv.status === 'PENDING' && allowedRoles.includes(inv.role) && (
                                    <>
                                        <Tooltip title="Email the invitation again"><IconButton aria-label="Resend email" size="small" onClick={() => onResend(inv)}><Email fontSize="small" /></IconButton></Tooltip>
                                        <Button size="small" onClick={() => onCancel(inv)}>Cancel</Button>
                                    </>
                                )}
                            </Box>
                        ))}
                    </Stack>
                )}
            </GlassCard>

            {/* ── Venue requests ── */}
            <GlassCard sx={{ p: 3 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                    <MeetingRoom /><Typography variant="h6" sx={{ fontWeight: 600 }}>Venue for club meetings</Typography>
                </Box>
                <Typography sx={{ fontSize: '0.88rem', color: 'var(--text-muted)', mb: 2 }}>
                    Requests go to the admin. The venue is only confirmed after approval; you'll get a notification and an email.
                </Typography>
                {needsPresidentApproval(club, user.userId, isAdmin) && <Alert severity="info" sx={{ mb: 2 }}>{APPROVAL_MESSAGE}</Alert>}
                <Grid container spacing={2}>
                    <Grid item xs={12} md={6}>
                        <StyledInput select fullWidth label="Venue" value={venueId} onChange={(e) => setVenueId(e.target.value)}>
                            <MenuItem value="">Select venue</MenuItem>
                            {venues.map((v) => <MenuItem key={v.venueId} value={v.venueId}>{v.name}{v.capacity ? ` (${v.capacity} seats)` : ''}</MenuItem>)}
                        </StyledInput>
                    </Grid>
                    <Grid item xs={12} md={6}>
                        <StyledInput fullWidth label="Purpose" placeholder="Weekly meeting" value={purpose} onChange={(e) => setPurpose(e.target.value)} inputProps={{ maxLength: 80 }} />
                    </Grid>
                    <Grid item xs={12} sm={4}><StyledInput fullWidth type="date" label="Date" InputLabelProps={{ shrink: true }} value={date} onChange={(e) => setDate(e.target.value)} /></Grid>
                    <Grid item xs={6} sm={3}><StyledInput fullWidth type="time" label="Start" InputLabelProps={{ shrink: true }} value={startT} onChange={(e) => setStartT(e.target.value)} /></Grid>
                    <Grid item xs={6} sm={3}><StyledInput fullWidth type="time" label="End" InputLabelProps={{ shrink: true }} value={endT} onChange={(e) => setEndT(e.target.value)} /></Grid>
                    <Grid item xs={12} sm={2}><StyledInput fullWidth type="number" label="People" value={attendees} onChange={(e) => setAttendees(Number(e.target.value))} /></Grid>
                    <Grid item xs={12} sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                        <Button variant="outlined" startIcon={<Search />} onClick={check}>Check availability</Button>
                        <GradientButton startIcon={reqBusy ? <CircularProgress size={16} color="inherit" /> : <EventAvailable />} disabled={reqBusy} onClick={request}>
                            {needsPresidentApproval(club, user.userId, isAdmin) ? 'Send for approval' : 'Request venue'}
                        </GradientButton>
                    </Grid>
                </Grid>

                <Typography sx={{ fontWeight: 600, mt: 3, mb: 1 }}>Your club's venue requests</Typography>
                {bookings.length === 0 ? (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No venue requests yet.</Typography>
                ) : (
                    <Stack spacing={1}>
                        {bookings.map((b) => (
                            <Box key={b.bookingId} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.2, border: '2px solid var(--border-light)', borderRadius: '12px', flexWrap: 'wrap' }}>
                                <Box sx={{ flex: 1, minWidth: 180 }}>
                                    <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{b.title || 'Venue request'}{b.kind === 'EVENT' || b.eventId ? ' (event)' : ''}</Typography>
                                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                        {venueName[b.venueId] || 'Venue'} · {fmt(b.startTime)} – {(b.endTime?.toDate ? b.endTime.toDate() : new Date(b.endTime as any)).toLocaleTimeString([], { timeStyle: 'short' })}
                                        {b.reviewNote ? ` · Note: ${b.reviewNote}` : ''}
                                    </Typography>
                                </Box>
                                <Status s={b.status === BookingStatus.PENDING ? 'PENDING' : b.status} />
                                {b.status === BookingStatus.PENDING && b.requestedBy === user.userId && <Button size="small" onClick={() => withdraw(b)}>Withdraw</Button>}
                            </Box>
                        ))}
                    </Stack>
                )}
            </GlassCard>

            <Dialog open={!!inviteRole} onClose={() => !invBusy && setInviteRole(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 600, display: 'flex', alignItems: 'center' }}>
                    Invite {inviteRole ? ROLE_LABELS[inviteRole] : ''}
                    <IconButton aria-label="Close" sx={{ ml: 'auto' }} onClick={() => setInviteRole(null)} disabled={invBusy}><Close /></IconButton>
                </DialogTitle>
                <DialogContent>
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mb: 2 }}>
                        The student must already have a ClubConnect account. We check that the email and student ID belong to the same account.
                    </Typography>
                    <Stack spacing={2} sx={{ pt: 1 }}>
                        <StyledInput autoFocus fullWidth label="Student email" type="email" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
                        <StyledInput fullWidth label="Student ID" value={invId} onChange={(e) => setInvId(e.target.value)} />
                        {invError && <Alert severity="error">{invError}</Alert>}
                    </Stack>
                </DialogContent>
                <DialogActions sx={{ p: 2.5 }}>
                    <Button onClick={() => setInviteRole(null)} disabled={invBusy}>Cancel</Button>
                    <GradientButton onClick={sendInvite} disabled={invBusy || !invEmail.trim() || !invId.trim()}>
                        {invBusy ? 'Sending…' : 'Send invitation'}
                    </GradientButton>
                </DialogActions>
            </Dialog>

            <VenueAvailabilityDialog
                open={availOpen}
                onClose={() => setAvailOpen(false)}
                result={availability}
                onPickVenue={(v) => { setVenueId(v.venueId); setAvailOpen(false); }}
                onPickSlot={(sl) => {
                    const pad = (n: number) => String(n).padStart(2, '0');
                    const d = sl.startTime; const e = sl.endTime;
                    setDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
                    setStartT(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
                    setEndT(`${pad(e.getHours())}:${pad(e.getMinutes())}`);
                    setAvailOpen(false);
                }}
            />
        </Stack>
    );
};
