import React, { useEffect, useRef, useState } from 'react';
import { Box, Typography, Button, Alert } from '@mui/material';
import { CameraAlt, FlipCameraAndroid } from '@mui/icons-material';

/**
 * Camera QR scanner.
 * Uses the browser's built-in BarcodeDetector where available (Chrome/Android), and falls
 * back to the small jsQR library elsewhere (iPhone Safari, Firefox). Runs entirely on the
 * device; nothing is uploaded.
 */
interface Props {
    onScan: (text: string) => void;
    /** Ignore the same code for this long (ms) so one QR isn't processed repeatedly. */
    cooldownMs?: number;
    paused?: boolean;
    height?: number;
}

export const QRScanner: React.FC<Props> = ({ onScan, cooldownMs = 2500, paused = false, height = 300 }) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const lastRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
    const pausedRef = useRef(paused);
    const onScanRef = useRef(onScan);
    const [error, setError] = useState('');
    const [facing, setFacing] = useState<'environment' | 'user'>('environment');
    const [started, setStarted] = useState(false);

    pausedRef.current = paused;
    onScanRef.current = onScan;

    useEffect(() => {
        if (!started) return;
        let cancelled = false;
        let raf = 0;
        let detector: any = null;
        let jsQR: any = null;

        const stop = () => {
            cancelAnimationFrame(raf);
            streamRef.current?.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        };

        const handle = (text: string) => {
            const now = Date.now();
            if (text === lastRef.current.text && now - lastRef.current.at < cooldownMs) return;
            lastRef.current = { text, at: now };
            onScanRef.current(text);
        };

        const tick = async () => {
            if (cancelled) return;
            const video = videoRef.current;
            if (video && video.readyState >= 2 && !pausedRef.current) {
                try {
                    if (detector) {
                        const codes = await detector.detect(video);
                        if (codes?.[0]?.rawValue) handle(codes[0].rawValue);
                    } else if (jsQR && canvasRef.current) {
                        const canvas = canvasRef.current;
                        const w = video.videoWidth;
                        const h = video.videoHeight;
                        if (w && h) {
                            const scale = Math.min(1, 640 / Math.max(w, h));
                            canvas.width = Math.round(w * scale);
                            canvas.height = Math.round(h * scale);
                            const ctx = canvas.getContext('2d', { willReadFrequently: true });
                            if (ctx) {
                                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                                const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
                                if (code?.data) handle(code.data);
                            }
                        }
                    }
                } catch {
                    /* keep scanning */
                }
            }
            raf = requestAnimationFrame(() => setTimeout(tick, 120));
        };

        (async () => {
            setError('');
            if (!navigator.mediaDevices?.getUserMedia) {
                setError('This browser cannot open the camera. Try Chrome or Safari.');
                return;
            }
            try {
                const BD = (window as any).BarcodeDetector;
                if (BD && (await BD.getSupportedFormats?.())?.includes?.('qr_code')) {
                    detector = new BD({ formats: ['qr_code'] });
                } else {
                    jsQR = (await import('jsqr')).default;
                }
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
                    audio: false,
                });
                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }
                streamRef.current = stream;
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    await videoRef.current.play().catch(() => undefined);
                }
                tick();
            } catch (e: any) {
                setError(
                    e?.name === 'NotAllowedError'
                        ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
                        : 'Could not start the camera.'
                );
            }
        })();

        return () => {
            cancelled = true;
            stop();
        };
    }, [started, facing, cooldownMs]);

    if (!started) {
        return (
            <Box sx={{ textAlign: 'center', py: 3 }}>
                <Button variant="contained" startIcon={<CameraAlt />} onClick={() => setStarted(true)} sx={{ textTransform: 'none' }}>
                    Open camera
                </Button>
            </Box>
        );
    }

    return (
        <Box>
            {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
            <Box sx={{ position: 'relative', borderRadius: '14px', overflow: 'hidden', bgcolor: '#000', height }}>
                <video ref={videoRef} playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <Box
                    sx={{
                        position: 'absolute', inset: '15%', border: '3px solid rgba(255,255,255,0.85)', borderRadius: '16px',
                        boxShadow: '0 0 0 9999px rgba(0,0,0,0.25)', pointerEvents: 'none',
                    }}
                />
                {paused && (
                    <Box sx={{ position: 'absolute', inset: 0, bgcolor: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Typography sx={{ color: 'white', fontWeight: 700 }}>Processing…</Typography>
                    </Box>
                )}
            </Box>
            <canvas ref={canvasRef} style={{ display: 'none' }} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 1 }}>
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Point the camera at the QR code.</Typography>
                <Button size="small" startIcon={<FlipCameraAndroid />} onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} sx={{ textTransform: 'none' }}>
                    Flip
                </Button>
            </Box>
        </Box>
    );
};
