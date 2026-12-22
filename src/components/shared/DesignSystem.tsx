import { styled } from '@mui/material/styles';
import { Button as MuiButton, TextField, Paper } from '@mui/material';

// ─── Card: translucent white glass, hairline border, soft shadow ──────────
export const GlassCard = styled(Paper)(() => ({
    background: 'var(--bg-card)',
    border: '1px solid var(--line)',
    borderRadius: 'var(--radius)',
    padding: '24px',
    color: 'var(--text-main)',
    boxShadow: 'var(--shadow-card), var(--card-inset)',
    backdropFilter: 'blur(18px) saturate(140%)',
    transition: 'box-shadow 0.18s ease, transform 0.18s ease',
    '&:hover': {
        boxShadow: 'var(--shadow-card-hover), var(--card-inset)',
    },
}));

// ─── Primary button: crimson with a soft crimson glow ─────────────────────
export const GradientButton = styled(MuiButton)(() => ({
    background: 'var(--crimson)',
    color: '#fff',
    padding: '9px 20px',
    borderRadius: '10px',
    border: 0,
    fontWeight: 500,
    textTransform: 'none',
    fontSize: '0.92rem',
    boxShadow: 'var(--shadow-accent)',
    '&:hover': {
        background: 'var(--primary-dark)',
        boxShadow: 'var(--shadow-accent)',
        transform: 'translateY(-1px)',
    },
    '&:active': {
        transform: 'translateY(1px)',
    },
    '&:focus-visible': { outline: '2px solid var(--crimson)', outlineOffset: 2 },
    '&:disabled': {
        background: 'var(--paper-deep)',
        color: 'var(--text-dim)',
        boxShadow: 'none',
    },
}));

// ─── Input ─────────────────────────────────────────────────────────────────
export const StyledInput = styled(TextField)(() => ({
    '& .MuiOutlinedInput-root': {
        backgroundColor: 'var(--bg-input)',
        borderRadius: '10px',
        color: 'var(--text-main)',
        fontSize: '0.92rem',
        '& fieldset': {
            borderColor: 'var(--line-strong)',
            borderWidth: '1px',
            transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
        },
        '&:hover fieldset': { borderColor: 'var(--text-dim)' },
        '&.Mui-focused': { boxShadow: '0 0 0 4px rgba(163,19,63,0.10)' },
        '&.Mui-focused fieldset': { borderColor: 'var(--crimson)', borderWidth: '1.5px' },
        '& input': { padding: '12.5px 14px' },
    },
    '& .MuiInputLabel-root': {
        color: 'var(--text-muted)',
        fontSize: '0.9rem',
        fontWeight: 500,
        transform: 'translate(14px, 12px) scale(1)',
        '&.Mui-focused, &.MuiInputLabel-shrink': {
            transform: 'translate(12px, -9px) scale(0.78)',
            color: 'var(--text-secondary)',
            background: 'var(--bg-dialog)',
            padding: '0 6px',
            borderRadius: '6px',
        },
        '&.Mui-focused': { color: 'var(--accent-text)' },
    },
    '& .MuiOutlinedInput-notchedOutline legend': { display: 'none' },
}));

// ─── Pill badge ────────────────────────────────────────────────────────────
export const Badge = styled('span')<{ color?: 'primary' | 'secondary' | 'accent' }>
    (({ color = 'primary' }) => ({
        padding: '3px 10px',
        borderRadius: '999px',
        fontSize: '0.74rem',
        fontWeight: 500,
        display: 'inline-block',
        color: 'var(--accent-text)',
        backgroundColor: 'var(--crimson-50)',
        boxShadow: 'inset 0 0 0 1px var(--crimson-100)',
        ...(color === 'secondary' && { color: 'var(--mint-ink)', backgroundColor: 'var(--mint-soft)', boxShadow: 'inset 0 0 0 1px var(--mint)' }),
        ...(color === 'accent' && { color: 'var(--sun-ink)', backgroundColor: 'var(--crimson-100)' }),
    }));

// ─── Stat icon box: soft crimson tile with a crimson glyph ─────────────────
export const StatIconBox = styled('div')<{ variant?: 'points' | 'events' | 'badges' | 'rank' }>
    (({ variant = 'points' }) => {
        const colors: Record<string, string> = {
            points: 'var(--stat-points)',
            events: 'var(--stat-events)',
            badges: 'var(--stat-badges)',
            rank: 'var(--stat-rank)',
        };
        return {
            width: 52,
            height: 52,
            borderRadius: '14px',
            background: 'linear-gradient(180deg, var(--bg-card-solid), var(--crimson-50))',
            color: colors[variant],
            boxShadow: 'inset 0 0 0 1px var(--crimson-100), 0 6px 14px -10px rgba(163,19,63,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.6rem',
            flexShrink: 0,
        };
    });
