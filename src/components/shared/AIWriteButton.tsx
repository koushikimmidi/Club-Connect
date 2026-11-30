import React, { useState } from 'react';
import { Button, Tooltip } from '@mui/material';
import { AutoAwesome } from '@mui/icons-material';
import { aiService } from '../../services/aiService';
import { useToast } from '../../context/ToastContext';

/**
 * "✨ Write with AI" button. Builds a prompt from the current form, sends it through the
 * Worker (free Gemini tier, per-person daily limit) and hands the text back.
 */
export const AIWriteButton: React.FC<{
    buildPrompt: () => string | null;
    feature: string;
    onResult: (text: string) => void;
    label?: string;
    size?: 'small' | 'medium';
}> = ({ buildPrompt, feature, onResult, label = 'Write with AI', size = 'small' }) => {
    const [busy, setBusy] = useState(false);
    const { showToast } = useToast();

    if (!aiService.isAvailable()) return null;

    const run = async () => {
        const prompt = buildPrompt();
        if (!prompt) return;
        setBusy(true);
        const text = await aiService.generateText(prompt, feature);
        setBusy(false);
        if (text && text.trim()) {
            onResult(text.trim().replace(/^```[a-z]*\n?|```$/g, '').trim());
            const usage = aiService.getLastUsage();
            if (usage) showToast(`AI draft ready. ${usage.remaining} AI request(s) left today.`, 'success');
        } else {
            const usage = aiService.getLastUsage();
            showToast(usage && usage.remaining === 0 ? 'Daily AI limit reached. It resets at about 1:30 pm IST.' : 'AI is unavailable right now. Please try again later.', 'warning');
        }
    };

    return (
        <Tooltip title="Drafts text for you to review and edit">
            <span>
                <Button size={size} startIcon={<AutoAwesome />} disabled={busy} onClick={run} sx={{ textTransform: 'none' }}>
                    {busy ? 'Writing…' : label}
                </Button>
            </span>
        </Tooltip>
    );
};
