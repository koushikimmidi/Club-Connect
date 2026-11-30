import React, { useEffect, useState } from 'react';
import { Box, Typography, Button, TextField, Alert, IconButton, Tooltip, Chip, Divider } from '@mui/material';
import { Forum, Add, PushPin, Delete, ArrowBack, Send, Flag } from '@mui/icons-material';
import { ReportDialog } from '../shared/ReportDialog';
import { ReportTargetType } from '../../services/moderationService';
import { GlassCard } from '../shared/DesignSystem';
import { Club, ForumReply, ForumThread, User } from '../../types';
import { forumService } from '../../services/forumService';
import { userRepository } from '../../repositories/userRepository';

import { PageLoader } from '../shared/PageLoader';
interface Props {
    club: Club;
    userId: string;
    canPost: boolean;   // members and officers
    canModerate: boolean; // officers / admin
    color: string;
}

const timeAgo = (ts: any) => {
    const ms = ts?.toMillis?.() ?? 0;
    if (!ms) return '';
    const diff = Date.now() - ms;
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24);
    return d < 30 ? `${d}d ago` : new Date(ms).toLocaleDateString();
};

/** Club discussion forum: topics + replies. Members post; officers pin and moderate. */
export const ClubDiscussionTab: React.FC<Props> = ({ club, userId, canPost, canModerate, color }) => {
    const [threads, setThreads] = useState<ForumThread[]>([]);
    const [authors, setAuthors] = useState<Record<string, User>>({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const [showNew, setShowNew] = useState(false);
    const [newTitle, setNewTitle] = useState('');
    const [newContent, setNewContent] = useState('');
    const [posting, setPosting] = useState(false);

    const [openThread, setOpenThread] = useState<ForumThread | null>(null);
    const [replies, setReplies] = useState<ForumReply[]>([]);
    const [replyText, setReplyText] = useState('');
    const [loadingReplies, setLoadingReplies] = useState(false);
    const [reportTarget, setReportTarget] = useState<{ type: ReportTargetType; id: string; userId: string; snippet?: string; clubId?: string } | null>(null);
    const [notice, setNotice] = useState('');

    const loadAuthors = async (ids: string[]) => {
        const missing = ids.filter((id) => id && !authors[id]);
        if (missing.length === 0) return;
        const users = await userRepository.getUsersByIds(missing);
        setAuthors((prev) => {
            const next = { ...prev };
            users.forEach((u) => (next[u.userId] = u));
            return next;
        });
    };

    const nameOf = (id: string) => {
        if (id === userId) return 'You';
        const u = authors[id];
        return u ? `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || 'Member' : 'Member';
    };

    const loadThreads = async () => {
        setLoading(true);
        try {
            const list = await forumService.getClubThreads(club.clubId);
            setThreads(list);
            await loadAuthors(list.map((t) => t.authorId));
        } catch (e) {
            console.error('Failed to load discussions:', e);
            setError('Could not load discussions.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadThreads();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [club.clubId]);

    const open = async (t: ForumThread) => {
        setOpenThread(t);
        setLoadingReplies(true);
        try {
            const list = await forumService.getThreadReplies(t.threadId);
            setReplies(list);
            await loadAuthors(list.map((r) => r.authorId));
        } finally {
            setLoadingReplies(false);
        }
    };

    const createThread = async () => {
        setPosting(true);
        setError('');
        try {
            await forumService.createThread(club.clubId, userId, newTitle.trim(), newContent.trim());
            setNewTitle('');
            setNewContent('');
            setShowNew(false);
            await loadThreads();
        } catch (e: any) {
            setError(e?.message || 'Could not post.');
        } finally {
            setPosting(false);
        }
    };

    const sendReply = async () => {
        if (!openThread || !replyText.trim()) return;
        setPosting(true);
        try {
            const r = await forumService.postReply(openThread.threadId, userId, replyText.trim());
            setReplies((prev) => [...prev, r]);
            setReplyText('');
        } catch (e: any) {
            setError(e?.message || 'Could not reply.');
        } finally {
            setPosting(false);
        }
    };

    const togglePin = async (t: ForumThread) => {
        await forumService.setThreadPinned(t.threadId, !t.isPinned);
        await loadThreads();
    };

    const removeThread = async (t: ForumThread) => {
        if (!window.confirm(`Delete "${t.title}"?`)) return;
        await forumService.deleteThread(t.threadId);
        setOpenThread(null);
        await loadThreads();
    };

    const removeReply = async (r: ForumReply) => {
        if (!window.confirm('Delete this reply?')) return;
        await forumService.deleteReply(r.replyId);
        setReplies((prev) => prev.filter((x) => x.replyId !== r.replyId));
    };

    return (
        <GlassCard sx={{ p: 4, background: 'var(--bg-card)', borderRadius: '20px', border: '1px solid var(--border-light)' }}>
            {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
            {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert>}
            <ReportDialog
                open={!!reportTarget}
                onClose={() => setReportTarget(null)}
                reporterId={userId}
                target={reportTarget}
                onReported={() => setNotice('Thanks — an admin will review this.')}
            />

            {openThread ? (
                <Box>
                    <Button startIcon={<ArrowBack />} onClick={() => setOpenThread(null)} sx={{ textTransform: 'none', mb: 2 }}>
                        All topics
                    </Button>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                        <Typography variant="h6" sx={{ fontWeight: 800 }}>{openThread.title}</Typography>
                        <Box>
                            {openThread.authorId !== userId && (
                                <Tooltip title="Report">
                                    <IconButton size="small" onClick={() => setReportTarget({ type: 'FORUM_THREAD', id: openThread.threadId, userId: openThread.authorId, snippet: `${openThread.title}: ${openThread.content}`, clubId: club.clubId })}>
                                        <Flag fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            )}
                            {(canModerate || openThread.authorId === userId) && (
                                <Tooltip title="Delete topic">
                                    <IconButton size="small" onClick={() => removeThread(openThread)}><Delete fontSize="small" /></IconButton>
                                </Tooltip>
                            )}
                        </Box>
                    </Box>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mb: 1.5 }}>
                        {nameOf(openThread.authorId)} · {timeAgo(openThread.createdAt)}
                    </Typography>
                    <Typography sx={{ whiteSpace: 'pre-wrap', fontSize: '0.92rem', mb: 2.5 }}>{openThread.content}</Typography>
                    <Divider sx={{ mb: 2 }} />

                    {loadingReplies ? (
                        <PageLoader inline minHeight={160} />
                    ) : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mb: 2 }}>
                            {replies.length === 0 && (
                                <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No replies yet.</Typography>
                            )}
                            {replies.map((r) => (
                                <Box key={r.replyId} sx={{ p: 1.6, borderRadius: '12px', bgcolor: r.authorId === userId ? `${color}08` : 'var(--bg-subtle, rgba(0,0,0,0.02))' }}>
                                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 700 }}>
                                            {nameOf(r.authorId)} <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>· {timeAgo(r.createdAt)}</span>
                                        </Typography>
                                        <Box>
                                            {r.authorId !== userId && (
                                                <IconButton size="small" title="Report" onClick={() => setReportTarget({ type: 'FORUM_REPLY', id: r.replyId, userId: r.authorId, snippet: r.content, clubId: club.clubId })}>
                                                    <Flag sx={{ fontSize: '1rem' }} />
                                                </IconButton>
                                            )}
                                            {(canModerate || r.authorId === userId) && (
                                                <IconButton size="small" onClick={() => removeReply(r)}><Delete sx={{ fontSize: '1rem' }} /></IconButton>
                                            )}
                                        </Box>
                                    </Box>
                                    <Typography sx={{ whiteSpace: 'pre-wrap', fontSize: '0.88rem' }}>{r.content}</Typography>
                                </Box>
                            ))}
                        </Box>
                    )}

                    {canPost ? (
                        <Box sx={{ display: 'flex', gap: 1 }}>
                            <TextField
                                fullWidth size="small" multiline maxRows={4} placeholder="Write a reply…"
                                value={replyText} onChange={(e) => setReplyText(e.target.value)} inputProps={{ maxLength: 2000 }}
                            />
                            <IconButton aria-label="Send reply" disabled={posting || !replyText.trim()} onClick={sendReply} sx={{ color }}><Send /></IconButton>
                        </Box>
                    ) : (
                        <Alert severity="info">Join the club to reply.</Alert>
                    )}
                </Box>
            ) : (
                <>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, gap: 2, flexWrap: 'wrap' }}>
                        <Typography variant="h5" sx={{ fontWeight: 850, display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                            <Forum sx={{ color }} /> Discussion
                        </Typography>
                        {canPost && !showNew && (
                            <Button startIcon={<Add />} onClick={() => setShowNew(true)} sx={{ textTransform: 'none', color }}>New topic</Button>
                        )}
                    </Box>
                    <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.88rem', mb: 3 }}>
                        Ask questions, share ideas and plan activities with other members.
                    </Typography>

                    {showNew && (
                        <Box sx={{ p: 2.5, mb: 3, borderRadius: '14px', border: `1px dashed ${color}55`, bgcolor: `${color}06` }}>
                            <TextField fullWidth size="small" label="Topic title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} sx={{ mb: 1.5 }} inputProps={{ maxLength: 150 }} />
                            <TextField fullWidth size="small" multiline minRows={3} label="Details" value={newContent} onChange={(e) => setNewContent(e.target.value)} sx={{ mb: 1.5 }} inputProps={{ maxLength: 4000 }} />
                            <Box sx={{ display: 'flex', gap: 1 }}>
                                <Button
                                    variant="contained" disabled={posting || !newTitle.trim() || !newContent.trim()} onClick={createThread}
                                    sx={{ textTransform: 'none', bgcolor: color, '&:hover': { bgcolor: color } }}
                                >
                                    {posting ? 'Posting…' : 'Post'}
                                </Button>
                                <Button onClick={() => setShowNew(false)} sx={{ textTransform: 'none' }}>Cancel</Button>
                            </Box>
                        </Box>
                    )}

                    {loading ? (
                        <PageLoader inline minHeight={160} />
                    ) : threads.length === 0 ? (
                        <Typography sx={{ color: 'var(--text-muted)', textAlign: 'center', py: 4 }}>
                            No topics yet.{canPost ? ' Start the first one!' : ''}
                        </Typography>
                    ) : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.2 }}>
                            {threads.map((t) => (
                                <Box
                                    key={t.threadId}
                                    onClick={() => open(t)}
                                    sx={{
                                        p: 1.8, borderRadius: '12px', border: '1px solid var(--border-light)', cursor: 'pointer',
                                        display: 'flex', alignItems: 'center', gap: 1.5, '&:hover': { borderColor: color },
                                    }}
                                >
                                    {t.isPinned && <PushPin sx={{ color, fontSize: '1.1rem' }} />}
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Typography sx={{ fontWeight: 700, fontSize: '0.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</Typography>
                                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                            {nameOf(t.authorId)} · active {timeAgo(t.lastActivityAt)}
                                        </Typography>
                                    </Box>
                                    <Chip size="small" label={`${(t.replyIds || []).length} replies`} />
                                    {canModerate && (
                                        <Tooltip title={t.isPinned ? 'Unpin' : 'Pin'}>
                                            <IconButton size="small" onClick={(e) => { e.stopPropagation(); togglePin(t); }}>
                                                <PushPin fontSize="small" sx={{ opacity: t.isPinned ? 1 : 0.4 }} />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                </Box>
                            ))}
                        </Box>
                    )}
                </>
            )}
        </GlassCard>
    );
};
