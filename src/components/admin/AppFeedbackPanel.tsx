import React, { useEffect, useState } from 'react';
import { Box, Typography, Chip, Button, CircularProgress, ToggleButtonGroup, ToggleButton } from '@mui/material';
import { Feedback, Done, Download } from '@mui/icons-material';
import { GlassCard } from '../shared/DesignSystem';
import { AppFeedback, listAppFeedback, markFeedbackDone } from '../../services/appFeedbackService';
import { downloadCsv } from '../../utils/exportUtils';

const KIND: Record<string, { label: string; color: 'error' | 'info' | 'default' }> = {
    BUG: { label: 'Problem', color: 'error' },
    IDEA: { label: 'Idea', color: 'info' },
    QUESTION: { label: 'Question', color: 'default' },
};

/** Pilot feedback sent from the Help page. */
export const AppFeedbackPanel: React.FC = () => {
    const [status, setStatus] = useState<'NEW' | 'DONE'>('NEW');
    const [items, setItems] = useState<AppFeedback[] | null>(null);

    const load = () => {
        setItems(null);
        listAppFeedback(status).then(setItems).catch(() => setItems([]));
    };
    useEffect(load, [status]);

    const done = async (f: AppFeedback) => {
        await markFeedbackDone(f.id);
        setItems((prev) => (prev || []).filter((x) => x.id !== f.id));
    };

    return (
        <GlassCard sx={{ p: { xs: 2, sm: 3 } }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}>
                <Typography variant="h6" sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Feedback sx={{ color: 'var(--accent-text)' }} /> Reports from users
                    {status === 'NEW' && items && items.length > 0 && <Chip size="small" color="warning" label={items.length} />}
                </Typography>
                <Box sx={{ display: 'flex', gap: 1 }}>
                    <ToggleButtonGroup exclusive size="small" value={status} onChange={(_, v) => v && setStatus(v)}>
                        <ToggleButton value="NEW" sx={{ textTransform: 'none' }}>New</ToggleButton>
                        <ToggleButton value="DONE" sx={{ textTransform: 'none' }}>Handled</ToggleButton>
                    </ToggleButtonGroup>
                    <Button size="small" startIcon={<Download />} disabled={!items?.length} sx={{ textTransform: 'none' }}
                        onClick={() => downloadCsv('pilot_feedback', ['Date', 'Type', 'Role', 'Page', 'Device', 'Message'],
                            (items || []).map((f) => [f.createdAt?.toDate?.().toLocaleString('en-IN'), KIND[f.kind]?.label || f.kind, f.role, f.page, f.device, f.message]))}>
                        CSV
                    </Button>
                </Box>
            </Box>
            {items === null ? <CircularProgress size={24} /> : items.length === 0 ? (
                <Typography sx={{ color: 'var(--text-muted)' }}>{status === 'NEW' ? 'No new feedback.' : 'Nothing handled yet.'}</Typography>
            ) : items.map((f) => (
                <Box key={f.id} sx={{ py: 1.2, borderBottom: '1px solid var(--border-light)' }}>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}>
                        <Chip size="small" color={KIND[f.kind]?.color || 'default'} label={KIND[f.kind]?.label || f.kind} />
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {f.createdAt?.toDate?.().toLocaleString('en-IN')} · {f.role.toLowerCase().replace('_', ' ')} · {f.page} · {f.device}
                        </Typography>
                        {status === 'NEW' && <Button size="small" startIcon={<Done />} onClick={() => done(f)} sx={{ ml: 'auto', textTransform: 'none' }}>Mark handled</Button>}
                    </Box>
                    <Typography sx={{ fontSize: '0.9rem', whiteSpace: 'pre-wrap' }}>{f.message}</Typography>
                </Box>
            ))}
        </GlassCard>
    );
};
