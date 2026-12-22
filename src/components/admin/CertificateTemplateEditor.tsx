import React, { useEffect, useState } from 'react';
import { Box, Typography, TextField, Button, Grid, Alert, Chip } from '@mui/material';
import { CardMembership, AutoAwesome, Save, PictureAsPdf, PlayArrow } from '@mui/icons-material';
import { Timestamp } from 'firebase/firestore';
import { GlassCard } from '../shared/DesignSystem';
import { CertificateTemplate } from '../../types';
import { DEFAULT_TEMPLATE, PLACEHOLDERS, fillBody, getTemplate, renderCertificatePdf, saveTemplate } from '../../services/certificateTemplateService';
import { aiService } from '../../services/aiService';
import { isWorkerConfigured, runWorkerJob } from '../../services/workerClient';

import { PageLoader } from '../shared/PageLoader';
const SAMPLE = {
    certificateId: 'sample',
    studentId: 'sample',
    eventId: 'sample',
    studentName: 'Ananya Sharma',
    eventName: 'Intro to Machine Learning Workshop',
    clubName: 'AI & Data Science Club',
    eventDate: Timestamp.now(),
    organizerSignature: 'AI & Data Science Club',
    pdfUrl: '',
    generatedAt: Timestamp.now(),
    verificationCode: 'SAMPLE1234',
};

/** Admin: design the certificate every student downloads, and issue pending certificates. */
export const CertificateTemplateEditor: React.FC = () => {
    const [t, setT] = useState<CertificateTemplate>(DEFAULT_TEMPLATE);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [aiBusy, setAiBusy] = useState(false);
    const [jobBusy, setJobBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

    useEffect(() => {
        getTemplate(true).then((x) => { setT(x); setLoading(false); });
    }, []);

    const update = (patch: Partial<CertificateTemplate>) => setT((prev) => ({ ...prev, ...patch }));

    const save = async () => {
        setSaving(true);
        try {
            await saveTemplate(t);
            setMsg({ ok: true, text: 'Template saved. All certificates (old and new) now download with this design.' });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not save.' });
        } finally {
            setSaving(false);
        }
    };

    const aiWrite = async () => {
        setAiBusy(true);
        const text = await aiService.generateText(
            `Write one formal sentence for a university club participation certificate. ` +
            `Use exactly these placeholders: {studentName}, {eventName}, {clubName}, {eventDate}. ` +
            `Institution: ${t.institutionName || 'our university'}. Tone: warm and professional. ` +
            `Return only the sentence, no quotes.`,
            'certificate-wording'
        );
        setAiBusy(false);
        if (text && text.includes('{studentName}')) update({ body: text.trim().replace(/^"|"$/g, '') });
        else setMsg({ ok: false, text: 'AI is unavailable right now. You can still edit the text yourself.' });
    };

    const preview = () => {
        const pdf = renderCertificatePdf(SAMPLE as any, t, `${window.location.origin}/verify/sample`);
        window.open(pdf.output('bloburl'), '_blank');
    };

    const issueNow = async () => {
        setJobBusy(true);
        setMsg(null);
        try {
            const r = await runWorkerJob('certificates');
            setMsg({ ok: true, text: `Issued ${r?.issued ?? 0} certificate(s) for ${r?.events ?? 0} recently finished event(s); emailed ${r?.emailed ?? 0}.` });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not run the job.' });
        } finally {
            setJobBusy(false);
        }
    };

    if (loading) return <PageLoader inline minHeight={160} />;

    return (
        <Box>
            <Typography variant="h5" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
                <CardMembership sx={{ color: 'var(--accent-text)' }} /> Certificates
            </Typography>
            <Typography variant="body2" sx={{ color: 'var(--text-muted)', mb: 3 }}>
                Students who check in to an event get a certificate automatically the night after it ends (with an email link).
                Design it once here.
            </Typography>

            {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}

            <Grid container spacing={3}>
                <Grid item xs={12} md={7}>
                    <GlassCard sx={{ p: 3 }}>
                        <Grid container spacing={2}>
                            <Grid item xs={12} sm={8}>
                                <TextField fullWidth label="Institution name (header)" value={t.institutionName || ''} onChange={(e) => update({ institutionName: e.target.value })} />
                            </Grid>
                            <Grid item xs={12} sm={4}>
                                <TextField fullWidth type="color" label="Accent colour" value={t.accentColor || '#6b0f1a'} onChange={(e) => update({ accentColor: e.target.value })} />
                            </Grid>
                            <Grid item xs={12}>
                                <TextField fullWidth label="Title" value={t.title || ''} onChange={(e) => update({ title: e.target.value })} />
                            </Grid>
                            <Grid item xs={12}>
                                <TextField
                                    fullWidth multiline minRows={3} label="Certificate text" value={t.body || ''}
                                    onChange={(e) => update({ body: e.target.value })}
                                    helperText="Placeholders are replaced for each student."
                                />
                                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 1, alignItems: 'center' }}>
                                    {PLACEHOLDERS.map((p) => (
                                        <Chip key={p} size="small" label={p} onClick={() => update({ body: `${t.body || ''} ${p}`.trim() })} />
                                    ))}
                                    <Button size="small" startIcon={<AutoAwesome />} disabled={aiBusy} onClick={aiWrite} sx={{ textTransform: 'none', ml: 'auto' }}>
                                        {aiBusy ? 'Writing…' : 'Write with AI'}
                                    </Button>
                                </Box>
                            </Grid>
                            <Grid item xs={12} sm={6}>
                                <TextField fullWidth label="Signatory name" value={t.signatoryName || ''} onChange={(e) => update({ signatoryName: e.target.value })} />
                            </Grid>
                            <Grid item xs={12} sm={6}>
                                <TextField fullWidth label="Signatory title" value={t.signatoryTitle || ''} onChange={(e) => update({ signatoryTitle: e.target.value })} />
                            </Grid>
                        </Grid>
                        <Box sx={{ display: 'flex', gap: 1, mt: 3, flexWrap: 'wrap' }}>
                            <Button variant="contained" startIcon={<Save />} disabled={saving} onClick={save} sx={{ textTransform: 'none' }}>
                                {saving ? 'Saving…' : 'Save template'}
                            </Button>
                            <Button variant="outlined" startIcon={<PictureAsPdf />} onClick={preview} sx={{ textTransform: 'none' }}>
                                Preview PDF
                            </Button>
                            {isWorkerConfigured() && (
                                <Button variant="outlined" startIcon={<PlayArrow />} disabled={jobBusy} onClick={issueNow} sx={{ textTransform: 'none' }}>
                                    {jobBusy ? 'Issuing…' : 'Issue pending certificates now'}
                                </Button>
                            )}
                        </Box>
                    </GlassCard>
                </Grid>
                <Grid item xs={12} md={5}>
                    <GlassCard sx={{ p: 3, borderTop: `6px solid ${t.accentColor || '#6b0f1a'}` }}>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', letterSpacing: 1 }}>{(t.institutionName || '').toUpperCase()}</Typography>
                        <Typography variant="h6" sx={{ fontWeight: 600, color: t.accentColor, mt: 1 }}>{t.title}</Typography>
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', mt: 2 }}>This certificate is presented to</Typography>
                        <Typography variant="h6" sx={{ fontWeight: 600 }}>{SAMPLE.studentName}</Typography>
                        <Typography sx={{ fontSize: '0.88rem', mt: 1.5 }}>{fillBody(t, SAMPLE as any)}</Typography>
                        <Typography sx={{ fontSize: '0.8rem', mt: 3, textAlign: 'right' }}>
                            <strong>{t.signatoryName || '—'}</strong><br />{t.signatoryTitle}
                        </Typography>
                    </GlassCard>
                </Grid>
            </Grid>
        </Box>
    );
};
