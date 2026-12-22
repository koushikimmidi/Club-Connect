import React, { useEffect, useRef, useState } from 'react';
import { Box, LinearProgress, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import { CheckCircle, Cancel, EmojiEvents } from '@mui/icons-material';
import { Quiz, QuizScore } from '../../services/quizService';

export const LETTERS = ['A', 'B', 'C', 'D'];
export const OPTION_COLORS = ['#B42318', '#A3133F', '#B07A12', '#2F7A52'];
const pop = keyframes`0%{transform:scale(.6);opacity:0}70%{transform:scale(1.06)}100%{transform:scale(1);opacity:1}`;
const rise = keyframes`from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}`;

/**
 * Server time ≈ local time + offset. Each client learns the offset from the moment it first sees a fresh
 * phaseStartedAt (written with serverTimestamp), so countdowns line up across phones and the host screen.
 */
export function useServerClock(quiz: Quiz | null) {
    const offset = useRef(0);
    const seen = useRef<number>(0);
    const [now, setNow] = useState(Date.now());
    const started = quiz?.phaseStartedAt?.toMillis?.() || 0;
    if (started && started !== seen.current) {
        seen.current = started;
        const guess = started - Date.now();
        // A fresh phase arrives within a second or two of being written; ignore stale snapshots.
        if (Math.abs(guess) < 5000) offset.current = guess;
    }
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 200); return () => clearInterval(t); }, []);
    return { serverNow: now + offset.current, started };
}

export const Countdown: React.FC<{ total: number; left: number }> = ({ total, left }) => {
    const pct = total > 0 ? Math.max(0, Math.min(100, (left / total) * 100)) : 0;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <LinearProgress variant="determinate" value={pct} sx={{ flex: 1, height: 10, borderRadius: 999, background: 'var(--paper-deep, #eee)', '& .MuiLinearProgress-bar': { borderRadius: 999, background: left <= 5 ? '#B42318' : 'var(--indigo)', transition: 'transform .2s linear' } }} />
            <Box sx={{ minWidth: 48, height: 48, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 600, fontSize: '1.2rem', border: '1px solid var(--line-strong)', background: left <= 5 ? '#fee2e2' : 'var(--bg-card)', color: left <= 5 ? '#B42318' : 'var(--ink)' }}>{Math.max(0, Math.ceil(left))}</Box>
        </Box>
    );
};

/** A question with its four options. Interactive for players (onPick), read-only for the host. */
export const QuestionCard: React.FC<{
    quiz: Quiz; index: number; picked?: number | null; correct?: number; onPick?: (k: number) => void; disabled?: boolean; big?: boolean;
}> = ({ quiz, index, picked, correct, onPick, disabled, big }) => {
    const q = quiz.questions[index];
    if (!q) return null;
    const revealed = correct !== undefined;
    return (
        <Box sx={{ animation: `${rise} .35s ease both` }}>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase', mb: 0.8 }}>
                Question {index + 1} of {quiz.questions.length} · {q.points} pts
            </Typography>
            {q.text && <Typography sx={{ fontWeight: 600, fontSize: big ? { xs: '1.4rem', md: '2rem' } : { xs: '1.15rem', md: '1.4rem' }, lineHeight: 1.25, mb: q.imageUrl ? 1.5 : 2.5 }}>{q.text}</Typography>}
            {q.imageUrl && <Box component="img" src={q.imageUrl} alt="Question" sx={{ display: 'block', maxWidth: '100%', maxHeight: big ? 320 : 220, mx: 'auto', mb: 2.5, borderRadius: '14px', border: '1px solid var(--line-strong)', objectFit: 'contain', background: '#fff' }} />}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(2, minmax(0,1fr))' }, gap: 1.5 }}>
                {q.options.map((o, k) => {
                    const isRight = revealed && k === correct;
                    const isWrongPick = revealed && picked === k && k !== correct;
                    const dim = revealed ? !isRight && !isWrongPick : picked != null && picked !== k;
                    return (
                        <Box key={k} component={onPick ? 'button' : 'div'} type={onPick ? 'button' : undefined}
                            onClick={onPick && !disabled ? () => onPick(k) : undefined}
                            aria-pressed={onPick ? picked === k : undefined}
                            sx={{
                                all: onPick ? 'unset' : undefined, boxSizing: 'border-box', width: '100%',
                                display: 'flex', alignItems: 'center', gap: 1.2, p: big ? 2 : 1.5, minHeight: big ? 80 : 64, borderRadius: '16px',
                                background: OPTION_COLORS[k], color: '#fff', border: '1px solid var(--line-strong)', boxShadow: picked === k ? 'inset 0 0 0 4px #fff, var(--shadow-card)' : 'var(--shadow-card)',
                                opacity: dim ? 0.35 : 1, cursor: onPick && !disabled ? 'pointer' : 'default', textAlign: 'left',
                                transition: 'transform .12s ease, opacity .2s ease, box-shadow .12s ease',
                                '&:hover': onPick && !disabled ? { transform: 'translate(-2px,-2px)', boxShadow: 'var(--shadow-card)' } : undefined,
                                '&:focus-visible': { outline: '1px solid var(--line-strong)', outlineOffset: 3 },
                                animation: isRight ? `${pop} .45s ease` : undefined,
                            }}>
                            <Box sx={{ width: 34, height: 34, borderRadius: '10px', display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,0.22)', fontWeight: 600, flexShrink: 0 }}>{LETTERS[k]}</Box>
                            {o.imageUrl && <Box component="img" src={o.imageUrl} alt={`Option ${LETTERS[k]}`} sx={{ height: big ? 64 : 48, maxWidth: '45%', objectFit: 'contain', borderRadius: '8px', background: '#fff' }} />}
                            <Typography sx={{ fontWeight: 600, fontSize: big ? '1.15rem' : '1rem', flex: 1, color: '#fff', textShadow: '0 1px 2px rgba(0,0,0,.25)' }}>{o.text}</Typography>
                            {isRight && <CheckCircle sx={{ fontSize: 30 }} />}
                            {isWrongPick && <Cancel sx={{ fontSize: 30 }} />}
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
};

export const Leaderboard: React.FC<{ scores: QuizScore[]; meId?: string; max?: number; title?: string }> = ({ scores, meId, max = 10, title = 'Leaderboard' }) => {
    const top = scores.slice(0, max);
    const meRank = meId ? scores.findIndex((s) => s.uid === meId) : -1;
    return (
        <Box sx={{ animation: `${rise} .35s ease both` }}>
            <Typography sx={{ fontWeight: 600, fontSize: '1.3rem', mb: 1.5, display: 'flex', alignItems: 'center', gap: 1 }}><EmojiEvents sx={{ color: '#B07A12' }} /> {title}</Typography>
            {top.length === 0 ? <Typography sx={{ color: 'var(--text-muted)' }}>No points yet.</Typography> : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {top.map((s, i) => (
                        <Box key={s.uid} sx={{
                            display: 'flex', alignItems: 'center', gap: 1.5, p: 1.2, px: 1.8, borderRadius: '14px', border: '1px solid var(--line-strong)',
                            background: s.uid === meId ? 'var(--sun-soft)' : i === 0 ? 'rgba(245,158,11,0.15)' : 'var(--bg-card)',
                            animation: `${rise} .35s ease ${i * 0.05}s both`,
                        }}>
                            <Box sx={{ width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 600, background: ['#B07A12', '#94a3b8', '#9A6A0E'][i] || 'var(--paper-deep, #eee)', color: i < 3 ? '#fff' : 'var(--ink)' }}>{i + 1}</Box>
                            <Typography sx={{ flex: 1, fontWeight: 600 }} noWrap>{s.name}{s.uid === meId ? ' (you)' : ''}</Typography>
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{s.correct || 0} right</Typography>
                            <Typography sx={{ fontWeight: 600, minWidth: 56, textAlign: 'right' }}>{s.points} pts</Typography>
                        </Box>
                    ))}
                </Box>
            )}
            {meRank >= max && <Typography sx={{ mt: 1.5, fontWeight: 600 }}>You are #{meRank + 1} with {scores[meRank].points} pts.</Typography>}
        </Box>
    );
};
