import React, { useState } from 'react';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Typography, Alert } from '@mui/material';
import { QrCode2, QrCodeScanner, Close } from '@mui/icons-material';
import { QRCodeSVG } from 'qrcode.react';
import { QRScanner } from '../shared/QRScanner';
import { Event } from '../../types';
import { isSelfCheckInAvailable, selfCheckIn, studentQRValue } from '../../services/checkInService';
import { toMs } from '../../utils/eventUtils';

/** Check-in is open from 2 hours before the start until 1 hour after the end. */
export function isCheckInOpen(event: Event, now = Date.now()): boolean {
    const start = toMs(event.startTime);
    const end = toMs(event.endTime) || start + 3 * 3600_000;
    return !!start && now >= start - 2 * 3600_000 && now <= end + 3600_000;
}

export const StudentCheckIn: React.FC<{ event: Event; userId: string; studentName: string; onCheckedIn?: () => void }> = ({
    event, userId, studentName, onCheckedIn,
}) => {
    const [mode, setMode] = useState<'none' | 'myqr' | 'scan'>('none');
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

    if (!isCheckInOpen(event)) return null;

    const handleScan = async (text: string) => {
        if (busy) return;
        setBusy(true);
        try {
            const r = await selfCheckIn(text);
            setResult({ ok: true, msg: r.alreadyCheckedIn ? "You're already checked in." : "You're checked in! Enjoy the event." });
            onCheckedIn?.();
        } catch (e: any) {
            setResult({ ok: false, msg: e?.message || 'Check-in failed.' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box sx={{ mt: 2 }}>
            <Typography variant="body2" color="var(--text-muted)" sx={{ mb: 1 }}>Attendance check-in</Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" startIcon={<QrCode2 />} onClick={() => setMode('myqr')} sx={{ textTransform: 'none' }}>
                    My check-in QR
                </Button>
                {isSelfCheckInAvailable() && (
                    <Button variant="contained" startIcon={<QrCodeScanner />} onClick={() => { setResult(null); setMode('scan'); }} sx={{ textTransform: 'none' }}>
                        Check in
                    </Button>
                )}
            </Box>

            <Dialog open={mode !== 'none'} onClose={() => setMode('none')} fullWidth maxWidth="xs">
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800 }}>
                    {mode === 'myqr' ? 'Show this to an officer' : 'Scan the event QR'}
                    <IconButton onClick={() => setMode('none')}><Close /></IconButton>
                </DialogTitle>
                <DialogContent>
                    {mode === 'myqr' && (
                        <Box sx={{ textAlign: 'center', pb: 2 }}>
                            <Box sx={{ display: 'inline-block', p: 2, bgcolor: 'var(--bg-card)', borderRadius: '16px' }}>
                                <QRCodeSVG value={studentQRValue(userId)} size={240} level="M" />
                            </Box>
                            <Typography sx={{ fontWeight: 700, mt: 1.5 }}>{studentName}</Typography>
                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{event.name}</Typography>
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mt: 1 }}>
                                Turn your screen brightness up for faster scanning.
                            </Typography>
                        </Box>
                    )}
                    {mode === 'scan' && (
                        <Box sx={{ pb: 2 }}>
                            {!result?.ok && <QRScanner onScan={handleScan} paused={busy} height={280} />}
                            {result && <Alert severity={result.ok ? 'success' : 'error'} sx={{ mt: 2 }}>{result.msg}</Alert>}
                        </Box>
                    )}
                </DialogContent>
            </Dialog>
        </Box>
    );
};
