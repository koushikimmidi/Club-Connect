import React, { useEffect, useState } from 'react';
import { Box, Button, Dialog, DialogContent, IconButton, Skeleton, Typography } from '@mui/material';
import { Close, OpenInFull, QrCode2 } from '@mui/icons-material';
import { QRCodeSVG } from 'qrcode.react';
import { User } from '../../types';
import { ensureStudentQrToken, studentQRValue } from '../../services/checkInService';

/**
 * The student's permanent attendance QR, always on the dashboard. Officers scan it at events to mark
 * attendance; it never changes for this account.
 */
export const MyAttendanceQR: React.FC<{ user: User }> = ({ user }) => {
    const [token, setToken] = useState<string | null>(null);
    const [error, setError] = useState(false);
    const [big, setBig] = useState(false);
    const name = `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || user.email;

    useEffect(() => {
        let cancelled = false;
        ensureStudentQrToken(user.userId)
            .then((t) => { if (!cancelled) setToken(t); })
            .catch((e) => { console.error('Could not load attendance QR:', e); if (!cancelled) setError(true); });
        return () => { cancelled = true; };
    }, [user.userId]);

    return (
        <>
            <Box sx={{
                height: '100%', background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', boxShadow: 'var(--pop-shadow)',
                p: 2.5, display: 'flex', gap: 2, alignItems: 'center',
            }}>
                <Box
                    role="button"
                    tabIndex={0}
                    aria-label="Show my attendance QR full screen"
                    onClick={() => token && setBig(true)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && token) setBig(true); }}
                    sx={{ p: 1, border: '1px solid var(--line-strong)', borderRadius: '14px', background: 'var(--bg-card)', cursor: token ? 'zoom-in' : 'default', flexShrink: 0, lineHeight: 0 }}
                >
                    {token ? <QRCodeSVG value={studentQRValue(token)} size={112} level="M" /> : error
                        ? <Box sx={{ width: 112, height: 112, display: 'grid', placeItems: 'center' }}><QrCode2 sx={{ fontSize: 48, color: 'var(--text-dim)' }} /></Box>
                        : <Skeleton variant="rectangular" width={112} height={112} />}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                        My attendance QR
                    </Typography>
                    <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.15rem', lineHeight: 1.2 }}>{name}</Typography>
                    {user.profile?.collegeId && (
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>ID {user.profile.collegeId}</Typography>
                    )}
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 0.5 }}>
                        {error ? 'Could not load your QR. Check your connection and refresh.' : 'Show this to the club officer at an event to get your attendance marked.'}
                    </Typography>
                    {token && (
                        <Button size="small" startIcon={<OpenInFull />} onClick={() => setBig(true)} sx={{ mt: 1, px: 1.2 }} variant="outlined">
                            Show full screen
                        </Button>
                    )}
                </Box>
            </Box>

            <Dialog open={big} onClose={() => setBig(false)} fullWidth maxWidth="xs">
                <DialogContent sx={{ textAlign: 'center', p: 3, position: 'relative' }}>
                    <IconButton aria-label="Close" onClick={() => setBig(false)} sx={{ position: 'absolute', top: 8, right: 8 }}><Close /></IconButton>
                    <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.3rem', mb: 2 }}>Show this to the officer</Typography>
                    <Box sx={{ display: 'inline-block', p: 2, background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', lineHeight: 0 }}>
                        {token && <QRCodeSVG value={studentQRValue(token)} size={260} level="M" />}
                    </Box>
                    <Typography sx={{ fontWeight: 600, mt: 2 }}>{name}</Typography>
                    {user.profile?.collegeId && <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>ID {user.profile.collegeId}</Typography>}
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 1.5 }}>
                        Turn your screen brightness up for faster scanning. This QR is yours only, so don't share it.
                    </Typography>
                </DialogContent>
            </Dialog>
        </>
    );
};
