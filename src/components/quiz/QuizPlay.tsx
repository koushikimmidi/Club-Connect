import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import { CheckCircle, Cancel, HourglassTop, Login } from '@mui/icons-material';
import { useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Quiz, QuizScore, isJoined, joinQuiz, myAnswer, submitAnswer, subscribeQuiz, subscribeScores } from '../../services/quizService';
import { GlassCard } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';
import { Countdown, Leaderboard, QuestionCard, useServerClock } from './QuizStage';
import { Podium } from './QuizPodium';

const pulse = keyframes`0%,100%{transform:scale(1)}50%{transform:scale(1.08)}`;

/** A student playing a live quiz on their phone. */
export const QuizPlay: React.FC = () => {
    const { quizId = '' } = useParams();
    const { user } = useAuth();
    const [quiz, setQuiz] = useState<Quiz | null | undefined>(undefined);
    const [scores, setScores] = useState<QuizScore[]>([]);
    const [joined, setJoined] = useState<boolean | null>(null);
    const [picked, setPicked] = useState<Record<number, number>>({});
    const [error, setError] = useState('');
    const { serverNow, started } = useServerClock(quiz || null);
    const me = user ? { userId: user.userId, name: `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || 'Student' } : null;

    useEffect(() => subscribeQuiz(quizId, setQuiz, (e) => setError(e.message)), [quizId]);
    useEffect(() => subscribeScores(quizId, setScores), [quizId]);
    useEffect(() => { if (user) isJoined(quizId, user.userId).then(setJoined).catch(() => setJoined(false)); }, [quizId, user]);
    const idx = quiz?.currentIndex ?? 0;
    // After a refresh, remember what I already answered for this question.
    useEffect(() => {
        if (!user || !joined || quiz?.phase === 'lobby' || picked[idx] !== undefined) return;
        myAnswer(quizId, user.userId, idx).then((c) => { if (c != null) setPicked((p) => ({ ...p, [idx]: c })); }).catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idx, joined]);

    const join = async () => {
        if (!me) return;
        try { await joinQuiz(quizId, me); setJoined(true); }
        catch { setError('You can join if you are a member of this club or registered for the event.'); }
    };
    const answer = async (k: number) => {
        if (!me || picked[idx] !== undefined) return;
        setPicked((p) => ({ ...p, [idx]: k }));
        try { await submitAnswer(quizId, idx, k, me); }
        catch { setPicked((p) => { const n = { ...p }; delete n[idx]; return n; }); setError('Too late: that question has closed.'); }
    };

    if (quiz === undefined || joined === null) return <PageLoader label="Joining the quiz" />;
    if (!quiz) return <Alert severity="error">This quiz doesn’t exist any more.</Alert>;

    const elapsed = started ? (serverNow - started) / 1000 : 0;
    const myScore = scores.find((s) => s.uid === user?.userId);
    const myRank = scores.findIndex((s) => s.uid === user?.userId);
    const correct = quiz.revealed?.[String(idx)];
    const gotIt = picked[idx] !== undefined && picked[idx] === correct;

    return (
        <Box sx={{ maxWidth: 760, mx: 'auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
                <Typography sx={{ fontWeight: 800, fontSize: '1.3rem', flex: 1 }}>{quiz.title}</Typography>
                {joined && quiz.status !== 'DRAFT' && <Typography sx={{ fontWeight: 800 }}>{myScore?.points || 0} pts{myRank >= 0 ? ` · #${myRank + 1}` : ''}</Typography>}
            </Box>
            {error && <Alert severity="warning" onClose={() => setError('')} sx={{ mb: 2 }}>{error}</Alert>}

            <GlassCard sx={{ p: { xs: 2, sm: 3 }, minHeight: 360 }}>
                {quiz.status === 'DRAFT' && (
                    <Box sx={{ textAlign: 'center', py: 6 }}>
                        <HourglassTop sx={{ fontSize: 48, color: 'var(--text-muted)' }} />
                        <Typography sx={{ fontWeight: 800, mt: 1 }}>The quiz hasn't opened yet.</Typography>
                        <Typography sx={{ color: 'var(--text-muted)' }}>Keep this page open: it starts here automatically.</Typography>
                    </Box>
                )}

                {quiz.status === 'LIVE' && !joined && (
                    <Box sx={{ textAlign: 'center', py: 6 }}>
                        <Typography sx={{ fontWeight: 800, fontSize: '1.5rem', mb: 1 }}>{quiz.clubName} · {quiz.eventName}</Typography>
                        <Typography sx={{ color: 'var(--text-muted)', mb: 3 }}>{quiz.questions.length} questions · {quiz.secondsPerQuestion}s each. Top two win badges.</Typography>
                        <Button size="large" variant="contained" startIcon={<Login />} onClick={join} sx={{ textTransform: 'none', fontWeight: 800, px: 4 }}>Join the quiz</Button>
                    </Box>
                )}

                {quiz.status === 'LIVE' && joined && quiz.phase === 'lobby' && (
                    <Box sx={{ textAlign: 'center', py: 6 }}>
                        <Box sx={{ fontSize: 56, animation: `${pulse} 1.4s ease-in-out infinite` }} aria-hidden="true">🎯</Box>
                        <Typography sx={{ fontWeight: 800, fontSize: '1.4rem', mt: 1 }}>You're in!</Typography>
                        <Typography sx={{ color: 'var(--text-muted)' }}>Waiting for the host to start…</Typography>
                    </Box>
                )}

                {quiz.status === 'LIVE' && joined && quiz.phase === 'question' && (
                    <Box>
                        <Box sx={{ mb: 2 }}><Countdown total={quiz.secondsPerQuestion} left={quiz.secondsPerQuestion - elapsed} /></Box>
                        <QuestionCard quiz={quiz} index={idx} picked={picked[idx] ?? null} onPick={answer} disabled={picked[idx] !== undefined || elapsed >= quiz.secondsPerQuestion} />
                        {picked[idx] !== undefined && <Typography sx={{ mt: 2, textAlign: 'center', fontWeight: 700, color: 'var(--text-muted)' }}>Answer locked in. Waiting for the others…</Typography>}
                    </Box>
                )}

                {quiz.status === 'LIVE' && joined && quiz.phase === 'reveal' && (
                    <Box>
                        <Box sx={{ textAlign: 'center', mb: 2, color: gotIt ? '#16a34a' : '#dc2626' }}>
                            {gotIt ? <CheckCircle sx={{ fontSize: 56 }} /> : <Cancel sx={{ fontSize: 56 }} />}
                            <Typography sx={{ fontWeight: 800, fontSize: '1.4rem' }}>
                                {picked[idx] === undefined ? 'Time\'s up!' : gotIt ? `Correct! +${quiz.questions[idx]?.points || 0}` : 'Not this time'}
                            </Typography>
                        </Box>
                        <QuestionCard quiz={quiz} index={idx} picked={picked[idx] ?? null} correct={correct} />
                    </Box>
                )}

                {quiz.status === 'LIVE' && joined && quiz.phase === 'leaderboard' && <Leaderboard scores={scores} meId={user?.userId} />}

                {quiz.status === 'ENDED' && (
                    <Box>
                        {(quiz.winner?.uid === user?.userId || quiz.runnerUp?.uid === user?.userId) && (
                            <Alert severity="success" sx={{ mb: 2, fontWeight: 700 }}>
                                {quiz.winner?.uid === user?.userId ? 'You won! 🏆' : 'You came second! 🥈'} Your badge is in Badges & Certificates.
                            </Alert>
                        )}
                        <Podium quiz={quiz} scores={scores} meId={user?.userId} />
                    </Box>
                )}
            </GlassCard>
        </Box>
    );
};
