import React from 'react';
import {
    Dialog, DialogTitle, DialogContent, DialogActions, Button, Typography, Box, Chip, Alert, List, ListItemButton, ListItemText,
} from '@mui/material';
import { CheckCircle, Warning, MeetingRoom, Schedule } from '@mui/icons-material';
import { AvailabilityResult } from '../../services/venueBookingService';
import { Venue } from '../../types';

const fmt = (d: Date) => d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Shows whether a venue is free and, if not, offers free alternative venues and time slots.
 */
export const VenueAvailabilityDialog: React.FC<{
    open: boolean;
    result: AvailabilityResult | null;
    onClose: () => void;
    onPickVenue: (venue: Venue) => void;
    onPickSlot: (slot: { startTime: Date; endTime: Date }) => void;
}> = ({ open, result, onClose, onPickVenue, onPickSlot }) => {
    if (!result) return null;
    const { available, venue, conflicts, alternatives, capacityWarning } = result;

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle sx={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 1 }}>
                {available ? <CheckCircle color="success" /> : <Warning color="warning" />}
                {available ? `${venue?.name || 'Venue'} is free` : `${venue?.name || 'Venue'} isn't available`}
            </DialogTitle>
            <DialogContent>
                {capacityWarning && <Alert severity="warning" sx={{ mb: 2 }}>{capacityWarning}</Alert>}
                {available ? (
                    <Typography sx={{ color: 'var(--text-secondary)' }}>
                        No other bookings overlap this time. When you create the event, the venue request goes to an admin for approval.
                    </Typography>
                ) : (
                    <>
                        {conflicts.length > 0 && (
                            <Box sx={{ mb: 2 }}>
                                <Typography sx={{ fontWeight: 700, mb: 1 }}>Already booked</Typography>
                                {conflicts.slice(0, 3).map((c) => (
                                    <Box key={c.bookingId} sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 0.5, flexWrap: 'wrap' }}>
                                        <Chip size="small" label={c.status === 'PENDING' ? 'Pending approval' : 'Approved'} color={c.status === 'PENDING' ? 'default' : 'error'} />
                                        <Typography sx={{ fontSize: '0.85rem' }}>
                                            {c.title || 'Booking'} · {fmt(c.startTime.toDate())} – {c.endTime.toDate().toLocaleTimeString([], { timeStyle: 'short' })}
                                        </Typography>
                                    </Box>
                                ))}
                            </Box>
                        )}

                        <Typography sx={{ fontWeight: 700, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
                            <MeetingRoom fontSize="small" /> Free venues at the same time
                        </Typography>
                        {alternatives.venues.length === 0 ? (
                            <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mb: 2 }}>None found.</Typography>
                        ) : (
                            <List dense sx={{ mb: 1 }}>
                                {alternatives.venues.map((v) => (
                                    <ListItemButton key={v.venueId} onClick={() => onPickVenue(v)} sx={{ borderRadius: '10px' }}>
                                        <ListItemText primary={v.name} secondary={`${v.location} · ${v.capacity} seats`} />
                                        <Button size="small">Use</Button>
                                    </ListItemButton>
                                ))}
                            </List>
                        )}

                        <Typography sx={{ fontWeight: 700, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Schedule fontSize="small" /> Other free times at {venue?.name || 'this venue'}
                        </Typography>
                        {alternatives.slots.length === 0 ? (
                            <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>None found nearby.</Typography>
                        ) : (
                            <List dense>
                                {alternatives.slots.map((s) => (
                                    <ListItemButton key={s.startTime.toISOString()} onClick={() => onPickSlot(s)} sx={{ borderRadius: '10px' }}>
                                        <ListItemText primary={`${fmt(s.startTime)} – ${s.endTime.toLocaleTimeString([], { timeStyle: 'short' })}`} />
                                        <Button size="small">Use</Button>
                                    </ListItemButton>
                                ))}
                            </List>
                        )}
                    </>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Close</Button>
            </DialogActions>
        </Dialog>
    );
};
