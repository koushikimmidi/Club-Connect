import React from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip, Typography } from '@mui/material';
import { DeleteOutline, Description, OpenInNew } from '@mui/icons-material';
import { Timestamp } from 'firebase/firestore';
import { fileClick } from '../../services/uploadService';

/** Pieces shared by the club documents and admin files views of Admin → Documents. */
export interface AdminDoc { id: string; clubId: string; name: string; title: string; note?: string; url: string; size: number; uploadedBy: string; uploadedByName?: string; createdAt: Timestamp; eventId?: string; eventName?: string; category?: string }

export const fmtSize = (b: number) => (!b ? '' : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const docTime = (d: AdminDoc) => (d.createdAt?.toMillis ? d.createdAt.toMillis() : 0);

export const AdminDocRow: React.FC<{ d: AdminDoc; onDelete: (d: AdminDoc) => void; onError: (msg: string) => void }> = ({ d, onDelete, onError }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, background: 'var(--bg-card)', border: '2px solid var(--border-light)', borderRadius: '12px' }}>
        <Description sx={{ color: 'var(--accent-text)' }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography noWrap sx={{ fontWeight: 600 }}>{d.title}</Typography>
            <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {d.note ? `${d.note} · ` : ''}{fmtSize(d.size)} · {d.createdAt?.toDate ? d.createdAt.toDate().toLocaleDateString() : ''}{d.uploadedByName ? ` · ${d.uploadedByName}` : ''}
            </Typography>
        </Box>
        <Tooltip title="Open"><IconButton aria-label={`Open ${d.title}`} component="a" href={d.url} target="_blank" rel="noopener noreferrer" onClick={fileClick(d.url, onError)}><OpenInNew fontSize="small" /></IconButton></Tooltip>
        <Tooltip title="Delete"><IconButton aria-label={`Delete ${d.title}`} onClick={() => onDelete(d)} sx={{ color: '#B42318' }}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
    </Box>
);

export const DeleteDocDialog: React.FC<{ target: AdminDoc | null; onClose: () => void; onConfirm: () => void }> = ({ target, onClose, onConfirm }) => (
    <Dialog open={!!target} onClose={onClose} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 600 }}>Delete this document?</DialogTitle>
        <DialogContent><Typography><strong>{target?.title}</strong> will be removed from your admin documents. This can't be undone.</Typography></DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={onClose} sx={{ textTransform: 'none' }}>Cancel</Button>
            <Button variant="contained" color="error" onClick={onConfirm} sx={{ textTransform: 'none' }}>Delete</Button>
        </DialogActions>
    </Dialog>
);
