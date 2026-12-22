import React, { useEffect, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import { Quiz as QuizIcon } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';

const glow = keyframes`0%,100%{box-shadow:var(--shadow-card)}50%{box-shadow:var(--shadow-card),0 0 0 6px rgba(239,68,68,.25)}`;
const pulse = keyframes`0%,100%{opacity:1}50%{opacity:.35}`;
const REFRESH_MS = 2 * 60 * 1000;

type LiveQuiz = { id: string; title: string; clubName: string; eventName: string };

/**
 * Student dashboard: live quizzes from your clubs or events you registered for.
 * A one-off read (not a live listener) on load, every 2 minutes and when the tab comes back,
 * because the quiz document changes on every question and listening would cost thousands of reads.
 */
export const LiveQuizNow: React.FC<{ clubIds: string[]; eventIds: string[] }> = ({ clubIds, eventIds }) => {
    const navigate = useNavigate();
    const [quizzes, setQuizzes] = useState<LiveQuiz[]>([]);
    const key = `${clubIds.join(',')}|${eventIds.join(',')}`;

    useEffect(() => {
        let alive = true;
        const clubs = new Set(clubIds);
        const events = new Set(eventIds);
        const load = () => {
            if (document.visibilityState === 'hidden') return;
            getDocs(query(collection(db, 'quizzes'), where('status', '==', 'LIVE')))
                .then((snap) => {
                    if (!alive) return;
                    setQuizzes(snap.docs
                        .map((d) => ({ ...(d.data() as any), id: d.id }))
                        .filter((q) => clubs.has(q.clubId) || events.has(q.eventId))
                        .map((q) => ({ id: q.id, title: String(q.title || 'Live quiz'), clubName: String(q.clubName || ''), eventName: String(q.eventName || '') })));
                })
                .catch(() => { if (alive) setQuizzes([]); });
        };
        load();
        const timer = window.setInterval(load, REFRESH_MS);
        document.addEventListener('visibilitychange', load);
        return () => { alive = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', load); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    if (quizzes.length === 0) return null;
    return (
        <Box sx={{ mb: 3, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {quizzes.map((q) => (
                <Box key={q.id} sx={{ display: 'flex', alignItems: 'center', gap: 2, p: 2, borderRadius: '16px', border: '1px solid var(--line-strong)', background: 'var(--coral-soft)', animation: `${glow} 1.6s ease-in-out infinite`, flexWrap: 'wrap' }}>
                    <Box sx={{ width: 48, height: 48, borderRadius: '12px', display: 'grid', placeItems: 'center', background: 'var(--bg-card)', border: '1px solid var(--line-strong)', flexShrink: 0 }}><QuizIcon /></Box>
                    <Box sx={{ flex: 1, minWidth: 180 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, mb: 0.3 }}>
                            <Box sx={{ width: 8, height: 8, borderRadius: '50%', background: '#B42318', animation: `${pulse} 1.2s ease-in-out infinite` }} />
                            <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Live quiz now</Typography>
                        </Box>
                        <Typography sx={{ fontWeight: 600 }}>{q.title}</Typography>
                        <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            {[q.clubName, q.eventName].filter(Boolean).join(' · ')}. The top two win badges.
                        </Typography>
                    </Box>
                    <Button variant="contained" onClick={() => navigate(`/quiz/${q.id}`)} sx={{ textTransform: 'none', fontWeight: 600 }}>Join quiz</Button>
                </Box>
            ))}
        </Box>
    );
};
