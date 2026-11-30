import React, { useEffect, useState } from 'react';
import { Box, Typography, LinearProgress, Alert, CircularProgress } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import { buildEventToken, currentWindow, ensureEventSecret, isSelfCheckInAvailable, WINDOW_MS } from '../../services/checkInService';

/**
 * Projector view: a check-in QR that changes every 30 seconds and is signed with the event's
 * secret. Students scan it from the "Check in" button on the event page.
 */
export const RotatingCheckInQR: React.FC<{ eventId: string; eventName: string }> = ({ eventId, eventName }) => {
    const [secret, setSecret] = useState<string | null>(null);
    const [token, setToken] = useState('');
    const [progress, setProgress] = useState(100);
    const [error, setError] = useState('');

    useEffect(() => {
        ensureEventSecret(eventId)
            .then(setSecret)
            .catch((e) => {
                console.error(e);
                setError('Could not prepare the check-in code. Are you an officer of this club?');
            });
    }, [eventId]);

    useEffect(() => {
        if (!secret) return;
        let lastWindow = -1;
        const update = async () => {
            const w = currentWindow();
            if (w !== lastWindow) {
                lastWindow = w;
                setToken(await buildEventToken(secret, eventId, w));
            }
            const into = Date.now() % WINDOW_MS;
            setProgress(100 - (into / WINDOW_MS) * 100);
        };
        update();
        const id = setInterval(update, 250);
        return () => clearInterval(id);
    }, [secret, eventId]);

    if (error) return <Alert severity="error">{error}</Alert>;

    return (
        <Box sx={{ textAlign: 'center' }}>
            {!isSelfCheckInAvailable() && (
                <Alert severity="warning" sx={{ mb: 2, textAlign: 'left' }}>
                    Student self check-in needs the Cloudflare Worker (VITE_WORKER_URL). Until then, scan students' personal QR codes instead.
                </Alert>
            )}
            <Typography variant="h5" sx={{ fontWeight: 800, mb: 0.5 }}>{eventName}</Typography>
            <Typography sx={{ color: 'var(--text-muted)', mb: 2 }}>
                Open ClubConnect → this event → <strong>Check in</strong>, then scan this code.
            </Typography>
            <Box sx={{ display: 'inline-block', p: 2, bgcolor: 'var(--bg-card)', borderRadius: '16px' }}>
                {token ? <QRCodeSVG value={token} size={300} level="M" includeMargin={false} /> : <Box sx={{ width: 300, height: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CircularProgress /></Box>}
            </Box>
            <Box sx={{ maxWidth: 332, mx: 'auto', mt: 1.5 }}>
                <LinearProgress variant="determinate" value={progress} />
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mt: 0.5 }}>
                    The code changes every 30 seconds, so screenshots stop working.
                </Typography>
            </Box>
        </Box>
    );
};
