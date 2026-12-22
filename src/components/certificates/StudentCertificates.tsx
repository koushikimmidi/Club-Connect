import React, { useEffect, useState } from 'react';
import { Typography, Box, Grid, Skeleton, Button } from '@mui/material';
import { CardMembership as CertificateIcon, Download as DownloadIcon, Share as ShareIcon } from '@mui/icons-material';
import { GlassCard, GradientButton } from '../shared/DesignSystem';
import { certificateRepository } from '../../repositories/certificateRepository';
import { downloadCertificate } from '../../services/certificateTemplateService';
import { useAuth } from '../../context/AuthContext';
import { Certificate } from '../../types';
import { useToast } from '../../context/ToastContext';
import { useNavigate } from 'react-router-dom';

export const StudentCertificates: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();
    const [certificates, setCertificates] = useState<Certificate[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchCertificates = async () => {
            if (!user) return;
            try {
                setLoading(true);
                const certs = await certificateRepository.getCertificatesByStudent(user.userId);
                setCertificates(certs || []);
            } catch (error) {
                console.error('Error fetching certificates:', error);
                showToast('Failed to load certificates.', 'error');
            } finally {
                setLoading(false);
            }
        };
        fetchCertificates();
    }, [user, showToast]);

    const handleDownload = async (cert: Certificate) => {
        try {
            await downloadCertificate(cert);
            showToast('Certificate downloaded.', 'success');
        } catch (e) {
            console.error('Certificate download failed:', e);
            showToast('Could not create the certificate PDF.', 'error');
        }
    };

    const handleShare = (title: string, url: string) => {
        if (!url) {
            showToast('Share link is not available', 'error');
            return;
        }
        if (navigator.share) {
            navigator.share({
                title: title,
                url: url
            }).catch(err => {
                console.error('Error sharing:', err);
                copyToClipboard(url);
            });
        } else {
            copyToClipboard(url);
        }
    };

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text)
            .then(() => showToast('Certificate link copied to clipboard!', 'success'))
            .catch(() => showToast('Failed to copy link', 'error'));
    };

    return (
        <Box>
            {/* Header */}
            <Box sx={{ mb: 4 }}>
                <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <CertificateIcon sx={{ color: 'var(--accent-text)', fontSize: '2.5rem' }} /> Certificates
                </Typography>
                <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    View, share, and download your earned event participation certificates.
                </Typography>
            </Box>

            {/* Certificates Grid */}
            <Grid container spacing={3}>
                {loading ? (
                    [1, 2, 3].map(i => (
                        <Grid item xs={12} sm={6} md={4} key={i}>
                            <Skeleton variant="rectangular" height={280} sx={{ borderRadius: '12px' }} />
                        </Grid>
                    ))
                ) : certificates.length > 0 ? (
                    certificates.map((cert) => {
                        const issueDate = cert.generatedAt?.toDate() || cert.eventDate?.toDate() || new Date();
                        const title = cert.eventName || 'Certificate of Participation';
                        const issuer = cert.organizerSignature || 'Club Organizer';
                        const pdfUrl = `${window.location.origin}/verify/${cert.certificateId}`;

                        return (
                            <Grid item xs={12} sm={6} md={4} key={cert.certificateId}>
                                <GlassCard 
                                    sx={{ 
                                        height: '100%', 
                                        display: 'flex', 
                                        flexDirection: 'column', 
                                        p: 0, 
                                        overflow: 'hidden',
                                        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                                        '&:hover': {
                                            transform: 'translateY(-6px)',
                                            boxShadow: '0 12px 24px rgba(163, 19, 63,0.12)',
                                            borderColor: 'rgba(163, 19, 63,0.25)',
                                        }
                                    }}
                                >
                                    {/* Certificate Preview Placeholder */}
                                    <Box sx={{
                                        height: 180,
                                        background: 'linear-gradient(135deg, rgba(163, 19, 63,0.05) 0%, rgba(245,165,36,0.1) 100%)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        position: 'relative',
                                        borderBottom: '1px solid var(--border-light)',
                                        overflow: 'hidden'
                                    }}>
                                        <CertificateIcon sx={{ fontSize: '4.5rem', color: 'rgba(163, 19, 63,0.25)' }} />
                                        
                                        <Box sx={{
                                            position: 'absolute',
                                            bottom: 12,
                                            right: 16,
                                            fontSize: '0.68rem',
                                            fontWeight: 600,
                                            letterSpacing: '1px',
                                            textTransform: 'uppercase',
                                            color: 'var(--accent-gold)',
                                            background: 'var(--bg-card)',
                                            px: 1.5,
                                            py: 0.5,
                                            borderRadius: '4px',
                                            border: '1px dashed var(--accent-gold)'
                                        }}>
                                            Verified
                                        </Box>
                                        
                                        <Typography sx={{
                                            position: 'absolute',
                                            fontSize: '0.8rem',
                                            fontWeight: 600,
                                            opacity: 0.15,
                                            transform: 'rotate(-15deg)',
                                            color: 'var(--accent-text)',
                                            userSelect: 'none',
                                            textTransform: 'uppercase',
                                            letterSpacing: '2px'
                                        }}>
                                            {issuer}
                                        </Typography>
                                    </Box>

                                    {/* Info */}
                                    <Box sx={{ p: 3, flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
                                        <Typography variant="h6" sx={{ fontWeight: 600, fontSize: '1.05rem', color: 'var(--text-main)', mb: 1, lineHeight: 1.35 }}>
                                            {title}
                                        </Typography>
                                        
                                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8, mb: 2.5 }}>
                                            <Typography variant="caption" sx={{ color: 'var(--text-muted)' }}>
                                                <strong>Issued by:</strong> {issuer}
                                            </Typography>
                                            <Typography variant="caption" sx={{ color: 'var(--text-muted)' }}>
                                                <strong>Date:</strong> {issueDate.toLocaleDateString()}
                                            </Typography>
                                        </Box>

                                        <Typography sx={{
                                            color: 'var(--text-secondary)', 
                                            fontSize: '0.82rem', 
                                            lineHeight: 1.5,
                                            mb: 3,
                                            display: '-webkit-box',
                                            WebkitLineClamp: 2,
                                            WebkitBoxOrient: 'vertical',
                                            overflow: 'hidden',
                                            height: '3.08em'
                                        }}>
                                            Participation and achievement certificate for attending the event "{title}".
                                        </Typography>

                                        <Box sx={{ display: 'flex', gap: 1.5, mt: 'auto' }}>
                                            <GradientButton 
                                                sx={{ flex: 1.2, py: 1 }}
                                                onClick={() => handleDownload(cert)}
                                            >
                                                <DownloadIcon sx={{ fontSize: '1rem', mr: 0.5 }} /> Download
                                            </GradientButton>
                                            
                                            <Button 
                                                variant="outlined"
                                                size="small"
                                                sx={{
                                                    flex: 1,
                                                    textTransform: 'none',
                                                    borderColor: 'var(--border-light)',
                                                    color: 'var(--text-secondary)',
                                                    borderRadius: '8px',
                                                    fontWeight: 600,
                                                    '&:hover': {
                                                        bgcolor: 'var(--bg-page)',
                                                        borderColor: 'var(--text-dim)'
                                                    }
                                                }}
                                                onClick={() => handleShare(title, pdfUrl)}
                                            >
                                                <ShareIcon sx={{ fontSize: '1rem', mr: 0.5 }} /> Share
                                            </Button>
                                        </Box>
                                    </Box>
                                </GlassCard>
                            </Grid>
                        );
                    })
                ) : (
                    <Grid item xs={12}>
                        <Box sx={{ 
                            textAlign: 'center', 
                            py: 8, 
                            px: 4, 
                            border: '1px dashed var(--border-light)', 
                            borderRadius: '12px',
                            background: 'var(--bg-card)',
                            backdropFilter: 'blur(10px)'
                        }}>
                            <CertificateIcon sx={{ fontSize: '4rem', color: 'var(--text-dim)', mb: 2 }} />
                            <Typography variant="h6" sx={{ fontWeight: 600, color: 'var(--text-main)', mb: 1 }}>
                                No Certificates Yet
                            </Typography>
                            <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.88rem', mb: 3, maxWidth: 450, mx: 'auto' }}>
                                Participate in events to earn certificates. Your earned certificates will appear here.
                            </Typography>
                            <GradientButton onClick={() => navigate('/events')}>
                                Browse Events
                            </GradientButton>
                        </Box>
                    </Grid>
                )}
            </Grid>
        </Box>
    );
};
