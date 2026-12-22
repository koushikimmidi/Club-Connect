import React, { useEffect, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import { Quiz as QuizIcon } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../services/firebase';

const glow = keyframes`0%,100%{box-shadow:var(--shadow-card)}50%{box-shadow:var(--shadow-card),0 0 0 6px rgba(239,68,68,.25)}`;

/** On an event page: a live quiz is running for this event → "Join". Officers get a link to the quiz studio. */
export const LiveQuizBanner: React.FC<{ eventId: string; canHost: boolean; ongoing: boolean }> = ({ eventId, canHost, ongoing }) => {
    const navigate = useNavigate();
    const [live, setLive] = useState<{ id: string; title: string } | null>(null);
    useEffect(() => onSnapshot(query(collection(db, 'quizzes'), where('eventId', '==', eventId), where('status', '==', 'LIVE')),
        (snap) => setLive(snap.docs[0] ? { id: snap.docs[0].id, title: String((snap.docs[0].data() as any).title || 'Live quiz') } : null),
        () => setLive(null)), [eventId]);
    if (!live && !(canHost && ongoing)) return null;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, p: 2, mb: 3, borderRadius: '16px', border: '1px solid var(--line-strong)', background: live ? 'var(--coral-soft)' : 'var(--sun-soft)', animation: live ? `${glow} 1.6s ease-in-out infinite` : undefined, flexWrap: 'wrap' }}>
            <Box sx={{ width: 44, height: 44, borderRadius: '12px', display: 'grid', placeItems: 'center', background: 'var(--bg-card)', border: '1px solid var(--line-strong)' }}><QuizIcon /></Box>
            <Box sx={{ flex: 1, minWidth: 180 }}>
                <Typography sx={{ fontWeight: 600 }}>{live ? `Live quiz: ${live.title}` : 'Run a live quiz'}</Typography>
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{live ? 'Happening now. Join from your phone; the top two win badges.' : 'Quiz the audience on today\'s content. The top two get badges.'}</Typography>
            </Box>
            {live && <Button variant="contained" onClick={() => navigate(canHost ? `/quiz/${live.id}/host` : `/quiz/${live.id}`)} sx={{ textTransform: 'none', fontWeight: 600 }}>{canHost ? 'Open host screen' : 'Join quiz'}</Button>}
            {!live && <Button variant="contained" onClick={() => navigate(`/officer/quiz/${eventId}`)} sx={{ textTransform: 'none', fontWeight: 600 }}>Open quiz studio</Button>}
        </Box>
    );
};
