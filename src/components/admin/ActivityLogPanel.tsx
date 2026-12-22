import React, { useEffect, useState } from 'react';
import {
    Box, Typography, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Chip, IconButton, Tooltip, TextField, Select, MenuItem, Button,
} from '@mui/material';
import { Refresh, History, Download } from '@mui/icons-material';
import { downloadCsv, downloadPdfTable } from '../../utils/exportUtils';
import { AuditLog } from '../../types';
import { adminService } from '../../services/adminService';
import { GlassCard } from '../shared/DesignSystem';

import { PageLoader } from '../shared/PageLoader';
const resourceColors: Record<string, { bg: string; color: string }> = {
    USER: { bg: 'rgba(163, 19, 63,0.08)', color: 'var(--accent-text)' },
    CLUB: { bg: 'rgba(245,165,36,0.10)', color: '#B07A12' },
    EVENT: { bg: 'rgba(163, 19, 63,0.10)', color: '#A3133F' },
    SYSTEM: { bg: 'rgba(163, 19, 63,0.10)', color: '#A3133F' },
};

export const ActivityLogPanel: React.FC = () => {
    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [resource, setResource] = useState('');
    const [text, setText] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');

    const fetchLogs = async () => {
        setLoading(true);
        try {
            const data = await adminService.getRecentSystemLogs(200);
            setLogs(data);
        } catch (e) {
            console.error('Error fetching audit logs:', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchLogs(); }, []);

    const formatDate = (ts: any) => {
        if (!ts) return '—';
        const d = ts.toDate?.() ?? new Date(ts);
        return d.toLocaleString('en-GB', {
            day: '2-digit', month: 'short', year: 'numeric',
            hour: '2-digit', minute: '2-digit',
        });
    };

    const formatAction = (action: string) =>
        action.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

    const filtered = logs.filter((log) => {
        if (resource && log.resourceType !== resource) return false;
        const t = (log.timestamp as any)?.toMillis?.() ?? 0;
        if (from && t < new Date(from).getTime()) return false;
        if (to && t > new Date(to).getTime() + 86_400_000 - 1) return false;
        const q = text.trim().toLowerCase();
        if (q && !`${log.action} ${log.details} ${log.resourceId} ${log.userId}`.toLowerCase().includes(q)) return false;
        return true;
    });

    const exportRows = () => filtered.map((l) => [formatDate(l.timestamp), formatAction(l.action), l.resourceType, l.resourceId, l.userId, l.details]);
    const exportHeaders = ['Time', 'Action', 'Type', 'Resource', 'By', 'Details'];

    return (
        <Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
                <Box>
                    <Typography variant="h5" sx={{ fontWeight: 600, color: 'var(--text-main)' }}>
                        System Activity Log
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'var(--text-muted)', mt: 0.3 }}>
                        Audit trail of the last 200 admin and officer actions
                    </Typography>
                </Box>
                <Tooltip title="Refresh">
                    <IconButton onClick={fetchLogs} sx={{ color: 'var(--accent-text)' }}>
                        <Refresh />
                    </IconButton>
                </Tooltip>
            </Box>

            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2, alignItems: 'center' }}>
                <TextField size="small" placeholder="Search action, details, IDs" value={text} onChange={(e) => setText(e.target.value)} sx={{ flex: '1 1 200px' }} />
                <Select size="small" value={resource} displayEmpty onChange={(e) => setResource(e.target.value)} sx={{ minWidth: 120 }}>
                    <MenuItem value="">All types</MenuItem>
                    {['USER', 'CLUB', 'EVENT', 'SYSTEM'].map((r) => <MenuItem key={r} value={r}>{r}</MenuItem>)}
                </Select>
                <TextField size="small" type="date" label="From" InputLabelProps={{ shrink: true }} value={from} onChange={(e) => setFrom(e.target.value)} />
                <TextField size="small" type="date" label="To" InputLabelProps={{ shrink: true }} value={to} onChange={(e) => setTo(e.target.value)} />
                <Button size="small" startIcon={<Download />} onClick={() => downloadCsv('audit_log', exportHeaders, exportRows())} sx={{ textTransform: 'none' }}>CSV</Button>
                <Button size="small" startIcon={<Download />} onClick={() => downloadPdfTable('Audit log', exportHeaders, exportRows())} sx={{ textTransform: 'none' }}>PDF</Button>
            </Box>

            {loading ? (
                <PageLoader inline minHeight={160} />
            ) : filtered.length === 0 ? (
                <GlassCard sx={{ py: 8, textAlign: 'center' }}>
                    <History sx={{ fontSize: '3rem', color: 'var(--text-dim)', mb: 2 }} />
                    <Typography variant="h6" sx={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                        No activity logs yet.
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'var(--text-dim)', mt: 0.5 }}>
                        Admin actions will be recorded here automatically.
                    </Typography>
                </GlassCard>
            ) : (
                <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
                    <TableContainer>
                        <Table size="small">
                            <TableHead>
                                <TableRow sx={{ background: 'rgba(163, 19, 63,0.04)' }}>
                                    {['Timestamp', 'Action', 'Resource Type', 'Resource ID', 'Details'].map(h => (
                                        <TableCell key={h} sx={{
                                            fontWeight: 600, fontSize: '0.76rem', color: 'var(--text-muted)',
                                            textTransform: 'uppercase', letterSpacing: '0.5px',
                                            borderBottom: '2px solid var(--border-light)', py: 1.5,
                                        }}>
                                            {h}
                                        </TableCell>
                                    ))}
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {filtered.map((log) => {
                                    const rc = resourceColors[log.resourceType] ?? resourceColors.SYSTEM;
                                    return (
                                        <TableRow
                                            key={log.logId}
                                            sx={{ '&:hover': { background: 'rgba(163, 19, 63,0.03)' }, transition: 'background 0.15s' }}
                                        >
                                            <TableCell>
                                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                                    {formatDate(log.timestamp)}
                                                </Typography>
                                            </TableCell>
                                            <TableCell>
                                                <Typography sx={{ fontSize: '0.83rem', fontWeight: 600, color: 'var(--text-main)' }}>
                                                    {formatAction(log.action)}
                                                </Typography>
                                            </TableCell>
                                            <TableCell>
                                                <Chip
                                                    label={log.resourceType}
                                                    size="small"
                                                    sx={{
                                                        background: rc.bg, color: rc.color,
                                                        fontWeight: 600, fontSize: '0.72rem', height: 22,
                                                    }}
                                                />
                                            </TableCell>
                                            <TableCell>
                                                <Typography sx={{ fontFamily: 'monospace', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                                    {log.resourceId.slice(0, 12)}
                                                </Typography>
                                            </TableCell>
                                            <TableCell sx={{ maxWidth: 320 }}>
                                                <Tooltip title={log.details} placement="top">
                                                    <Typography sx={{
                                                        fontSize: '0.8rem', color: 'var(--text-secondary)',
                                                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                                    }}>
                                                        {log.details}
                                                    </Typography>
                                                </Tooltip>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </TableContainer>
                </GlassCard>
            )}
        </Box>
    );
};
