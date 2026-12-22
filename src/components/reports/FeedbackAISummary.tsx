import React, { useState } from 'react';
import { Box, Typography, Button, Alert } from '@mui/material';
import { AutoAwesome } from '@mui/icons-material';
import { aiService } from '../../services/aiService';

interface Item { name: string; feedback: string; rating: number }

/**
 * AI summary of real student feedback: overall sentiment, top praise, top complaints and
 * action items. Only comment text and ratings are sent (no names or IDs).
 */
export const FeedbackAISummary: React.FC<{ items: Item[]; scopeLabel: string }> = ({ items, scopeLabel }) => {
    const [summary, setSummary] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    if (!aiService.isAvailable()) return null;
    const usable = items.filter((i) => i.feedback && i.feedback !== '(rating only)').slice(0, 120);

    const run = async () => {
        setBusy(true);
        setError('');
        const lines = usable.map((i) => `- [${i.name}] (${i.rating || '?'}/5) ${i.feedback.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
        const text = await aiService.generateText(
            `You are analysing student feedback for ${scopeLabel} at a university.\n` +
            `Feedback (event, rating, comment):\n${lines}\n\n` +
            `Write a short report in markdown with these headings: Overall sentiment (one line with a positive/neutral/negative split), ` +
            `What students loved (3 bullets), What to improve (3 bullets), Action items for the next event (3 concrete bullets). ` +
            `Base everything only on the feedback above. Do not invent numbers.`,
            'feedback-summary'
        );
        setBusy(false);
        if (text) setSummary(text);
        else setError('AI is unavailable right now (or the daily AI limit was reached).');
    };

    return (
        <Box sx={{ p: 2.5, mb: 2, borderRadius: '12px', border: '1px dashed var(--border-light)', bgcolor: 'rgba(163, 19, 63,0.02)' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                <Typography sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <AutoAwesome sx={{ color: 'var(--accent-text)' }} /> AI feedback summary
                </Typography>
                <Button size="small" variant="outlined" disabled={busy || usable.length === 0} onClick={run} sx={{ textTransform: 'none' }}>
                    {busy ? 'Summarising…' : usable.length === 0 ? 'No comments yet' : `Summarise ${usable.length} comment${usable.length > 1 ? 's' : ''}`}
                </Button>
            </Box>
            {error && <Alert severity="warning" sx={{ mt: 1.5 }}>{error}</Alert>}
            {summary && (
                <Typography component="div" sx={{ mt: 1.5, whiteSpace: 'pre-wrap', fontSize: '0.9rem', lineHeight: 1.6 }}>
                    {summary.replace(/\*\*/g, '')}
                </Typography>
            )}
        </Box>
    );
};
