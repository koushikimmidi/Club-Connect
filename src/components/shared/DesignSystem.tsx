import { styled } from '@mui/material/styles';
import { Button as MuiButton, TextField, Paper } from '@mui/material';

// ─── Card: white, ink outline, solid offset shadow that grows on hover ─────
export const GlassCard = styled(Paper)(() => ({
    background: 'var(--bg-card)',
    border: '2px solid var(--ink)',
    borderRadius: 'var(--radius)',
    padding: '24px',
    color: 'var(--text-main)',
    boxShadow: 'var(--pop-shadow)',
    transition: 'box-shadow 0.18s ease, transform 0.18s ease',
    '&:hover': {
        boxShadow: 'var(--pop-shadow-lg)',
        transform: 'translate(-2px, -2px)',
    },
}));

// ─── Primary button: indigo, press-down on click ──────────────────────────
export const GradientButton = styled(MuiButton)(() => ({
    background: 'var(--indigo)',
    color: '#fff',
    padding: '10px 22px',
    borderRadius: '12px',
    border: '2px solid var(--ink)',
    fontWeight: 800,
    textTransform: 'none',
    fontSize: '0.92rem',
    boxShadow: 'var(--pop-shadow-sm)',
    '&:hover': {
        background: 'var(--indigo-light)',
        boxShadow: 'var(--pop-shadow)',
        transform: 'translate(-1px, -1px)',
    },
    '&:active': {
        boxShadow: '0 0 0 var(--ink)',
        transform: 'translate(2px, 2px)',
    },
    '&:disabled': {
        background: 'var(--paper-deep)',
        color: 'var(--text-dim)',
        borderColor: 'var(--border-light)',
        boxShadow: 'none',
    },
}));

// ─── Input ─────────────────────────────────────────────────────────────────
export const StyledInput = styled(TextField)(() => ({
    '& .MuiOutlinedInput-root': {
        backgroundColor: 'var(--bg-card)',
        borderRadius: '12px',
        color: 'var(--text-main)',
        fontSize: '0.92rem',
        '& fieldset': {
            borderColor: 'var(--ink)',
            borderWidth: '2px',
            transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
        },
        '&:hover fieldset': { borderColor: 'var(--ink)' },
        '&.Mui-focused': { boxShadow: '3px 3px 0 var(--indigo)' },
        '&.Mui-focused fieldset': { borderColor: 'var(--ink)', borderWidth: '2px' },
        '& input': { padding: '12.5px 14px' },
    },
    '& .MuiInputLabel-root': {
        color: 'var(--text-muted)',
        fontSize: '0.9rem',
        fontWeight: 600,
        transform: 'translate(14px, 12px) scale(1)',
        '&.Mui-focused, &.MuiInputLabel-shrink': {
            transform: 'translate(12px, -10px) scale(0.78)',
            color: 'var(--ink)',
            background: 'var(--sun)',
            padding: '0 6px',
            borderRadius: '6px',
            border: '1.5px solid var(--ink)',
        },
    },
    '& .MuiOutlinedInput-notchedOutline legend': { display: 'none' },
}));

// ─── Pill badge ────────────────────────────────────────────────────────────
export const Badge = styled('span')<{ color?: 'primary' | 'secondary' | 'accent' }>
    (({ color = 'primary' }) => ({
        padding: '3px 10px',
        borderRadius: '999px',
        fontSize: '0.72rem',
        fontWeight: 800,
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        display: 'inline-block',
        border: '1.5px solid var(--ink)',
        color: 'var(--ink)',
        ...(color === 'primary' && { backgroundColor: 'var(--indigo-soft)' }),
        ...(color === 'secondary' && { backgroundColor: 'var(--mint-soft)' }),
        ...(color === 'accent' && { backgroundColor: 'var(--sun)' }),
    }));

// ─── Stat icon box: solid colour tile with ink outline ─────────────────────
export const StatIconBox = styled('div')<{ variant?: 'points' | 'events' | 'badges' | 'rank' }>
    (({ variant = 'points' }) => {
        const colors: Record<string, { bg: string; color: string }> = {
            points: { bg: 'var(--sun)', color: 'var(--ink)' },
            events: { bg: 'var(--indigo)', color: '#fff' },
            badges: { bg: 'var(--coral)', color: 'var(--ink)' },
            rank: { bg: 'var(--mint)', color: 'var(--ink)' },
        };
        const c = colors[variant];
        return {
            width: 56,
            height: 56,
            borderRadius: '14px',
            backgroundColor: c.bg,
            color: c.color,
            border: '2px solid var(--ink)',
            boxShadow: 'var(--pop-shadow-sm)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.75rem',
            flexShrink: 0,
            transform: 'rotate(-4deg)',
            transition: 'transform 0.2s ease',
            '*:hover > &': { transform: 'rotate(4deg) scale(1.05)' },
        };
    });
