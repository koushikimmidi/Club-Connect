import React, { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, Typography } from '@mui/material';
import { ArrowBack, Groups, PlayArrow, SkipNext, Stop } from '@mui/icons-material';
import { QRCodeSVG } from 'qrcode.react';
import { useNavigate, useParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../context/AuthContext';
import {
    LEADERBOARD_SECONDS, Quiz, QuizScore, REVEAL_SECONDS, finishQuiz, getQuizKey, openLobby, revealQuestion,
    showLeaderboard, startQuestion, subscribeAnswerCount, subscribeParticipants, subscribeQuiz, subscribeScores,
} from '../../services/quizService';
import { GlassCard } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';
import { Countdown, Leaderboard, QuestionCard, useServerClock } from './QuizStage';
import { Podium } from './QuizPodium';

/**
 * The quiz host screen (club officers; put it on the projector). It runs the quiz:
 * question (timer) → right answer revealed → leaderboard for 5 s → next question → final podium + badges.
 */
export const QuizHost: React.FC = () => {
    const { quizId = '' } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const [quiz, setQuiz] = useState<Quiz | null | undefined>(undefined);
    const [key, setKey] = useState<number[] | null>(null);
    const [scores, setScores] = useState<QuizScore[]>([]);
    const [joined, setJoined] = useState(0);
    const [answered, setAnswered] = useState(0);
    const [error, setError] = useState('');
    const busy = useRef('');
    const { serverNow, started } = useServerClock(quiz || null);

    useEffect(() => subscribeQuiz(quizId, setQuiz, (e) => setError(e.message)), [quizId]);
    useEffect(() => subscribeScores(quizId, setScores), [quizId]);
    useEffect(() => subscribeParticipants(quizId, setJoined), [quizId]);
    useEffect(() => { getQuizKey(quizId).then(setKey).catch(() => setError('Only this club\'s officers can host this quiz.')); }, [quizId]);
    const idx = quiz?.currentIndex ?? 0;
    useEffect(() => (quiz?.phase === 'question' ? subscribeAnswerCount(quizId, idx, setAnswered) : undefined), [quizId, idx, quiz?.phase]);

    const elapsed = started ? (serverNow - started) / 1000 : 0;
    const last = quiz ? idx >= quiz.questions.length - 1 : false;

    const step = async (reason: string, fn: () => Promise<unknown>) => {
        if (busy.current === reason) return;
        busy.current = reason;
        try { await fn(); } catch (e: any) { setError(e?.message || 'Something went wrong.'); busy.current = ''; }
    };
    const by = { userId: user?.userId || '', name: `${user?.profile?.firstName || ''} ${user?.profile?.lastName || ''}`.trim() || 'Club manager' };

    const advance = () => {
        if (!quiz || !key) return;
        const tag = `${quiz.phase}-${idx}-${started}`;
        if (quiz.phase === 'question') step(tag, () => revealQuestion(quiz, key));
        else if (quiz.phase === 'reveal') step(tag, () => (last ? finishQuiz(quiz, by) : showLeaderboard(quiz.quizId)));
        else if (quiz.phase === 'leaderboard') step(tag, () => startQuestion(quiz.quizId, idx + 1));
    };

    // The automatic timeline.
    useEffect(() => {
        if (!quiz || quiz.status !== 'LIVE' || !key || !started) return;
        if (quiz.phase === 'question' && (elapsed >= quiz.secondsPerQuestion || (joined > 0 && answered >= joined && elapsed > 2))) advance();
        else if (quiz.phase === 'reveal' && elapsed >= REVEAL_SECONDS) advance();
        else if (quiz.phase === 'leaderboard' && elapsed >= LEADERBOARD_SECONDS) advance();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverNow, quiz?.phase, key]);

    const open = async () => {
        if (!quiz) return;
        const ids = new Set<string>();
        try {
            const [club, regs] = await Promise.all([
                getDoc(doc(db, 'clubs', quiz.clubId)),
                getDocs(query(collection(db, 'eventRegistrations'), where('eventId', '==', quiz.eventId))),
            ]);
            ((club.data() as any)?.memberIds || []).forEach((id: string) => ids.add(id));
            regs.docs.forEach((d) => { const r = d.data() as any; if (r.studentId && r.status !== 'CANCELLED') ids.add(r.studentId); });
        } catch { /* notifications are a bonus */ }
        if (user) ids.delete(user.userId);
        step('lobby', () => openLobby(quiz, Array.from(ids)));
    };

    if (quiz === undefined) return <PageLoader label="Opening the quiz" />;
    if (!quiz) return <Alert severity="error">This quiz doesn’t exist any more.</Alert>;
    const joinUrl = `${window.location.origin}/quiz/${quiz.quizId}`;
    const left = quiz.secondsPerQuestion - elapsed;

    return (
        <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
                <Button startIcon={<ArrowBack />} onClick={() => navigate(`/officer/quiz/${quiz.eventId}`)} sx={{ textTransform: 'none' }}>Quizzes</Button>
                <Typography sx={{ fontWeight: 600, fontSize: '1.3rem', flex: 1 }} noWrap>{quiz.title}</Typography>
                <Chip icon={<Groups />} label={`${joined} joined`} sx={{ fontWeight: 600 }} />
                {quiz.status === 'LIVE' && quiz.phase !== 'lobby' && (
                    <>
                        <Button variant="outlined" startIcon={<SkipNext />} onClick={advance} sx={{ textTransform: 'none' }}>Next</Button>
                        <Button variant="outlined" color="error" startIcon={<Stop />} onClick={() => { if (window.confirm('End the quiz now? Current scores become final.')) step('end', () => finishQuiz(quiz, by)); }} sx={{ textTransform: 'none' }}>End</Button>
                    </>
                )}
            </Box>
            {error && <Alert severity="error" onClose={() => setError('')} sx={{ mb: 2 }}>{error}</Alert>}

            <GlassCard sx={{ p: { xs: 2, md: 4 }, minHeight: 420 }}>
                {(quiz.status === 'DRAFT' || (quiz.status === 'LIVE' && quiz.phase === 'lobby')) && (
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: '1fr auto' }, gap: 4, alignItems: 'center' }}>
                        <Box>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{quiz.eventName}</Typography>
                            <Typography sx={{ fontWeight: 600, fontSize: { xs: '1.8rem', md: '2.6rem' }, lineHeight: 1.1, my: 1 }}>{quiz.title}</Typography>
                            <Typography sx={{ color: 'var(--text-secondary)', mb: 2 }}>{quiz.questions.length} questions · {quiz.secondsPerQuestion} seconds each · winner and runner-up get badges.</Typography>
                            {quiz.status === 'DRAFT' ? (
                                <Button size="large" variant="contained" onClick={open} sx={{ textTransform: 'none', fontWeight: 600 }}>Open the lobby</Button>
                            ) : (
                                <>
                                    <Typography sx={{ mb: 2, fontWeight: 600 }}>Students: scan the code or open <Box component="span" sx={{ color: 'var(--accent-text)' }}>{joinUrl.replace(/^https?:\/\//, '')}</Box>. Club members and registered students got a notification.</Typography>
                                    <Button size="large" variant="contained" startIcon={<PlayArrow />} disabled={joined === 0} onClick={() => step('start', () => startQuestion(quiz.quizId, 0))} sx={{ textTransform: 'none', fontWeight: 600 }}>
                                        {joined === 0 ? 'Waiting for players…' : `Start with ${joined} player${joined === 1 ? '' : 's'}`}
                                    </Button>
                                </>
                            )}
                        </Box>
                        {quiz.status === 'LIVE' && (
                            <Box sx={{ p: 2, background: '#fff', borderRadius: '16px', border: '1px solid var(--line-strong)', justifySelf: 'center' }}>
                                <QRCodeSVG value={joinUrl} size={200} />
                            </Box>
                        )}
                    </Box>
                )}

                {quiz.status === 'LIVE' && quiz.phase === 'question' && (
                    <Box>
                        <Box sx={{ mb: 2 }}><Countdown total={quiz.secondsPerQuestion} left={left} /></Box>
                        <QuestionCard quiz={quiz} index={idx} big />
                        <Typography sx={{ mt: 2, textAlign: 'center', fontWeight: 600, color: 'var(--text-muted)' }}>{answered} of {joined} answered</Typography>
                    </Box>
                )}
                {quiz.status === 'LIVE' && quiz.phase === 'reveal' && (
                    <QuestionCard quiz={quiz} index={idx} correct={quiz.revealed?.[String(idx)]} big />
                )}
                {quiz.status === 'LIVE' && quiz.phase === 'leaderboard' && (
                    <Box>
                        <Leaderboard scores={scores} />
                        <Typography sx={{ mt: 2, textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>Next question in {Math.max(0, Math.ceil(LEADERBOARD_SECONDS - elapsed))}…</Typography>
                    </Box>
                )}
                {quiz.status === 'ENDED' && <Podium quiz={quiz} scores={scores} />}
            </GlassCard>
        </Box>
    );
};
