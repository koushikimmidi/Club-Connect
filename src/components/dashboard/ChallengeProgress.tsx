import React, { useEffect, useState } from 'react';
import { Box, LinearProgress, Typography, Chip } from '@mui/material';
import { EmojiEvents } from '@mui/icons-material';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { Engagement } from '../../types';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { catalogService } from '../../services/catalogService';
import { toMs } from '../../utils/eventUtils';

// One attendance read per dashboard visit, shared by all challenge cards.
let attendanceCache: { uid: string; at: number; list: { eventId: string; ts: number }[] } | null = null;
async function myAttendance(uid: string) {
    if (attendanceCache && attendanceCache.uid === uid && Date.now() - attendanceCache.at < 60_000) return attendanceCache.list;
    const records = await attendanceRepository.getAttendanceByUser(uid);
    const list = records.map((r) => ({ eventId: r.eventId, ts: toMs(r.timestamp) }));
    attendanceCache = { uid, at: Date.now(), list };
    return list;
}

/** Live progress for a CHALLENGE engagement, e.g. "Attend 5 workshops" → 3 / 5. */
export const ChallengeProgress: React.FC<{ engagement: Engagement; userId: string }> = ({ engagement, userId }) => {
    const goal = engagement.challengeGoal;
    const [progress, setProgress] = useState<number | null>(null);
    const [completed, setCompleted] = useState(false);

    useEffect(() => {
        if (!goal) return;
        let cancelled = false;
        (async () => {
            const [attendance, events, completion] = await Promise.all([
                myAttendance(userId),
                catalogService.getEvents(),
                getDoc(doc(db, 'challengeCompletions', `${engagement.engagementId}_${userId}`)).catch(() => null),
            ]);
            const byId = new Map(events.map((e) => [e.eventId, e]));
            const start = toMs(engagement.createdAt);
            const end = toMs(engagement.deadline) || Number.MAX_SAFE_INTEGER;
            const count = attendance.filter((a) => {
                if (a.ts < start || a.ts > end) return false;
                const ev = byId.get(a.eventId);
                if (goal.eventType && ev?.type !== goal.eventType) return false;
                if (goal.sameClubOnly && ev?.clubId !== engagement.clubId) return false;
                return true;
            }).length;
            if (!cancelled) {
                setProgress(count);
                setCompleted(!!completion?.exists());
            }
        })().catch((e) => console.error('Challenge progress failed:', e));
        return () => {
            cancelled = true;
        };
    }, [engagement.engagementId, userId]);

    if (!goal) return null;
    const target = Math.max(1, goal.target);
    const value = Math.min(progress ?? 0, target);
    const done = completed || value >= target;

    return (
        <Box sx={{ mt: 1.5 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>
                    {progress === null ? 'Checking progress…' : `${value} / ${target} ${goal.eventType ? goal.eventType.toLowerCase() + 's' : 'events'} attended`}
                </Typography>
                {done && <Chip size="small" color="success" icon={<EmojiEvents />} label={completed ? 'Completed' : 'Goal reached!'} />}
            </Box>
            <LinearProgress variant="determinate" value={(value / target) * 100} color={done ? 'success' : 'primary'} sx={{ height: 8, borderRadius: 4 }} />
            {done && !completed && (
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-muted)', mt: 0.5 }}>
                    Your completion and +30 points are recorded overnight.
                </Typography>
            )}
        </Box>
    );
};
