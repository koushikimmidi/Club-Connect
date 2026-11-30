import React, { useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, RadioGroup, FormControlLabel, Radio, TextField, Typography, Alert } from '@mui/material';
import { moderationService, REPORT_REASONS, ReportTargetType } from '../../services/moderationService';

/** "Report" dialog for messages and discussion posts. Sends it to the admin moderation queue. */
export const ReportDialog: React.FC<{
    open: boolean;
    onClose: () => void;
    reporterId: string;
    target: { type: ReportTargetType; id: string; userId: string; snippet?: string; clubId?: string } | null;
    onReported?: () => void;
}> = ({ open, onClose, reporterId, target, onReported }) => {
    const [reason, setReason] = useState(REPORT_REASONS[0]);
    const [details, setDetails] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const submit = async () => {
        if (!target) return;
        setBusy(true);
        setError('');
        try {
            await moderationService.report({
                reporterId,
                targetType: target.type,
                targetId: target.id,
                targetUserId: target.userId,
                reason: reason === 'Other' && details.trim() ? `Other: ${details.trim()}` : reason,
                snippet: target.snippet,
                clubId: target.clubId,
            });
            setDetails('');
            onReported?.();
            onClose();
        } catch (e: any) {
            setError(e?.message || 'Could not send the report.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
            <DialogTitle sx={{ fontWeight: 800 }}>Report</DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mb: 1 }}>
                    Admins will review this. The person you report won't see who reported them.
                </Typography>
                {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
                <RadioGroup value={reason} onChange={(e) => setReason(e.target.value)}>
                    {REPORT_REASONS.map((r) => <FormControlLabel key={r} value={r} control={<Radio size="small" />} label={r} />)}
                </RadioGroup>
                {reason === 'Other' && (
                    <TextField fullWidth size="small" multiline minRows={2} placeholder="Tell us more" value={details} onChange={(e) => setDetails(e.target.value)} inputProps={{ maxLength: 250 }} />
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button variant="contained" color="error" disabled={busy} onClick={submit}>{busy ? 'Sending…' : 'Report'}</Button>
            </DialogActions>
        </Dialog>
    );
};
