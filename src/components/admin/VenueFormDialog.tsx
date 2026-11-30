import React, { useEffect, useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, TextField, FormControlLabel, Switch, Alert, Grid } from '@mui/material';
import { Venue } from '../../types';
import { venueRepository } from '../../repositories/venueRepository';
import { catalogService } from '../../services/catalogService';

const splitList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** Add or edit a venue (admins). */
export const VenueFormDialog: React.FC<{ open: boolean; venue: Venue | null; onClose: () => void; onSaved: () => void }> = ({
    open, venue, onClose, onSaved,
}) => {
    const [name, setName] = useState('');
    const [location, setLocation] = useState('');
    const [capacity, setCapacity] = useState(50);
    const [equipment, setEquipment] = useState('');
    const [features, setFeatures] = useState('');
    const [isAvailable, setIsAvailable] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!open) return;
        setName(venue?.name || '');
        setLocation(venue?.location || '');
        setCapacity(venue?.capacity || 50);
        setEquipment((venue?.equipment || []).join(', '));
        setFeatures((venue?.features || []).join(', '));
        setIsAvailable(venue?.isAvailable ?? true);
        setError('');
    }, [open, venue]);

    const save = async () => {
        if (!name.trim() || !location.trim() || capacity <= 0) {
            setError('Name, location and a capacity above 0 are required.');
            return;
        }
        setSaving(true);
        try {
            const data = {
                name: name.trim(),
                location: location.trim(),
                capacity: Math.round(capacity),
                equipment: splitList(equipment),
                features: splitList(features),
                isAvailable,
            };
            if (venue) await venueRepository.updateVenue(venue.venueId, data);
            else await venueRepository.createVenue(data);
            catalogService.invalidate();
            onSaved();
            onClose();
        } catch (e: any) {
            setError(e?.message || 'Could not save the venue.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <DialogTitle sx={{ fontWeight: 800 }}>{venue ? 'Edit venue' : 'Add venue'}</DialogTitle>
            <DialogContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                <Grid container spacing={2} sx={{ mt: 0 }}>
                    <Grid item xs={12} sm={7}><TextField fullWidth label="Name" value={name} onChange={(e) => setName(e.target.value)} /></Grid>
                    <Grid item xs={12} sm={5}>
                        <TextField fullWidth type="number" label="Seats" value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} inputProps={{ min: 1 }} />
                    </Grid>
                    <Grid item xs={12}><TextField fullWidth label="Location (building, floor)" value={location} onChange={(e) => setLocation(e.target.value)} /></Grid>
                    <Grid item xs={12}>
                        <TextField fullWidth label="Equipment (comma separated)" placeholder="Projector, Mic, Speakers" value={equipment} onChange={(e) => setEquipment(e.target.value)} />
                    </Grid>
                    <Grid item xs={12}>
                        <TextField fullWidth label="Features (comma separated)" placeholder="AC, Wheelchair access, Stage" value={features} onChange={(e) => setFeatures(e.target.value)} />
                    </Grid>
                    <Grid item xs={12}>
                        <FormControlLabel control={<Switch checked={isAvailable} onChange={(e) => setIsAvailable(e.target.checked)} />} label="Open for bookings" />
                    </Grid>
                </Grid>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button variant="contained" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button>
            </DialogActions>
        </Dialog>
    );
};
