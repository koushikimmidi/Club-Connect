import React, { useEffect, useState } from 'react';
import {
    Box, Typography, Table, TableBody, TableCell, TableContainer,
    TableHead, TableRow, Chip, CircularProgress, IconButton, Tooltip,
    Dialog, DialogTitle, DialogContent, DialogActions, Button, Alert,
} from '@mui/material';
import { Refresh, MeetingRoom, CheckCircle, Cancel, DeleteOutline } from '@mui/icons-material';
import { Venue } from '../../types';
import { venueRepository } from '../../repositories/venueRepository';
import { GlassCard, GradientButton } from '../shared/DesignSystem';
import { BookingRequestsPanel } from './BookingRequestsPanel';
import { VenueFormDialog } from './VenueFormDialog';

import { PageLoader } from '../shared/PageLoader';
export const VenueManagement: React.FC = () => {
    const [venues, setVenues] = useState<Venue[]>([]);
    const [loading, setLoading] = useState(true);
    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<Venue | null>(null);
    const [toDelete, setToDelete] = useState<Venue | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

    const confirmDelete = async () => {
        if (!toDelete) return;
        setDeleting(true);
        try {
            await venueRepository.deleteVenue(toDelete.venueId);
            setVenues((list) => list.filter((v) => v.venueId !== toDelete.venueId));
            setNotice({ ok: true, text: `Deleted ${toDelete.name}.` });
            setToDelete(null);
        } catch (e: any) {
            setNotice({ ok: false, text: e?.message || 'Could not delete the venue.' });
        } finally {
            setDeleting(false);
        }
    };

    const fetchVenues = async () => {
        setLoading(true);
        try {
            const data = await venueRepository.getAllVenues();
            setVenues(data);
        } catch (e) {
            console.error('Error fetching venues:', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchVenues(); }, []);

    return (
        <Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
                <Box>
                    <Typography variant="h5" sx={{ fontWeight: 600 }}>Venue Management</Typography>
                    <Typography variant="body2" sx={{ color: 'var(--text-muted)', mt: 0.3 }}>
                        View and manage campus venues and their availability
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1.5 }}>
                    <Tooltip title="Refresh">
                        <IconButton onClick={fetchVenues} sx={{ color: 'var(--accent-text)' }}>
                            <Refresh />
                        </IconButton>
                    </Tooltip>
                    <GradientButton size="small" startIcon={<MeetingRoom />} onClick={() => { setEditing(null); setFormOpen(true); }}>Add Venue</GradientButton>
                </Box>
            </Box>

            <BookingRequestsPanel venues={venues} />

            {notice && <Alert severity={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)} sx={{ mb: 2 }}>{notice.text}</Alert>}

            {loading ? (
                <PageLoader inline minHeight={160} />
            ) : venues.length === 0 ? (
                <GlassCard sx={{ py: 8, textAlign: 'center' }}>
                    <MeetingRoom sx={{ fontSize: '3rem', color: 'var(--text-dim)', mb: 2 }} />
                    <Typography variant="h6" sx={{ color: 'var(--text-muted)' }}>No venues found.</Typography>
                    <Typography variant="body2" sx={{ color: 'var(--text-dim)', mt: 0.5 }}>
                        Add venues or seed sample data to populate this list.
                    </Typography>
                </GlassCard>
            ) : (
                <GlassCard sx={{ p: 0, overflow: 'hidden' }}>
                    <TableContainer>
                        <Table>
                            <TableHead>
                                <TableRow sx={{ background: 'rgba(163, 19, 63,0.04)' }}>
                                    {['Venue Name', 'Location', 'Capacity', 'Equipment', 'Availability', 'Actions'].map(h => (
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
                                {venues.map(venue => (
                                    <TableRow
                                        key={venue.venueId}
                                        sx={{ '&:hover': { background: 'rgba(163, 19, 63,0.03)' }, transition: 'background 0.15s' }}
                                    >
                                        <TableCell>
                                            <Typography sx={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-main)' }}>
                                                {venue.name}
                                            </Typography>
                                        </TableCell>
                                        <TableCell>
                                            <Typography sx={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                                                {venue.location}
                                            </Typography>
                                        </TableCell>
                                        <TableCell>
                                            <Typography sx={{ fontWeight: 600 }}>{venue.capacity}</Typography>
                                        </TableCell>
                                        <TableCell>
                                            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                                                {(venue.equipment || []).slice(0, 2).map(eq => (
                                                    <Chip key={eq} label={eq} size="small" sx={{ height: 20, fontSize: '0.7rem' }} />
                                                ))}
                                                {(venue.equipment || []).length > 2 && (
                                                    <Chip label={`+${venue.equipment.length - 2}`} size="small" sx={{ height: 20, fontSize: '0.7rem' }} />
                                                )}
                                            </Box>
                                        </TableCell>
                                        <TableCell>
                                            {venue.isAvailable ? (
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: '#2F7A52', fontSize: '0.82rem', fontWeight: 600 }}>
                                                    <CheckCircle sx={{ fontSize: '1rem' }} /> Available
                                                </Box>
                                            ) : (
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: '#B42318', fontSize: '0.82rem', fontWeight: 600 }}>
                                                    <Cancel sx={{ fontSize: '1rem' }} /> Closed
                                                </Box>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                <GradientButton size="small" onClick={() => { setEditing(venue); setFormOpen(true); }}>Edit</GradientButton>
                                                <Tooltip title="Delete venue">
                                                    <IconButton
                                                        aria-label={`Delete ${venue.name}`}
                                                        onClick={() => setToDelete(venue)}
                                                        sx={{ color: '#B42318', border: '1px solid var(--line-strong)', borderRadius: '10px', width: 40, height: 40, background: 'var(--bg-card)', '&:hover': { background: 'rgba(220,38,38,0.08)' } }}
                                                    >
                                                        <DeleteOutline fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                            </Box>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </TableContainer>
                </GlassCard>
            )}
            <VenueFormDialog open={formOpen} venue={editing} onClose={() => setFormOpen(false)} onSaved={fetchVenues} />

            <Dialog open={!!toDelete} onClose={() => !deleting && setToDelete(null)} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ fontWeight: 600 }}>Delete this venue?</DialogTitle>
                <DialogContent>
                    <Typography>
                        <strong>{toDelete?.name}</strong>{toDelete?.location ? ` (${toDelete.location})` : ''} will be removed and can no longer be booked. This can't be undone.
                    </Typography>
                    <Typography sx={{ mt: 1, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        Past events keep the venue name they were created with. To stop bookings for a while instead, edit the venue and turn off "Open for bookings".
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setToDelete(null)} disabled={deleting} sx={{ textTransform: 'none' }}>Cancel</Button>
                    <Button variant="contained" color="error" onClick={confirmDelete} disabled={deleting} startIcon={deleting ? <CircularProgress size={16} color="inherit" /> : <DeleteOutline />} sx={{ textTransform: 'none' }}>
                        {deleting ? 'Deleting…' : 'Delete venue'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};
