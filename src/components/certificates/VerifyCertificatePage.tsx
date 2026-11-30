import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Container, Typography, CircularProgress } from '@mui/material';
import { Verified, ErrorOutline } from '@mui/icons-material';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { GlassCard } from '../shared/DesignSystem';
import { Certificate } from '../../types';

/** Public page: anyone (e.g. an employer) can confirm a certificate is genuine. */
export const VerifyCertificatePage: React.FC = () => {
    const { certificateId } = useParams();
    const [cert, setCert] = useState<Certificate | null | undefined>(undefined);

    useEffect(() => {
        if (!certificateId) { setCert(null); return; }
        getDoc(doc(db, 'certificates', certificateId))
            .then((s) => setCert(s.exists() ? ({ ...s.data(), certificateId: s.id } as Certificate) : null))
            .catch(() => setCert(null));
    }, [certificateId]);

    return (
        <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, background: 'var(--bg-page, #f6f6f8)' }}>
            <Container maxWidth="sm">
                <GlassCard sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center' }}>
                    {cert === undefined ? (
                        <CircularProgress />
                    ) : cert ? (
                        <>
                            <Verified sx={{ fontSize: '3.5rem', color: '#16a34a' }} />
                            <Typography variant="h5" sx={{ fontWeight: 800, mt: 1 }}>Certificate verified</Typography>
                            <Typography sx={{ color: 'var(--text-muted)', mb: 3 }}>Issued through ClubConnect</Typography>
                            <Typography sx={{ fontWeight: 700, fontSize: '1.2rem' }}>{cert.studentName}</Typography>
                            <Typography sx={{ mt: 1 }}>participated in <strong>{cert.eventName}</strong></Typography>
                            {cert.clubName && <Typography>organised by {cert.clubName}</Typography>}
                            <Typography sx={{ color: 'var(--text-muted)', mt: 1 }}>
                                {(cert.eventDate as any)?.toDate?.().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                            </Typography>
                            {cert.verificationCode && (
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', mt: 2 }}>Code: {cert.verificationCode}</Typography>
                            )}
                        </>
                    ) : (
                        <>
                            <ErrorOutline sx={{ fontSize: '3.5rem', color: '#dc2626' }} />
                            <Typography variant="h5" sx={{ fontWeight: 800, mt: 1 }}>Certificate not found</Typography>
                            <Typography sx={{ color: 'var(--text-muted)' }}>This link doesn't match any certificate issued by ClubConnect.</Typography>
                        </>
                    )}
                </GlassCard>
            </Container>
        </Box>
    );
};
