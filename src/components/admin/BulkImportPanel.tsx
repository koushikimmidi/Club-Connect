import React, { useState } from 'react';
import {
    Box, Typography, Button, ToggleButtonGroup, ToggleButton, Alert, Table, TableHead, TableRow, TableCell, TableBody, TableContainer, Chip,
} from '@mui/material';
import { UploadFile, CloudUpload, Download } from '@mui/icons-material';
import { Timestamp, arrayUnion, collection, doc, writeBatch } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { GlassCard } from '../shared/DesignSystem';
import { userRepository } from '../../repositories/userRepository';
import { catalogService } from '../../services/catalogService';
import { downloadCsv } from '../../utils/exportUtils';
import { ClubRole, UserRole } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { auditRepository } from '../../repositories/auditRepository';
import { parseCsv } from '../../utils/csv';

const TEMPLATES = {
    clubs: { headers: ['name', 'category', 'description', 'president_email'], sample: [['Robotics Club', 'Technical', 'Build and program robots.', 'president@youruniversity.edu']] },
    venues: { headers: ['name', 'location', 'capacity', 'equipment', 'features'], sample: [['Seminar Hall A', 'Main Block, 2nd floor', '120', 'Projector;Mic;Speakers', 'AC;Wheelchair access']] },
};

type Kind = keyof typeof TEMPLATES;
interface Row { values: Record<string, string>; error?: string }

/** Admin: import clubs or venues from a spreadsheet (CSV) at launch. */
export const BulkImportPanel: React.FC = () => {
    const { user } = useAuth();
    const [kind, setKind] = useState<Kind>('clubs');
    const [rows, setRows] = useState<Row[]>([]);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const onFile = async (file: File) => {
        setMsg(null);
        const text = await file.text();
        const table = parseCsv(text);
        if (table.length < 2) { setRows([]); setMsg({ ok: false, text: 'The file has no data rows.' }); return; }
        const header = table[0].map((h) => h.toLowerCase().replace(/\s+/g, '_'));
        const need = TEMPLATES[kind].headers;
        const missing = need.filter((h) => h !== 'president_email' && h !== 'equipment' && h !== 'features' && h !== 'description' && !header.includes(h));
        if (missing.length) { setRows([]); setMsg({ ok: false, text: `Missing column(s): ${missing.join(', ')}. Download the template to see the format.` }); return; }
        const parsed: Row[] = table.slice(1, 501).map((r) => {
            const values: Record<string, string> = {};
            header.forEach((h, i) => (values[h] = r[i] || ''));
            let error: string | undefined;
            if (!values.name) error = 'Name is required';
            if (kind === 'venues' && !(Number(values.capacity) > 0)) error = 'Capacity must be a number above 0';
            if (kind === 'clubs' && values.president_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.president_email)) error = 'Invalid president email';
            return { values, error };
        });
        setRows(parsed);
    };

    const importNow = async () => {
        const valid = rows.filter((r) => !r.error);
        if (valid.length === 0) return;
        if (!window.confirm(`Import ${valid.length} ${kind}?`)) return;
        setBusy(true);
        setMsg(null);
        try {
            let created = 0;
            const notes: string[] = [];
            for (let i = 0; i < valid.length; i += 200) {
                const batch = writeBatch(db);
                for (const r of valid.slice(i, i + 200)) {
                    const v = r.values;
                    if (kind === 'venues') {
                        const ref = doc(collection(db, 'venues'));
                        batch.set(ref, {
                            venueId: ref.id,
                            name: v.name,
                            location: v.location || '',
                            capacity: Math.round(Number(v.capacity)),
                            equipment: (v.equipment || '').split(/[;|]/).map((x) => x.trim()).filter(Boolean),
                            features: (v.features || '').split(/[;|]/).map((x) => x.trim()).filter(Boolean),
                            isAvailable: true,
                        });
                    } else {
                        const president = v.president_email ? await userRepository.getUserByEmail(v.president_email.toLowerCase()) : null;
                        if (v.president_email && !president) notes.push(`${v.name}: ${v.president_email} hasn't signed up yet (assign the president later)`);
                        const ref = doc(collection(db, 'clubs'));
                        const pid = president?.userId;
                        batch.set(ref, {
                            name: v.name,
                            category: v.category || 'General',
                            description: v.description || `Welcome to ${v.name}!`,
                            parentClubId: null,
                            officerIds: pid ? [pid] : [],
                            memberIds: pid ? [pid] : [],
                            memberRoles: pid ? { [pid]: ClubRole.PRESIDENT } : {},
                            managerId: pid || null,
                            documentIds: [],
                            membersCount: pid ? 1 : 0,
                            createdAt: Timestamp.now(),
                        });
                        if (president) {
                            // Keep the president's profile in sync with the club's member list.
                            batch.update(doc(db, 'users', president.userId), {
                                joinedClubs: arrayUnion(ref.id),
                                ...(president.role === UserRole.STUDENT ? { role: UserRole.CLUB_OFFICER } : {}),
                            });
                        }
                    }
                    created++;
                }
                await batch.commit();
            }
            catalogService.invalidate();
            if (user) {
                auditRepository.logAction({
                    userId: user.userId, action: `BULK_IMPORT_${kind.toUpperCase()}`, resourceType: kind === 'clubs' ? 'CLUB' : 'SYSTEM',
                    resourceId: 'bulk', details: `Imported ${created} ${kind} from CSV`, timestamp: Timestamp.now(),
                }).catch(() => undefined);
            }
            setRows([]);
            setMsg({ ok: true, text: `Imported ${created} ${kind}.${notes.length ? ' ' + notes.join('; ') : ''}` });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Import failed.' });
        } finally {
            setBusy(false);
        }
    };

    const t = TEMPLATES[kind];
    const errors = rows.filter((r) => r.error).length;

    return (
        <GlassCard sx={{ p: 3, mt: 3 }}>
            <Typography variant="h6" sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                <CloudUpload sx={{ color: 'var(--accent-text)' }} /> Bulk import
            </Typography>
            <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mb: 2 }}>
                Load all clubs or venues from a spreadsheet saved as CSV (up to 500 rows). Presidents who have already signed up become club officers automatically.
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 2 }}>
                <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, v) => { if (v) { setKind(v); setRows([]); setMsg(null); } }}>
                    <ToggleButton value="clubs" sx={{ textTransform: 'none' }}>Clubs</ToggleButton>
                    <ToggleButton value="venues" sx={{ textTransform: 'none' }}>Venues</ToggleButton>
                </ToggleButtonGroup>
                <Button size="small" startIcon={<Download />} onClick={() => downloadCsv(`${kind}_template`, t.headers, t.sample)} sx={{ textTransform: 'none' }}>Template</Button>
                <Button size="small" variant="outlined" component="label" startIcon={<UploadFile />} sx={{ textTransform: 'none' }}>
                    Choose CSV
                    <input hidden type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
                </Button>
            </Box>
            {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}
            {rows.length > 0 && (
                <>
                    <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
                        <Chip size="small" label={`${rows.length - errors} ready`} color="success" />
                        {errors > 0 && <Chip size="small" label={`${errors} with problems (skipped)`} color="error" />}
                    </Box>
                    <TableContainer sx={{ maxHeight: 280 }}>
                        <Table size="small" stickyHeader>
                            <TableHead><TableRow>{[...t.headers, ''].map((h) => <TableCell key={h} sx={{ fontWeight: 600 }}>{h}</TableCell>)}</TableRow></TableHead>
                            <TableBody>
                                {rows.slice(0, 100).map((r, i) => (
                                    <TableRow key={i} sx={{ bgcolor: r.error ? 'rgba(208,59,59,0.06)' : undefined }}>
                                        {t.headers.map((h) => <TableCell key={h} sx={{ fontSize: '0.8rem' }}>{r.values[h]}</TableCell>)}
                                        <TableCell sx={{ fontSize: '0.75rem', color: '#B42318' }}>{r.error}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </TableContainer>
                    <Button variant="contained" disabled={busy || rows.length === errors} onClick={importNow} sx={{ mt: 2, textTransform: 'none' }}>
                        {busy ? 'Importing…' : `Import ${rows.length - errors} ${kind}`}
                    </Button>
                </>
            )}
        </GlassCard>
    );
};
