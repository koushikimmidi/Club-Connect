import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Alert, Box, Button, Chip, CircularProgress, IconButton, MenuItem, Radio, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import { AddPhotoAlternate, ArrowBack, Close, DeleteOutline, Edit, PlayArrow, Quiz as QuizIcon, Save } from '@mui/icons-material';
import { useNavigate, useParams } from 'react-router-dom';
import { Event } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { eventRepository } from '../../repositories/eventRepository';
import { uploadImage } from '../../services/uploadService';
import { Quiz, QuizQuestion, TIMER_CHOICES, deleteQuiz, getQuizKey, listQuizzesForEvent, saveQuiz } from '../../services/quizService';
import { GlassCard } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';

const LETTERS = ['A', 'B', 'C', 'D'];
const OPTION_COLORS = ['#B42318', '#A3133F', '#B07A12', '#2F7A52'];
const blankQuestion = (): QuizQuestion => ({ text: '', options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], points: 10 });

/** A small "add / change / remove image" control used for questions and options. */
const ImagePick: React.FC<{ url?: string; folder: string; onChange: (url?: string) => void; compact?: boolean }> = ({ url, folder, onChange, compact }) => {
    const ref = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const pick = async (f?: File) => {
        if (!f) return;
        setBusy(true);
        try { onChange((await uploadImage(f, folder, { maxDimension: 1280 })).url); }
        catch (e: any) { alert(e?.message || 'Upload failed'); }
        finally { setBusy(false); if (ref.current) ref.current.value = ''; }
    };
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <input ref={ref} hidden type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
            {url ? (
                <Box sx={{ position: 'relative' }}>
                    <Box component="img" src={url} alt="" sx={{ height: compact ? 40 : 64, maxWidth: compact ? 70 : 140, objectFit: 'cover', borderRadius: '8px', border: '1.5px solid var(--border-light)' }} />
                    <IconButton size="small" aria-label="Remove image" onClick={() => onChange(undefined)} sx={{ position: 'absolute', top: -10, right: -10, background: 'var(--bg-card)', border: '1px solid var(--border-light)', width: 22, height: 22 }}><Close sx={{ fontSize: 14 }} /></IconButton>
                </Box>
            ) : (
                <Tooltip title="Add an image">
                    <span>
                        <IconButton size="small" aria-label="Add an image" onClick={() => ref.current?.click()} disabled={busy}>
                            {busy ? <CircularProgress size={18} /> : <AddPhotoAlternate fontSize="small" />}
                        </IconButton>
                    </span>
                </Tooltip>
            )}
        </Box>
    );
};

/**
 * Club Manager → Events → an event → Live quiz: build quizzes for that event and start them.
 * Each question has text and/or an image, four options (text and/or image), one right answer and its points.
 */
export const QuizStudio: React.FC = () => {
    const { eventId = '' } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const [event, setEvent] = useState<Event | null>(null);
    const [quizzes, setQuizzes] = useState<Quiz[] | null>(null);
    const [editing, setEditing] = useState<{ quizId?: string; title: string; seconds: number; questions: QuizQuestion[]; answers: number[] } | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const load = useCallback(async () => {
        const [ev, list] = await Promise.all([eventRepository.getEventById(eventId).catch(() => null), listQuizzesForEvent(eventId).catch(() => [])]);
        setEvent(ev); setQuizzes(list);
    }, [eventId]);
    useEffect(() => { load(); }, [load]);

    const newQuiz = () => setEditing({ title: '', seconds: 30, questions: [blankQuestion(), blankQuestion(), blankQuestion(), blankQuestion(), blankQuestion()], answers: [0, 0, 0, 0, 0] });
    const editQuiz = async (q: Quiz) => {
        const key = await getQuizKey(q.quizId).catch(() => [] as number[]);
        setEditing({ quizId: q.quizId, title: q.title, seconds: q.secondsPerQuestion, questions: q.questions.map((x) => ({ ...x, options: x.options.map((o) => ({ ...o })) })), answers: q.questions.map((_, i) => key[i] ?? 0) });
    };
    const setCount = (n: number) => setEditing((e) => {
        if (!e) return e;
        const qs = [...e.questions], ans = [...e.answers];
        while (qs.length < n) { qs.push(blankQuestion()); ans.push(0); }
        return { ...e, questions: qs.slice(0, n), answers: ans.slice(0, n) };
    });
    const patchQ = (i: number, patch: Partial<QuizQuestion>) => setEditing((e) => e && ({ ...e, questions: e.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) }));
    const patchOpt = (i: number, k: number, patch: { text?: string; imageUrl?: string }) => setEditing((e) => e && ({
        ...e, questions: e.questions.map((q, j) => (j === i ? { ...q, options: q.options.map((o, m) => (m === k ? { ...o, ...patch } : o)) } : q)),
    }));

    const save = async (thenHost = false) => {
        if (!editing || !event || !user) return;
        if (!editing.title.trim()) { setError('Name the quiz: the winner and runner-up badges use this name.'); return; }
        const bad = editing.questions.findIndex((q) => (!q.text.trim() && !q.imageUrl) || q.options.some((o) => !o.text.trim() && !o.imageUrl));
        if (bad >= 0) { setError(`Question ${bad + 1}: add the question (text or image) and all four options.`); return; }
        setSaving(true); setError('');
        try {
            const id = await saveQuiz({
                quizId: editing.quizId, clubId: event.clubId, clubName: (event.clubName || '').trim() || 'Club', eventId: event.eventId, eventName: event.name,
                title: editing.title, questions: editing.questions, secondsPerQuestion: editing.seconds, createdBy: user.userId,
            }, editing.answers);
            setEditing(null);
            await load();
            if (thenHost) navigate(`/quiz/${id}/host`);
        } catch (e: any) {
            setError(e?.message || 'Could not save the quiz.');
        } finally {
            setSaving(false);
        }
    };

    if (quizzes === null) return <PageLoader label="Loading quizzes" />;
    const folder = `clubs/${event?.clubId || 'unknown'}/quiz`;

    return (
        <Box sx={{ maxWidth: 1000, mx: 'auto' }}>
            <Button startIcon={<ArrowBack />} onClick={() => navigate(-1)} sx={{ textTransform: 'none', mb: 1 }}>Back</Button>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3, flexWrap: 'wrap' }}>
                <Box sx={{ width: 48, height: 48, borderRadius: '14px', display: 'grid', placeItems: 'center', background: 'var(--sun-soft)', border: '1px solid var(--line-strong)' }}><QuizIcon /></Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="h4" sx={{ fontWeight: 600, fontSize: { xs: '1.5rem', sm: '2rem' } }}>Live quiz</Typography>
                    <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{event?.name || 'Event'} · {event?.clubName}</Typography>
                </Box>
                {!editing && <Button variant="contained" onClick={newQuiz} sx={{ textTransform: 'none', fontWeight: 600 }}>New quiz</Button>}
            </Box>

            {error && <Alert severity="error" onClose={() => setError('')} sx={{ mb: 2 }}>{error}</Alert>}

            {editing ? (
                <GlassCard sx={{ p: { xs: 2, sm: 3 } }}>
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: '2fr 1fr 1fr' }, gap: 2, mb: 3 }}>
                        <TextField label="Quiz name" placeholder="e.g. Cyber Trivia Round 1" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} inputProps={{ maxLength: 80 }} helperText="Used for the winner & runner-up badges" />
                        <TextField select label="Questions" value={editing.questions.length} onChange={(e) => setCount(Number(e.target.value))}>
                            {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
                        </TextField>
                        <TextField select label="Time per question" value={editing.seconds} onChange={(e) => setEditing({ ...editing, seconds: Number(e.target.value) })} helperText="Then the answer is shown">
                            {TIMER_CHOICES.map((s) => <MenuItem key={s} value={s}>{s} seconds</MenuItem>)}
                        </TextField>
                    </Box>

                    <Stack spacing={2.5}>
                        {editing.questions.map((q, i) => (
                            <Box key={i} sx={{ p: 2, borderRadius: '16px', border: '2px solid var(--border-light)', background: 'var(--paper)' }}>
                                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 1.5 }}>
                                    <Chip label={`Q${i + 1}`} sx={{ fontWeight: 600, mt: 1 }} />
                                    <TextField fullWidth multiline label="Question (text, an image, or both)" value={q.text} onChange={(e) => patchQ(i, { text: e.target.value })} inputProps={{ maxLength: 300 }} />
                                    <Box sx={{ mt: 1 }}><ImagePick url={q.imageUrl} folder={folder} onChange={(url) => patchQ(i, { imageUrl: url })} /></Box>
                                    <TextField type="number" label="Points" value={q.points} onChange={(e) => patchQ(i, { points: Number(e.target.value) })} inputProps={{ min: 1, max: 1000 }} sx={{ width: 96, flexShrink: 0 }} />
                                </Box>
                                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(2, minmax(0,1fr))' }, gap: 1.2 }}>
                                    {q.options.map((o, k) => {
                                        const right = editing.answers[i] === k;
                                        return (
                                            <Box key={k} sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1, borderRadius: '12px', border: `2px solid ${right ? '#2F7A52' : 'var(--border-light)'}`, background: right ? 'rgba(22,163,74,0.08)' : 'var(--bg-card)' }}>
                                                <Box sx={{ width: 28, height: 28, borderRadius: '8px', display: 'grid', placeItems: 'center', color: '#fff', fontWeight: 600, background: OPTION_COLORS[k], flexShrink: 0 }}>{LETTERS[k]}</Box>
                                                <TextField variant="standard" fullWidth placeholder={`Option ${LETTERS[k]} (text or image)`} value={o.text} onChange={(e) => patchOpt(i, k, { text: e.target.value })} inputProps={{ maxLength: 150 }} />
                                                <ImagePick compact url={o.imageUrl} folder={folder} onChange={(url) => patchOpt(i, k, { imageUrl: url })} />
                                                <Tooltip title="Right answer">
                                                    <Radio checked={right} onChange={() => setEditing({ ...editing, answers: editing.answers.map((a, j) => (j === i ? k : a)) })} inputProps={{ 'aria-label': `Option ${LETTERS[k]} is the right answer` }} sx={{ color: '#2F7A52', '&.Mui-checked': { color: '#2F7A52' } }} />
                                                </Tooltip>
                                            </Box>
                                        );
                                    })}
                                </Box>
                            </Box>
                        ))}
                    </Stack>

                    <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', mt: 3, flexWrap: 'wrap' }}>
                        <Button onClick={() => setEditing(null)} disabled={saving} sx={{ textTransform: 'none' }}>Cancel</Button>
                        <Button variant="outlined" startIcon={<Save />} onClick={() => save(false)} disabled={saving} sx={{ textTransform: 'none', fontWeight: 600 }}>Save quiz</Button>
                        <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <PlayArrow />} onClick={() => save(true)} disabled={saving} sx={{ textTransform: 'none', fontWeight: 600 }}>Save & host now</Button>
                    </Box>
                </GlassCard>
            ) : quizzes.length === 0 ? (
                <GlassCard sx={{ p: 4, textAlign: 'center' }}>
                    <Typography sx={{ fontWeight: 600, mb: 0.5 }}>No quizzes for this event yet</Typography>
                    <Typography sx={{ color: 'var(--text-muted)', mb: 2 }}>Make a quick quiz on what was covered. Students join from their phones, and the top two get badges.</Typography>
                    <Button variant="contained" onClick={newQuiz} sx={{ textTransform: 'none', fontWeight: 600 }}>Create a quiz</Button>
                </GlassCard>
            ) : (
                <Stack spacing={1.5}>
                    {quizzes.map((q) => (
                        <GlassCard key={q.quizId} sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                            <Box sx={{ flex: 1, minWidth: 200 }}>
                                <Typography sx={{ fontWeight: 600 }}>{q.title}</Typography>
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{q.questions.length} questions · {q.secondsPerQuestion}s each{q.winner ? ` · Winner: ${q.winner.name}` : ''}</Typography>
                            </Box>
                            <Chip size="small" label={q.status === 'LIVE' ? 'Live now' : q.status === 'ENDED' ? 'Finished' : 'Draft'} color={q.status === 'LIVE' ? 'error' : q.status === 'ENDED' ? 'default' : 'primary'} />
                            {q.status !== 'LIVE' && <Tooltip title="Edit"><IconButton aria-label={`Edit ${q.title}`} onClick={() => editQuiz(q)}><Edit fontSize="small" /></IconButton></Tooltip>}
                            {q.status !== 'LIVE' && <Tooltip title="Delete"><IconButton aria-label={`Delete ${q.title}`} onClick={async () => { if (window.confirm(`Delete "${q.title}"?`)) { await deleteQuiz(q.quizId); load(); } }} sx={{ color: '#B42318' }}><DeleteOutline fontSize="small" /></IconButton></Tooltip>}
                            <Button variant="contained" startIcon={<PlayArrow />} onClick={() => navigate(`/quiz/${q.quizId}/host`)} sx={{ textTransform: 'none', fontWeight: 600 }}>
                                {q.status === 'LIVE' ? 'Open host screen' : q.status === 'ENDED' ? 'Results' : 'Host'}
                            </Button>
                        </GlassCard>
                    ))}
                </Stack>
            )}
        </Box>
    );
};
