import React, { useEffect, useMemo, useState } from 'react';
import { Box, Button, Chip, Portal, Tooltip, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import { Celebration, CheckCircle, EmojiEvents, Groups, HelpOutline, MilitaryTech, Timer, WorkspacePremium } from '@mui/icons-material';
import { Quiz, QuizScore } from '../../services/quizService';

const fall = keyframes`0%{transform:translate3d(0,-10vh,0) rotate(0);opacity:1}85%{opacity:1}100%{transform:translate3d(var(--dx),105vh,0) rotate(720deg);opacity:0}`;
const rise = keyframes`from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}`;
const grow = keyframes`from{transform:scaleY(0)}to{transform:scaleY(1)}`;
const bob = keyframes`0%,100%{transform:translateY(0) rotate(-8deg)}50%{transform:translateY(-6px) rotate(8deg)}`;
const shine = keyframes`0%{background-position:-200% 0}100%{background-position:200% 0}`;
const glowRing = keyframes`0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,.55)}50%{box-shadow:0 0 0 10px rgba(245,158,11,0)}`;

const CONFETTI = ['#B07A12', '#B42318', '#A3133F', '#2F7A52', '#BC2A52', '#D5587A'];
const PLACE = [
    { label: 'Winner', short: '1st', color: '#B07A12', dark: '#9A6A0E', height: 190, icon: <EmojiEvents />, badge: true },
    { label: 'Runner-up', short: '2nd', color: '#94a3b8', dark: '#475569', height: 140, icon: <MilitaryTech />, badge: true },
    { label: 'Third place', short: '3rd', color: '#9A6A0E', dark: '#92400e', height: 105, icon: <WorkspacePremium />, badge: false },
];

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
const secs = (ms: number) => (ms ? `${(ms / 1000).toFixed(1)}s` : '—');

/** Counts up from 0 to the value (for the podium points). */
const CountUp: React.FC<{ to: number; delay?: number }> = ({ to, delay = 0 }) => {
    const [n, setN] = useState(0);
    useEffect(() => {
        let raf = 0;
        const start = performance.now() + delay * 1000;
        const step = (t: number) => {
            const p = Math.min(1, Math.max(0, (t - start) / 900));
            setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
            if (p < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [to, delay]);
    return <>{n}</>;
};

const Confetti: React.FC<{ run: number }> = ({ run }) => {
    const pieces = useMemo(() => Array.from({ length: 70 }, (_, i) => ({
        left: Math.random() * 100, delay: Math.random() * 1.2, dur: 2.6 + Math.random() * 1.8,
        dx: `${(Math.random() - 0.5) * 30}vw`, color: CONFETTI[i % CONFETTI.length], w: 6 + Math.random() * 6, round: Math.random() > 0.6,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    })), [run]);
    return (
        <Portal><Box aria-hidden key={run} sx={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 1400, '@media (prefers-reduced-motion: reduce)': { display: 'none' } }}>
            {pieces.map((p, i) => (
                <Box key={i} sx={{
                    position: 'absolute', top: 0, left: `${p.left}%`, width: p.w, height: p.round ? p.w : p.w * 1.8, borderRadius: p.round ? '50%' : '2px',
                    background: p.color, opacity: 0, ['--dx' as any]: p.dx,
                    animation: `${fall} ${p.dur}s cubic-bezier(.25,.6,.4,1) ${p.delay}s both`,
                }} />
            ))}
        </Box></Portal>
    );
};

/** End of a live quiz: confetti, a 3-step podium, quick stats and the full leaderboard with accuracy. */
export const Podium: React.FC<{ quiz: Quiz; scores: QuizScore[]; meId?: string }> = ({ quiz, scores, meId }) => {
    const [run, setRun] = useState(1);
    const [picked, setPicked] = useState<string | null>(null);
    const total = quiz.questions?.length || 0;
    // Winner and runner-up are fixed when the quiz ends (they got the badges); 3rd comes from the scores.
    const ranked = useMemo(() => {
        const byUid = new Map(scores.map((s) => [s.uid, s]));
        const top: Array<QuizScore | null> = [quiz.winner, quiz.runnerUp].map((p) => (p ? (byUid.get(p.uid) || { uid: p.uid, name: p.name, points: p.points, correct: 0, timeMs: 0 }) : null));
        const taken = new Set(top.filter(Boolean).map((s) => s!.uid));
        top.push(scores.find((s) => !taken.has(s.uid)) || null);
        return top;
    }, [quiz.winner, quiz.runnerUp, scores]);

    const players = scores.length;
    const best = scores[0]?.points || 0;
    const accuracy = players && total ? Math.round((scores.reduce((a, s) => a + (s.correct || 0), 0) / (players * total)) * 100) : 0;
    const meRank = meId ? scores.findIndex((s) => s.uid === meId) : -1;
    const me = meRank >= 0 ? scores[meRank] : null;

    const spot = (place: number) => {
        const p = PLACE[place];
        const who = ranked[place];
        const isMe = !!who && who.uid === meId;
        const delay = [0.5, 0.25, 0][place];
        const sel = !!who && picked === who.uid;
        return (
            <Box key={place} sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', order: [2, 1, 3][place] }}>
                <Box
                    role={who ? 'button' : undefined} tabIndex={who ? 0 : -1}
                    onClick={() => who && setPicked(sel ? null : who.uid)}
                    onKeyDown={(e) => { if (who && e.key === 'Enter') setPicked(sel ? null : who.uid); }}
                    sx={{
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.6, mb: 1.2, px: 1, cursor: who ? 'pointer' : 'default',
                        animation: `${rise} .6s cubic-bezier(.2,.9,.3,1.2) ${delay + 0.35}s both`, transition: 'transform .2s', '&:hover': who ? { transform: 'translateY(-4px)' } : undefined,
                    }}>
                    <Box sx={{ position: 'relative' }}>
                        {place === 0 && who && <Box aria-hidden sx={{ position: 'absolute', top: -30, left: '50%', ml: '-16px', fontSize: 30, lineHeight: 1, animation: `${bob} 2.2s ease-in-out infinite` }}>👑</Box>}
                        <Box sx={{
                            width: { xs: place === 0 ? 72 : 58, md: place === 0 ? 92 : 72 }, height: { xs: place === 0 ? 72 : 58, md: place === 0 ? 92 : 72 }, borderRadius: '50%',
                            display: 'grid', placeItems: 'center', fontWeight: 600, fontSize: place === 0 ? '1.7rem' : '1.3rem', color: '#fff',
                            background: who ? `linear-gradient(135deg, ${p.color}, ${p.dark})` : 'transparent',
                            border: who ? '1px solid var(--line-strong)' : '3px dashed var(--border-light, #cbd5e1)',
                            animation: place === 0 && who ? `${glowRing} 2s ease-in-out infinite` : undefined,
                            outline: isMe || sel ? '3px solid var(--indigo, #A3133F)' : 'none', outlineOffset: 3,
                        }}>
                            {who ? initials(who.name) : <HelpOutline sx={{ color: 'var(--text-muted)' }} />}
                        </Box>
                    </Box>
                    <Typography sx={{ fontWeight: 600, textAlign: 'center', fontSize: { xs: '0.85rem', md: place === 0 ? '1.1rem' : '0.95rem' }, maxWidth: { xs: 100, md: 180 } }} noWrap>
                        {who ? who.name : 'No one yet'}{isMe ? ' (you)' : ''}
                    </Typography>
                    {who ? (
                        <Chip size="small" label={<><CountUp to={who.points} delay={delay + 0.4} /> pts</>} sx={{ fontWeight: 600, background: 'var(--bg-card)', border: '1px solid var(--line-strong)' }} />
                    ) : <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Needs more players</Typography>}
                </Box>
                <Box sx={{
                    width: '100%', maxWidth: 190, height: { xs: p.height * 0.75, md: p.height }, borderRadius: '16px 16px 0 0', border: '1px solid var(--line-strong)', borderBottom: 'none',
                    background: who ? `linear-gradient(110deg, ${p.color} 30%, rgba(255,255,255,.45) 50%, ${p.color} 70%)` : 'var(--paper-deep, rgba(148,163,184,.15))',
                    backgroundSize: '200% 100%', animation: `${grow} .6s cubic-bezier(.2,.9,.3,1) ${delay}s both${who ? `, ${shine} 3.5s linear ${delay + 1}s infinite` : ''}`,
                    transformOrigin: 'bottom', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', pt: 1.5, gap: 0.3, color: who ? '#fff' : 'var(--text-muted)',
                    boxShadow: 'inset 0 -12px 0 rgba(0,0,0,.08)',
                }}>
                    <Box sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: { xs: '1.6rem', md: '2.2rem' }, lineHeight: 1, textShadow: who ? 'var(--shadow-card)' : 'none' }}>{p.short}</Box>
                    <Typography sx={{ fontWeight: 600, fontSize: { xs: '0.7rem', md: '0.8rem' }, color: 'inherit', opacity: 0.95 }}>{p.label}</Typography>
                    {p.badge && who && (
                        <Tooltip title={`Badge: Quiz ${p.label}: ${quiz.title}`} arrow>
                            <Box sx={{ mt: 0.5, display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 0.4, px: 1, py: 0.2, borderRadius: 99, background: 'rgba(0,0,0,.18)', fontSize: '0.68rem', fontWeight: 600 }}>
                                <WorkspacePremium sx={{ fontSize: 14 }} /> Badge
                            </Box>
                        </Tooltip>
                    )}
                </Box>
            </Box>
        );
    };

    const pickedScore = picked ? scores.find((s) => s.uid === picked) : null;
    const pickedRank = pickedScore ? scores.indexOf(pickedScore) : -1;
    const stat = (icon: React.ReactNode, value: React.ReactNode, label: string, bg: string) => (
        <Box sx={{ flex: '1 1 130px', display: 'flex', alignItems: 'center', gap: 1.2, p: 1.4, borderRadius: '14px', border: '1px solid var(--line-strong)', background: bg }}>
            <Box sx={{ width: 38, height: 38, borderRadius: '10px', display: 'grid', placeItems: 'center', background: 'var(--bg-card)', border: '1px solid var(--line-strong)', flexShrink: 0 }}>{icon}</Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600, fontSize: '1.15rem', lineHeight: 1.1 }}>{value}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }} noWrap>{label}</Typography>
            </Box>
        </Box>
    );

    return (
        <Box sx={{ position: 'relative' }}>
            <Confetti run={run} />

            <Box sx={{ textAlign: 'center', mb: { xs: 5, md: 6 } }}>
                <Chip icon={<Celebration />} label="Quiz complete" sx={{ fontWeight: 600, mb: 1.2, background: 'var(--sun-soft)', border: '1px solid var(--line-strong)' }} />
                <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: { xs: '1.7rem', md: '2.4rem' }, lineHeight: 1.1 }}>{quiz.title}</Typography>
                <Typography sx={{ color: 'var(--text-secondary)', mt: 0.6 }}>
                    {quiz.clubName}{quiz.eventName ? ` · ${quiz.eventName}` : ''}. The winner and runner-up get a badge.
                </Typography>
            </Box>

            {/* Podium: 2nd, 1st, 3rd */}
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: { xs: 1, md: 2.5 }, maxWidth: 640, mx: 'auto', borderBottom: '1px solid var(--line-strong)' }}>
                {[0, 1, 2].map(spot)}
            </Box>

            {pickedScore && (
                <Box sx={{ maxWidth: 640, mx: 'auto', mt: 2, p: 1.6, borderRadius: '14px', border: '1px solid var(--line-strong)', background: 'var(--bg-card)', display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', animation: `${rise} .3s ease both` }}>
                    <Typography sx={{ fontWeight: 600, flex: '1 1 160px' }}>#{pickedRank + 1} {pickedScore.name}</Typography>
                    <Typography sx={{ fontSize: '0.85rem' }}><b>{pickedScore.points}</b> pts</Typography>
                    <Typography sx={{ fontSize: '0.85rem' }}><b>{pickedScore.correct || 0}</b>/{total} right</Typography>
                    <Typography sx={{ fontSize: '0.85rem' }}>avg answer <b>{secs((pickedScore.timeMs || 0) / Math.max(1, pickedScore.correct || 1))}</b></Typography>
                </Box>
            )}

            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.2, mt: 3, mb: 1 }}>
                {stat(<Groups />, players, 'players took part', 'rgba(59,130,246,0.12)')}
                {stat(<HelpOutline />, total, total === 1 ? 'question' : 'questions', 'rgba(168,85,247,0.12)')}
                {stat(<EmojiEvents />, best, 'top score', 'var(--sun-soft)')}
                {stat(<CheckCircle />, `${accuracy}%`, 'answered right overall', 'rgba(16,185,129,0.12)')}
            </Box>

            {me && (
                <Box sx={{ mt: 2, p: 1.6, borderRadius: '14px', border: '1px solid var(--line-strong)', background: 'var(--indigo-soft, rgba(163, 19, 63,0.1))', display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontWeight: 600, fontSize: '1.05rem', flex: 1 }}>
                        You finished #{meRank + 1} of {players} with {me.points} pts ({me.correct || 0}/{total} right).
                    </Typography>
                    {meRank < 2 && <Chip icon={<WorkspacePremium />} label="Badge earned" color="success" sx={{ fontWeight: 600 }} />}
                </Box>
            )}

            {/* Full leaderboard with accuracy */}
            <Box sx={{ mt: 3 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
                    <EmojiEvents sx={{ color: '#B07A12' }} />
                    <Typography sx={{ fontWeight: 600, fontSize: '1.25rem', flex: 1 }}>Final leaderboard</Typography>
                    <Button size="small" startIcon={<Celebration />} onClick={() => setRun((r) => r + 1)} sx={{ textTransform: 'none', fontWeight: 600 }}>Celebrate again</Button>
                </Box>
                {scores.length === 0 ? (
                    <Typography sx={{ color: 'var(--text-muted)' }}>No one scored in this quiz.</Typography>
                ) : (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {scores.map((s, i) => {
                            const pct = total ? Math.round(((s.correct || 0) / total) * 100) : 0;
                            const mine = s.uid === meId;
                            return (
                                <Box key={s.uid} role="button" tabIndex={0} onClick={() => setPicked(picked === s.uid ? null : s.uid)} onKeyDown={(e) => { if (e.key === 'Enter') setPicked(picked === s.uid ? null : s.uid); }}
                                    sx={{
                                        display: 'grid', gridTemplateColumns: { xs: '32px 1fr auto', sm: '36px minmax(0,1.4fr) minmax(0,1fr) auto' }, alignItems: 'center', gap: 1.5,
                                        p: 1.2, px: 1.8, borderRadius: '14px', border: '1px solid var(--line-strong)', cursor: 'pointer',
                                        background: mine ? 'var(--sun-soft)' : i === 0 ? 'rgba(245,158,11,0.12)' : 'var(--bg-card)',
                                        outline: picked === s.uid ? '3px solid var(--indigo, #A3133F)' : 'none',
                                        animation: `${rise} .4s ease ${0.9 + Math.min(i, 10) * 0.05}s both`, transition: 'transform .15s', '&:hover': { transform: 'translateX(4px)' },
                                    }}>
                                    <Box sx={{ width: 32, height: 32, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 600, background: PLACE[i]?.color || 'var(--paper-deep, #e2e8f0)', color: i < 3 ? '#fff' : 'var(--ink)', border: '1px solid var(--line-strong)' }}>{i + 1}</Box>
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography sx={{ fontWeight: 600 }} noWrap>{s.name}{mine ? ' (you)' : ''}</Typography>
                                        {i < 2 && <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{i === 0 ? 'Winner badge' : 'Runner-up badge'}</Typography>}
                                    </Box>
                                    <Box sx={{ display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 1 }}>
                                        <Box sx={{ flex: 1, height: 8, borderRadius: 99, background: 'var(--paper-deep, rgba(148,163,184,.25))', overflow: 'hidden' }}>
                                            <Box sx={{ width: `${pct}%`, height: '100%', background: '#2F7A52', borderRadius: 99, transition: 'width .8s ease' }} />
                                        </Box>
                                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 0.3 }}>
                                            {s.correct || 0}/{total} <Timer sx={{ fontSize: 13, ml: 0.5 }} /> {secs((s.timeMs || 0) / Math.max(1, s.correct || 1))}
                                        </Typography>
                                    </Box>
                                    <Typography sx={{ fontWeight: 600, minWidth: 60, textAlign: 'right' }}>{s.points} pts</Typography>
                                </Box>
                            );
                        })}
                    </Box>
                )}
            </Box>
        </Box>
    );
};
