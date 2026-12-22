import React from 'react';
import { Box, Typography } from '@mui/material';
import { keyframes } from '@mui/system';

const bob = keyframes`0%,100%{transform:translateY(0) rotate(-6deg)}50%{transform:translateY(-10px) rotate(6deg)}`;
const dot = keyframes`0%,80%,100%{transform:scale(0.4);opacity:.35}40%{transform:scale(1);opacity:1}`;
const shadow = keyframes`0%,100%{transform:scaleX(1);opacity:.25}50%{transform:scaleX(.7);opacity:.12}`;

/**
 * The app's loading indicator: always centred in the space it fills (a page, a card or a dialog),
 * in the Campus Pop style: the bouncing "cc" logo with three coloured dots.
 * `inline` makes it compact (for small areas); `minHeight` sets how tall the centred area is.
 */
export const PageLoader: React.FC<{ label?: string; inline?: boolean; minHeight?: number | string }> = ({ label, inline, minHeight }) => {
    const size = inline ? 30 : 46;
    return (
        <Box role="status" aria-live="polite" aria-label={label || 'Loading'}
            sx={{ width: '100%', minHeight: minHeight ?? (inline ? 80 : '45vh'), display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: inline ? 1 : 1.6, py: inline ? 1 : 4 }}>
            <Box sx={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <Box sx={{
                    width: size, height: size, borderRadius: inline ? '10px' : '14px', background: 'var(--sun)', border: '1px solid var(--line-strong)',
                    boxShadow: 'var(--shadow-card)', display: 'grid', placeItems: 'center',
                    fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--ink)', fontSize: inline ? '0.8rem' : '1.1rem',
                    animation: `${bob} 1.1s ease-in-out infinite`,
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                }}>cc</Box>
                <Box sx={{ mt: 1, width: size * 0.8, height: 6, borderRadius: '50%', background: 'var(--ink)', animation: `${shadow} 1.1s ease-in-out infinite`, '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} />
            </Box>
            <Box sx={{ display: 'flex', gap: 0.8 }} aria-hidden="true">
                {['var(--indigo)', 'var(--coral)', 'var(--mint, #D3EADC)'].map((c, i) => (
                    <Box key={i} sx={{ width: inline ? 6 : 9, height: inline ? 6 : 9, borderRadius: '50%', background: c, animation: `${dot} 1.2s ease-in-out ${i * 0.15}s infinite`, '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.8 } }} />
                ))}
            </Box>
            {label && !inline && <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>{label}…</Typography>}
        </Box>
    );
};
