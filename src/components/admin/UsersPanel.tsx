import React, { useEffect, useState } from 'react';
import {
    Box, Typography, Table, TableHead, TableRow, TableCell, TableBody, TableContainer, Select, MenuItem, TextField, Button,
    Chip, Alert, CircularProgress, IconButton, Tooltip, Menu,
} from '@mui/material';
import { Search, MoreVert, Download, Block, CheckCircle, LockReset, FilterList } from '@mui/icons-material';
import { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { GlassCard } from '../shared/DesignSystem';
import { Club, User, UserRole } from '../../types';
import { catalogService } from '../../services/catalogService';
import { listUsers, sendResetEmail, setUserDisabled } from '../../services/adminConsoleService';
import { userRepository } from '../../repositories/userRepository';
import { adminService } from '../../services/adminService';
import { useAuth } from '../../context/AuthContext';
import { downloadCsv, downloadPdfTable } from '../../utils/exportUtils';

const ROLE_LABEL: Record<string, string> = { STUDENT: 'Student', CLUB_OFFICER: 'Officer', ADMINISTRATOR: 'Admin' };
/** The branches students pick at sign-up (RegisterPage). */
const BRANCHES = ['Computer Science', 'Electrical Engineering', 'Mechanical Engineering', 'Business Administration', 'Civil Engineering', 'Other'];
const fmt = (ts: any) => ts?.toDate?.()?.toLocaleDateString('en-IN') || '—';

/** Admin: find people, change roles, disable accounts, send password resets, export. */
export const UsersPanel: React.FC = () => {
    const { user: me } = useAuth();
    const [users, setUsers] = useState<User[]>([]);
    const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
    const [role, setRole] = useState<UserRole | ''>('');
    const [branch, setBranch] = useState('');
    const [clubId, setClubId] = useState('');
    const [status, setStatus] = useState<'' | 'active' | 'disabled'>('');
    const [clubs, setClubs] = useState<Club[]>([]);
    useEffect(() => { catalogService.getClubs().then((c) => setClubs([...c].sort((a, b) => a.name.localeCompare(b.name)))).catch(() => undefined); }, []);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const [menu, setMenu] = useState<{ el: HTMLElement; u: User } | null>(null);
    const [busy, setBusy] = useState(false);

    const load = async (append = false) => {
        setLoading(true);
        try {
            if (clubId) {
                // A club's people: its members, officers and manager, then the other filters on top.
                const club = clubs.find((c) => c.clubId === clubId);
                const ids = Array.from(new Set([...(club?.memberIds || []), ...(club?.officerIds || []), ...(club?.managerId ? [club.managerId] : [])]));
                const people = ids.length ? await userRepository.getUsersByIds(ids) : [];
                setUsers(people.filter((u) => (!role || u.role === role) && (!branch || (u.profile?.branch || u.profile?.major) === branch)));
                setCursor(null);
                return;
            }
            const page = await listUsers({ role, branch: branch.trim() || undefined, cursor: append ? cursor : null });
            setUsers((prev) => (append ? [...prev, ...page.users] : page.users));
            setCursor(page.cursor);
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message?.includes('index') ? 'This filter needs a database index (deploy firestore.indexes.json).' : e?.message || 'Could not load users.' });
        } finally {
            setLoading(false);
        }
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { load(false); }, [role, branch, clubId, clubs.length]);
    const shownUsers = users.filter((u) => !status || (status === 'disabled' ? !!(u as any).disabled : !(u as any).disabled));
    const filtersOn = !!(role || branch || clubId || status);
    const clearFilters = () => { setRole(''); setBranch(''); setClubId(''); setStatus(''); setSearch(''); };

    const runSearch = async () => {
        const q = search.trim().toLowerCase();
        if (q.length < 2) { load(false); return; }
        setLoading(true);
        const found = await userRepository.searchUsersByEmailPrefix(q, 25);
        setUsers(found);
        setCursor(null);
        setLoading(false);
    };

    const changeRole = async (u: User, newRole: UserRole) => {
        if (!me || u.role === newRole) return;
        if (!window.confirm(`Change ${u.email} from ${ROLE_LABEL[u.role]} to ${ROLE_LABEL[newRole]}?`)) return;
        try {
            await adminService.changeUserRole(me.userId, u.userId, newRole);
            setUsers((prev) => prev.map((x) => (x.userId === u.userId ? { ...x, role: newRole } : x)));
            setMsg({ ok: true, text: `${u.email} is now ${ROLE_LABEL[newRole]}. They'll see the change next time they sign in.` });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not change role.' });
        }
    };

    const toggleDisabled = async (u: User) => {
        setMenu(null);
        const disable = !(u as any).disabled;
        if (!window.confirm(disable ? `Disable ${u.email}? They will be signed out and unable to sign in.` : `Re-enable ${u.email}?`)) return;
        setBusy(true);
        try {
            await setUserDisabled(u.userId, disable);
            setUsers((prev) => prev.map((x) => (x.userId === u.userId ? ({ ...x, disabled: disable } as any) : x)));
            setMsg({ ok: true, text: disable ? `${u.email} was disabled.` : `${u.email} was re-enabled.` });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not update the account.' });
        } finally {
            setBusy(false);
        }
    };

    const reset = async (u: User) => {
        setMenu(null);
        try {
            await sendResetEmail(u.email);
            setMsg({ ok: true, text: `Password reset email sent to ${u.email}.` });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not send the email.' });
        }
    };

    const rowsFor = (list: User[]) =>
        list.map((u) => [
            `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim(), u.email, ROLE_LABEL[u.role] || u.role,
            u.profile?.branch || '', u.profile?.collegeId || '', fmt(u.createdAt), fmt(u.lastLogin), (u as any).disabled ? 'Disabled' : 'Active',
        ]);
    const headers = ['Name', 'Email', 'Role', 'Branch', 'College ID', 'Joined', 'Last login', 'Status'];

    const exportAll = async () => {
        if (!window.confirm('Export ALL users? This reads every user record (about 1 read per user from the free daily quota).')) return;
        setBusy(true);
        try {
            const all = await userRepository.getAllUsers();
            downloadCsv(`all_users_${new Date().toISOString().slice(0, 10)}`, headers, rowsFor(all));
        } finally {
            setBusy(false);
        }
    };

    return (
        <GlassCard sx={{ p: 2.5 }}>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 2 }}>
                <TextField size="small" placeholder="Search by email" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && runSearch()} sx={{ flex: '1 1 220px' }}
                    InputProps={{ endAdornment: <IconButton size="small" onClick={runSearch}><Search fontSize="small" /></IconButton> }} />
                <Box sx={{ flex: 1 }} />
                <Button size="small" startIcon={<Download />} onClick={() => downloadCsv('users_page', headers, rowsFor(shownUsers))} sx={{ textTransform: 'none' }}>CSV (shown)</Button>
                <Button size="small" startIcon={<Download />} onClick={() => downloadPdfTable('Users', headers, rowsFor(shownUsers))} sx={{ textTransform: 'none' }}>PDF (shown)</Button>
                <Button size="small" disabled={busy} onClick={exportAll} sx={{ textTransform: 'none' }}>Export all</Button>
            </Box>

            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', mb: 2, p: 1.5, borderRadius: '12px', background: 'var(--paper)', border: '1px solid var(--border-light)' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, fontWeight: 800, fontSize: '0.85rem', color: 'var(--text-secondary)' }}><FilterList fontSize="small" /> Filters</Box>
                <TextField select size="small" label="Role" value={role} onChange={(e) => setRole(e.target.value as UserRole | '')} sx={{ minWidth: 140 }}>
                    <MenuItem value="">All roles</MenuItem>
                    <MenuItem value={UserRole.STUDENT}>Students</MenuItem>
                    <MenuItem value={UserRole.CLUB_OFFICER}>Officers</MenuItem>
                    <MenuItem value={UserRole.ADMINISTRATOR}>Admins</MenuItem>
                </TextField>
                <TextField select size="small" label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} sx={{ minWidth: 200 }}>
                    <MenuItem value="">All branches</MenuItem>
                    {BRANCHES.map((b) => <MenuItem key={b} value={b}>{b}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="Club" value={clubId} onChange={(e) => setClubId(e.target.value)} sx={{ minWidth: 200 }}>
                    <MenuItem value="">Any club</MenuItem>
                    {clubs.map((c) => <MenuItem key={c.clubId} value={c.clubId}>{(c.name || '').trim()}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value as any)} sx={{ minWidth: 140 }}>
                    <MenuItem value="">Any status</MenuItem>
                    <MenuItem value="active">Active</MenuItem>
                    <MenuItem value="disabled">Disabled</MenuItem>
                </TextField>
                {filtersOn && <Button size="small" onClick={clearFilters} sx={{ textTransform: 'none' }}>Clear filters</Button>}
                <Box sx={{ flex: 1 }} />
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>{loading ? 'Loading…' : `${shownUsers.length} shown${cursor ? ' (more available)' : ''}`}</Typography>
            </Box>

            {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}

            <TableContainer>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            {['Name', 'Email', 'Role', 'Branch', 'Joined', 'Last login', ''].map((h) => (
                                <TableCell key={h} sx={{ fontWeight: 700, fontSize: '0.75rem', color: 'var(--text-muted)' }}>{h}</TableCell>
                            ))}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {shownUsers.map((u) => (
                            <TableRow key={u.userId} hover sx={{ opacity: (u as any).disabled ? 0.55 : 1 }}>
                                <TableCell sx={{ fontWeight: 600 }}>
                                    {`${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || '—'}
                                    {(u as any).disabled && <Chip size="small" label="Disabled" sx={{ ml: 1 }} />}
                                </TableCell>
                                <TableCell sx={{ fontSize: '0.82rem' }}>{u.email}</TableCell>
                                <TableCell>
                                    <Select size="small" variant="standard" value={u.role} disabled={u.userId === me?.userId} onChange={(e) => changeRole(u, e.target.value as UserRole)} sx={{ fontSize: '0.82rem' }}>
                                        <MenuItem value={UserRole.STUDENT}>Student</MenuItem>
                                        <MenuItem value={UserRole.CLUB_OFFICER}>Officer</MenuItem>
                                        <MenuItem value={UserRole.ADMINISTRATOR}>Admin</MenuItem>
                                    </Select>
                                </TableCell>
                                <TableCell sx={{ fontSize: '0.82rem' }}>{u.profile?.branch || '—'}</TableCell>
                                <TableCell sx={{ fontSize: '0.82rem' }}>{fmt(u.createdAt)}</TableCell>
                                <TableCell sx={{ fontSize: '0.82rem' }}>{fmt(u.lastLogin)}</TableCell>
                                <TableCell align="right">
                                    <Tooltip title="More"><IconButton size="small" onClick={(e) => setMenu({ el: e.currentTarget, u })}><MoreVert fontSize="small" /></IconButton></Tooltip>
                                </TableCell>
                            </TableRow>
                        ))}
                        {!loading && shownUsers.length === 0 && (
                            <TableRow><TableCell colSpan={7} sx={{ textAlign: 'center', color: 'var(--text-muted)', py: 4 }}>No users found.</TableCell></TableRow>
                        )}
                    </TableBody>
                </Table>
            </TableContainer>

            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
                {loading ? <CircularProgress size={24} /> : cursor && <Button onClick={() => load(true)} sx={{ textTransform: 'none' }}>Load more</Button>}
            </Box>

            <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
                {menu && (
                    <>
                        <MenuItem onClick={() => reset(menu.u)}><LockReset fontSize="small" sx={{ mr: 1 }} /> Send password reset</MenuItem>
                        {menu.u.userId !== me?.userId && (
                            <MenuItem disabled={busy} onClick={() => toggleDisabled(menu.u)}>
                                {(menu.u as any).disabled ? <><CheckCircle fontSize="small" sx={{ mr: 1 }} /> Re-enable account</> : <><Block fontSize="small" sx={{ mr: 1 }} /> Disable account</>}
                            </MenuItem>
                        )}
                    </>
                )}
            </Menu>
            <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)', mt: 1 }}>
                Shows 25 at a time (newest first) to stay within the free read quota. Search matches the start of an email.
            </Typography>
        </GlassCard>
    );
};
