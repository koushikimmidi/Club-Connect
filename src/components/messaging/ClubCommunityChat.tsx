import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Avatar, Box, Button, CircularProgress, Dialog, DialogContent, DialogTitle, IconButton, InputBase, ListItemIcon,
    Menu, MenuItem, Popover, Tab, Tabs, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import {
    ArrowBack, AttachFile, Campaign, Close, ContentCopy, DeleteOutline, Description, Groups, Image as ImageIcon,
    MoreVert, PermMedia, PushPin, Reply, Send, AddReactionOutlined, OpenInNew,
} from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { Club, User, UserRole } from '../../types';
import {
    ChatAttachment, ClubChatMessage, deleteClubChatMessage, pinClubChatMessage, previewOf, reactToClubChatMessage,
    sendClubChatMessage, subscribeClubChat,
} from '../../services/clubChatService';
import { fileClick, fileKind, maxBytesFor, uploadMedia } from '../../services/uploadService';
import { auth } from '../../services/firebase';
import { EmojiPicker, QUICK_REACTIONS } from './EmojiPicker';

const toDate = (t: any): Date | null => (t?.toDate ? t.toDate() : null);
const timeLabel = (d: Date | null) => (d ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'sending…');
const dayLabel = (d: Date) => {
    const today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};
const fmtSize = (b: number) => (!b ? '' : b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const PALETTE = ['#A3133F', '#E891A8', '#2F7A52', '#B07A12', '#B42318', '#BC2A52'];
const colorFor = (id: string) => PALETTE[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

/** Renders a photo / video / document attached to a message. */
const AttachmentView: React.FC<{ a: ChatAttachment; mine: boolean; onOpenImage: (url: string) => void }> = ({ a, mine, onOpenImage }) => {
    if (a.type === 'image') {
        return (
            <Box component="img" src={a.url} alt={a.name || 'Photo'} onClick={() => onOpenImage(a.url)}
                sx={{ display: 'block', width: '100%', maxWidth: 320, maxHeight: 320, objectFit: 'cover', borderRadius: '10px', cursor: 'zoom-in', mb: 0.5 }} />
        );
    }
    if (a.type === 'video') {
        return <Box component="video" src={a.url} controls preload="metadata" sx={{ display: 'block', width: '100%', maxWidth: 340, borderRadius: '10px', mb: 0.5, background: '#000' }} />;
    }
    return (
        <Box component="a" href={a.url} target="_blank" rel="noopener noreferrer" onClick={fileClick(a.url)}
            sx={{ display: 'flex', alignItems: 'center', gap: 1.2, p: 1, mb: 0.5, borderRadius: '10px', textDecoration: 'none', color: 'inherit', width: 240, maxWidth: '100%', boxSizing: 'border-box',
                background: mine ? 'rgba(255,255,255,0.15)' : 'var(--paper)', border: mine ? '1px solid rgba(255,255,255,0.3)' : '1px solid var(--border-light)' }}>
            <Description sx={{ fontSize: 32, color: mine ? '#fff' : 'var(--indigo)' }} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.85rem' }}>{a.name || 'Document'}</Typography>
                <Typography sx={{ fontSize: '0.7rem', opacity: 0.75 }}>{fmtSize(a.size)} · Tap to open</Typography>
            </Box>
            <OpenInNew sx={{ fontSize: 16, opacity: 0.7 }} />
        </Box>
    );
};

/**
 * One group chat per club, WhatsApp-style: replies, emoji reactions, emoji picker, pinned messages,
 * and photo/video/document sharing (sharing and pinning are for the club's officers).
 * Only members of that club can read or post (Firestore rules).
 */
export const ClubCommunityChat: React.FC<{ user: User; clubs: Club[] }> = ({ user, clubs }) => {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));
    const navigate = useNavigate();
    const [activeId, setActiveId] = useState<string | null>(null);
    const [messages, setMessages] = useState<ClubChatMessage[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [text, setText] = useState('');
    const [sending, setSending] = useState(false);
    const [replyTo, setReplyTo] = useState<ClubChatMessage | null>(null);
    const [file, setFile] = useState<File | null>(null);
    const [attachMenu, setAttachMenu] = useState<HTMLElement | null>(null);
    const [msgMenu, setMsgMenu] = useState<{ el: HTMLElement; m: ClubChatMessage } | null>(null);
    const [reactFor, setReactFor] = useState<{ el: HTMLElement; m: ClubChatMessage } | null>(null);
    const [pinIdx, setPinIdx] = useState(0);
    const [viewer, setViewer] = useState<string | null>(null);
    const [mediaOpen, setMediaOpen] = useState(false);
    const [mediaTab, setMediaTab] = useState(0);
    const [flashId, setFlashId] = useState<string | null>(null);
    const endRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const mediaInput = useRef<HTMLInputElement>(null);
    const docInput = useRef<HTMLInputElement>(null);

    // Always act as the signed-in account (Firestore rules check this ID).
    const uid = auth.currentUser?.uid || user.userId;
    const active = clubs.find((c) => c.clubId === activeId) || null;
    const isOfficerHere = !!active && (user.role === UserRole.ADMINISTRATOR || (active.officerIds || []).includes(uid) || active.managerId === uid);
    const myName = `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || user.email;

    useEffect(() => {
        if (!isMobile && !activeId && clubs.length) setActiveId(clubs[0].clubId);
    }, [clubs, isMobile, activeId]);

    useEffect(() => {
        setReplyTo(null); setFile(null); setPinIdx(0);
        if (!activeId) { setMessages([]); return; }
        setLoading(true);
        setError('');
        const unsub = subscribeClubChat(
            activeId,
            (list) => { setMessages(list); setLoading(false); },
            (e) => { console.error('Club chat error:', e); setError('Could not load this chat. You may no longer be a member of this club.'); setLoading(false); },
        );
        return unsub;
    }, [activeId]);

    useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length, activeId]);

    const filePreview = useMemo(() => (file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null), [file]);
    useEffect(() => () => { if (filePreview) URL.revokeObjectURL(filePreview); }, [filePreview]);
    const pinned = useMemo(() => messages.filter((m) => m.pinned).sort((a, b) => (toDate(b.pinnedAt)?.getTime() || 0) - (toDate(a.pinnedAt)?.getTime() || 0)), [messages]);
    const currentPin = pinned.length ? pinned[pinIdx % pinned.length] : null;
    const media = useMemo(() => messages.filter((m) => m.attachment && m.attachment.type !== 'file').reverse(), [messages]);
    const docs = useMemo(() => messages.filter((m) => m.attachment?.type === 'file').reverse(), [messages]);

    const jumpTo = (id: string) => {
        const el = document.getElementById(`ccm-${id}`);
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setFlashId(id);
        setTimeout(() => setFlashId(null), 1400);
    };

    const pickFile = (f: File | undefined) => {
        if (!f) return;
        const limit = maxBytesFor(fileKind(f));
        if (f.size > limit) { setError(`That file is too big (max ${fmtSize(limit)}).`); return; }
        setError('');
        setFile(f);
        inputRef.current?.focus();
    };

    const send = async () => {
        if (!active || sending || (!text.trim() && !file)) return;
        setSending(true);
        const t = text;
        const reply = replyTo;
        setText('');
        try {
            let attachment: ChatAttachment | undefined;
            if (file) {
                const up = await uploadMedia(file, `clubs/${active.clubId}/chat`);
                attachment = { url: up.url, name: file.name, type: up.kind, size: file.size };
            }
            await sendClubChatMessage(active.clubId, { userId: uid, name: myName, role: user.role }, t, 'message', { attachment, replyTo: reply });
            setFile(null);
            setReplyTo(null);
        } catch (e: any) {
            console.error('Send failed:', e);
            setText(t);
            setError(file ? (e?.message || 'Upload failed.') : e?.code === 'permission-denied' ? `Message not sent: the server refused it (${e?.message || 'permission denied'}). Refresh the page and try again.` : `Message not sent${e?.code ? ` (${e.code})` : ''}. Check your connection and try again.`);
        } finally {
            setSending(false);
        }
    };

    const remove = async (m: ClubChatMessage) => {
        if (!active || !window.confirm('Delete this message for everyone?')) return;
        try { await deleteClubChatMessage(active.clubId, m.id); } catch (e) { console.error(e); }
    };
    const react = async (m: ClubChatMessage, emoji: string) => {
        if (!active) return;
        const mineNow = m.reactions?.[uid];
        try { await reactToClubChatMessage(active.clubId, m.id, uid, mineNow === emoji ? null : emoji); }
        catch (e: any) { console.error('Reaction failed:', e); setError(e?.code === 'permission-denied' ? 'You can only react in clubs you are a member of.' : `Could not add the reaction${e?.code ? ` (${e.code})` : ''}. Please try again.`); }
    };
    const togglePin = async (m: ClubChatMessage) => {
        if (!active) return;
        try { await pinClubChatMessage(active.clubId, m.id, uid, !m.pinned); setPinIdx(0); }
        catch (e) { console.error(e); setError('Only club officers can pin messages.'); }
    };

    // Insert day separators
    const rows = useMemo(() => {
        const out: Array<{ type: 'day'; label: string } | { type: 'msg'; m: ClubChatMessage; grouped: boolean }> = [];
        let lastDay = '';
        let lastSender = '';
        let lastAt = 0;
        for (const m of messages) {
            const d = toDate(m.createdAt) || new Date();
            const dk = d.toDateString();
            if (dk !== lastDay) { out.push({ type: 'day', label: dayLabel(d) }); lastDay = dk; lastSender = ''; }
            const grouped = m.kind !== 'announcement' && !m.replyTo && m.senderId === lastSender && d.getTime() - lastAt < 5 * 60_000;
            out.push({ type: 'msg', m, grouped });
            lastSender = m.kind === 'announcement' ? '' : m.senderId;
            lastAt = d.getTime();
        }
        return out;
    }, [messages]);

    if (clubs.length === 0) {
        return (
            <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', boxShadow: 'var(--pop-shadow)', p: 4, textAlign: 'center' }}>
                <Box>
                    <Groups sx={{ fontSize: 48, color: 'var(--text-dim)' }} />
                    <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.3rem', mt: 1 }}>Join a club to start chatting</Typography>
                    <Typography sx={{ color: 'var(--text-muted)', mb: 2 }}>Each club has its own community chat for its members.</Typography>
                    <Button variant="contained" onClick={() => navigate('/clubs')}>Find clubs</Button>
                </Box>
            </Box>
        );
    }

    const showList = !isMobile || !activeId;
    const showChat = !isMobile || !!activeId;

    const reactionChips = (m: ClubChatMessage, mine: boolean) => {
        const entries = Object.entries(m.reactions || {});
        if (!entries.length) return null;
        const counts = new Map<string, number>();
        entries.forEach(([, e]) => counts.set(e, (counts.get(e) || 0) + 1));
        return (
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', justifyContent: mine ? 'flex-end' : 'flex-start', mt: -0.6, px: 1, position: 'relative', zIndex: 1 }}>
                {Array.from(counts.entries()).map(([e, n]) => {
                    const meToo = m.reactions?.[uid] === e;
                    return (
                        <Box key={e} component="button" type="button" onClick={() => react(m, e)} aria-label={`${e} ${n}${meToo ? ', you reacted' : ''}`}
                            sx={{ border: '1px solid var(--line-strong)', background: meToo ? 'var(--indigo-soft)' : 'var(--bg-card)', color: 'var(--ink)', borderRadius: '999px', px: 0.8, py: 0, fontSize: '0.78rem', cursor: 'pointer', lineHeight: 1.6 }}>
                            {e}{n > 1 ? ` ${n}` : ''}
                        </Box>
                    );
                })}
            </Box>
        );
    };

    const actions = (m: ClubChatMessage, mine: boolean) => (
        <Box className="msg-actions" sx={{ display: 'flex', flexDirection: mine ? 'row-reverse' : 'row', opacity: { xs: 1, md: 0 }, transition: 'opacity 0.15s' }}>
            <Tooltip title="React"><IconButton aria-label="React to message" size="small" onClick={(e) => setReactFor({ el: e.currentTarget, m })}><AddReactionOutlined sx={{ fontSize: 18 }} /></IconButton></Tooltip>
            <Tooltip title="Reply"><IconButton aria-label="Reply to message" size="small" onClick={() => { setReplyTo(m); inputRef.current?.focus(); }}><Reply sx={{ fontSize: 18 }} /></IconButton></Tooltip>
            <Tooltip title="More"><IconButton aria-label="More message options" size="small" onClick={(e) => setMsgMenu({ el: e.currentTarget, m })}><MoreVert sx={{ fontSize: 18 }} /></IconButton></Tooltip>
        </Box>
    );

    const replyQuote = (m: ClubChatMessage, mine: boolean) => m.replyTo && (
        <Box onClick={() => jumpTo(m.replyTo!.id)} role="button" tabIndex={0}
            sx={{ cursor: 'pointer', mb: 0.6, px: 1, py: 0.5, borderRadius: '8px', borderLeft: `4px solid ${mine ? '#fff' : 'var(--indigo)'}`, background: mine ? 'rgba(255,255,255,0.15)' : 'var(--paper)' }}>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 600 }}>{m.replyTo.senderName}</Typography>
            <Typography noWrap sx={{ fontSize: '0.78rem', opacity: 0.85 }}>{m.replyTo.text}</Typography>
        </Box>
    );

    return (
        <Box sx={{ flex: 1, minHeight: 0, display: 'flex', background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', boxShadow: 'var(--pop-shadow)', overflow: 'hidden' }}>
            {showList && (
                <Box sx={{ width: { xs: '100%', md: 280 }, flexShrink: 0, borderRight: { md: '1px solid var(--line-strong)' }, display: 'flex', flexDirection: 'column', background: 'var(--paper)' }}>
                    <Typography sx={{ px: 2, pt: 2, pb: 1, fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                        Your clubs
                    </Typography>
                    <Box sx={{ overflowY: 'auto', flex: 1, px: 1, pb: 1 }}>
                        {clubs.map((c) => {
                            const sel = c.clubId === activeId;
                            return (
                                <Box key={c.clubId} role="button" tabIndex={0} onClick={() => setActiveId(c.clubId)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') setActiveId(c.clubId); }}
                                    sx={{
                                        display: 'flex', alignItems: 'center', gap: 1.2, p: 1.2, mb: 0.6, borderRadius: '12px', cursor: 'pointer',
                                        border: sel ? '1px solid var(--line-strong)' : '2px solid transparent',
                                        background: sel ? 'var(--sun)' : 'transparent',
                                        '&:hover': { background: sel ? 'var(--sun)' : 'var(--sun-soft)' },
                                    }}>
                                    <Avatar sx={{ width: 36, height: 36, bgcolor: colorFor(c.clubId), color: '#fff', fontWeight: 600, border: '1px solid var(--line-strong)', fontSize: '0.9rem' }}>
                                        {c.name?.[0] || '?'}
                                    </Avatar>
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.9rem' }}>{c.name}</Typography>
                                        <Typography noWrap sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{(c.memberIds || []).length} members · {c.category}</Typography>
                                    </Box>
                                </Box>
                            );
                        })}
                    </Box>
                </Box>
            )}

            {showChat && (
                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                    {active ? (
                        <>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, px: 2, py: 1.4, borderBottom: '1px solid var(--line-strong)' }}>
                                {isMobile && <IconButton aria-label="Back to clubs" onClick={() => setActiveId(null)} size="small"><ArrowBack /></IconButton>}
                                <Avatar sx={{ width: 36, height: 36, bgcolor: colorFor(active.clubId), color: '#fff', fontWeight: 600, border: '1px solid var(--line-strong)' }}>{active.name?.[0]}</Avatar>
                                <Box sx={{ minWidth: 0, flex: 1 }}>
                                    <Typography noWrap sx={{ fontWeight: 600 }}>{active.name}</Typography>
                                    <Typography noWrap sx={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Community chat · {(active.memberIds || []).length} members</Typography>
                                </Box>
                                <Tooltip title="Media, links and docs">
                                    <Button size="small" variant="outlined" startIcon={<PermMedia />} onClick={() => setMediaOpen(true)} sx={{ flexShrink: 0 }}>
                                        {isMobile ? `${media.length + docs.length}` : `Media & docs (${media.length + docs.length})`}
                                    </Button>
                                </Tooltip>
                            </Box>

                            {currentPin && (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 0.8, borderBottom: '1px solid var(--line-strong)', background: 'var(--sun-soft)' }}>
                                    <PushPin sx={{ fontSize: 18, transform: 'rotate(30deg)' }} />
                                    <Box role="button" tabIndex={0} sx={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                                        onClick={() => { jumpTo(currentPin.id); if (pinned.length > 1) setPinIdx((i) => i + 1); }}>
                                        <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                            Pinned{pinned.length > 1 ? ` · ${(pinIdx % pinned.length) + 1} of ${pinned.length} (tap for next)` : ''}
                                        </Typography>
                                        <Typography noWrap sx={{ fontSize: '0.84rem' }}><b>{currentPin.senderName}:</b> {previewOf(currentPin)}</Typography>
                                    </Box>
                                    {isOfficerHere && (
                                        <Tooltip title="Unpin"><IconButton aria-label="Unpin message" size="small" onClick={() => togglePin(currentPin)}><Close fontSize="small" /></IconButton></Tooltip>
                                    )}
                                </Box>
                            )}

                            <Box sx={{ flex: 1, overflowY: 'auto', px: { xs: 1.5, sm: 2.5 }, py: 2, background: 'var(--paper)', backgroundImage: 'radial-gradient(rgba(127,127,127,0.12) 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
                                {loading && <Typography sx={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>Loading messages…</Typography>}
                                {!loading && !error && messages.length === 0 && (
                                    <Typography sx={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.88rem', mt: 4 }}>
                                        No messages yet. Say hello to {active.name}!
                                    </Typography>
                                )}
                                {rows.map((r, i) => {
                                    if (r.type === 'day') {
                                        return (
                                            <Box key={`d${i}`} sx={{ textAlign: 'center', my: 1.5 }}>
                                                <Typography component="span" sx={{ fontSize: '0.7rem', fontWeight: 600, background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '999px', px: 1.2, py: 0.3 }}>{r.label}</Typography>
                                            </Box>
                                        );
                                    }
                                    const m = r.m;
                                    const mine = m.senderId === uid;
                                    const flash = flashId === m.id;
                                    if (m.kind === 'announcement') {
                                        return (
                                            <Box key={m.id} id={`ccm-${m.id}`} sx={{ my: 1.5, mx: 'auto', maxWidth: 560, '&:hover .msg-actions': { opacity: 1 } }}>
                                                <Box sx={{ background: 'var(--sun-soft)', border: '1px solid var(--line-strong)', borderRadius: '14px', p: 1.5, boxShadow: flash ? '0 0 0 4px var(--indigo)' : 'var(--pop-shadow-sm)', transition: 'box-shadow 0.3s' }}>
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8, mb: 0.5 }}>
                                                        <Campaign sx={{ fontSize: 18 }} />
                                                        <Typography sx={{ fontSize: '0.75rem', fontWeight: 600 }}>Announcement · {m.senderName}</Typography>
                                                        {m.pinned && <PushPin sx={{ fontSize: 14 }} />}
                                                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)', ml: 'auto' }}>{timeLabel(toDate(m.createdAt))}</Typography>
                                                        {actions(m, false)}
                                                    </Box>
                                                    {m.attachment && <AttachmentView a={m.attachment} mine={false} onOpenImage={setViewer} />}
                                                    <Typography sx={{ fontSize: '0.92rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text}</Typography>
                                                </Box>
                                                {reactionChips(m, false)}
                                            </Box>
                                        );
                                    }
                                    return (
                                        <Box key={m.id} id={`ccm-${m.id}`} sx={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start', mt: r.grouped ? 0.4 : 1.2, '&:hover .msg-actions': { opacity: 1 } }}>
                                            <Box sx={{ maxWidth: { xs: '88%', sm: '70%' } }}>
                                                {!mine && !r.grouped && (
                                                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: colorFor(m.senderId), ml: 1, mb: 0.2 }}>
                                                        {m.senderName}{m.senderRole !== UserRole.STUDENT ? ' · officer' : ''}
                                                    </Typography>
                                                )}
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.3, flexDirection: mine ? 'row-reverse' : 'row' }}>
                                                    <Box onDoubleClick={() => react(m, '👍')} sx={{
                                                        px: m.attachment && !m.text ? 0.6 : 1.5, py: m.attachment && !m.text ? 0.6 : 0.9,
                                                        borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                                                        background: mine ? 'var(--indigo)' : 'var(--bg-card)', color: mine ? '#fff' : 'var(--ink)',
                                                        border: '1px solid var(--line-strong)', fontSize: '0.9rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', minWidth: 0,
                                                        width: m.attachment?.type === 'file' ? 270 : 'auto', maxWidth: '100%', boxSizing: 'border-box',
                                                        boxShadow: flash ? '0 0 0 4px var(--sun)' : 'none', transition: 'box-shadow 0.3s',
                                                    }}>
                                                        {replyQuote(m, mine)}
                                                        {m.attachment && <AttachmentView a={m.attachment} mine={mine} onOpenImage={setViewer} />}
                                                        {m.text}
                                                        <Typography component="span" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.3, fontSize: '0.62rem', opacity: 0.75, mt: 0.3, px: m.attachment && !m.text ? 0.6 : 0 }}>
                                                            {m.pinned && <PushPin sx={{ fontSize: 11 }} />}{timeLabel(toDate(m.createdAt))}
                                                        </Typography>
                                                    </Box>
                                                    {actions(m, mine)}
                                                </Box>
                                                {reactionChips(m, mine)}
                                            </Box>
                                        </Box>
                                    );
                                })}
                                <div ref={endRef} />
                            </Box>

                            {error && (
                                <Box sx={{ px: 2, py: 0.6, background: 'var(--coral-soft)', borderTop: '1px solid var(--line-strong)', display: 'flex', alignItems: 'center' }}>
                                    <Typography sx={{ flex: 1, fontSize: '0.82rem', fontWeight: 600 }}>{error}</Typography>
                                    <IconButton aria-label="Dismiss" size="small" onClick={() => setError('')}><Close fontSize="small" /></IconButton>
                                </Box>
                            )}

                            {(replyTo || file) && (
                                <Box sx={{ px: 1.5, pt: 1, background: 'var(--bg-card)', borderTop: '1px solid var(--line-strong)', display: 'flex', flexDirection: 'column', gap: 0.8 }}>
                                    {replyTo && (
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.6, borderRadius: '10px', borderLeft: '4px solid var(--indigo)', background: 'var(--paper)' }}>
                                            <Reply sx={{ fontSize: 18, color: 'var(--accent-text)' }} />
                                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                                <Typography sx={{ fontSize: '0.72rem', fontWeight: 600 }}>Replying to {replyTo.senderId === uid ? 'yourself' : replyTo.senderName}</Typography>
                                                <Typography noWrap sx={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{previewOf(replyTo)}</Typography>
                                            </Box>
                                            <IconButton aria-label="Cancel reply" size="small" onClick={() => setReplyTo(null)}><Close fontSize="small" /></IconButton>
                                        </Box>
                                    )}
                                    {file && (
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.6, borderRadius: '10px', background: 'var(--paper)', border: '1.5px dashed var(--border-strong)' }}>
                                            {filePreview
                                                ? <Box component="img" src={filePreview} alt="" sx={{ width: 44, height: 44, objectFit: 'cover', borderRadius: '6px' }} />
                                                : file.type.startsWith('video/') ? <PermMedia sx={{ color: 'var(--accent-text)' }} /> : <Description sx={{ color: 'var(--accent-text)' }} />}
                                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                                <Typography noWrap sx={{ fontSize: '0.82rem', fontWeight: 600 }}>{file.name}</Typography>
                                                <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{fmtSize(file.size)} · add a caption below (optional)</Typography>
                                            </Box>
                                            <IconButton aria-label="Remove attachment" size="small" onClick={() => setFile(null)} disabled={sending}><Close fontSize="small" /></IconButton>
                                        </Box>
                                    )}
                                </Box>
                            )}

                            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'flex-end', p: 1.2, borderTop: replyTo || file ? 'none' : '1px solid var(--line-strong)', background: 'var(--bg-card)' }}>
                                <EmojiPicker onPick={(em) => { setText((t) => t + em); inputRef.current?.focus(); }} />
                                {isOfficerHere && (
                                    <>
                                        <Tooltip title="Share a photo, video or document">
                                            <IconButton aria-label="Attach a file" onClick={(e) => setAttachMenu(e.currentTarget)} disabled={sending}><AttachFile /></IconButton>
                                        </Tooltip>
                                        <input ref={mediaInput} hidden type="file" accept="image/*,video/*" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
                                        <input ref={docInput} hidden type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
                                        <Menu anchorEl={attachMenu} open={!!attachMenu} onClose={() => setAttachMenu(null)} anchorOrigin={{ vertical: 'top', horizontal: 'left' }} transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
                                            <MenuItem onClick={() => { setAttachMenu(null); mediaInput.current?.click(); }}><ListItemIcon><ImageIcon fontSize="small" /></ListItemIcon>Photo or video</MenuItem>
                                            <MenuItem onClick={() => { setAttachMenu(null); docInput.current?.click(); }}><ListItemIcon><Description fontSize="small" /></ListItemIcon>Document</MenuItem>
                                        </Menu>
                                    </>
                                )}
                                <InputBase
                                    inputRef={inputRef}
                                    value={text}
                                    onChange={(e) => setText(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } if (e.key === 'Escape') { setReplyTo(null); } }}
                                    placeholder={file ? 'Add a caption…' : `Message ${active.name}…`}
                                    multiline
                                    maxRows={4}
                                    inputProps={{ maxLength: 2000, 'aria-label': `Message ${active.name}` }}
                                    sx={{ flex: 1, border: '1px solid var(--line-strong)', borderRadius: '14px', px: 1.5, py: 0.9, fontSize: '0.92rem', mx: 0.5 }}
                                />
                                <IconButton
                                    aria-label="Send message"
                                    onClick={send}
                                    disabled={(!text.trim() && !file) || sending}
                                    sx={{ width: 44, height: 44, background: 'var(--indigo)', color: '#fff', border: '1px solid var(--line-strong)', '&:hover': { background: 'var(--indigo-light)' }, '&.Mui-disabled': { background: 'var(--paper-deep)', color: 'var(--text-dim)' } }}
                                >
                                    {sending ? <CircularProgress size={18} color="inherit" /> : <Send fontSize="small" />}
                                </IconButton>
                            </Box>
                        </>
                    ) : (
                        <Box sx={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>Choose a club to open its chat.</Box>
                    )}
                </Box>
            )}

            {/* Quick reactions */}
            <Popover open={!!reactFor} anchorEl={reactFor?.el} onClose={() => setReactFor(null)}
                anchorOrigin={{ vertical: 'top', horizontal: 'center' }} transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                slotProps={{ paper: { sx: { borderRadius: '999px', border: '1px solid var(--line-strong)', background: 'var(--bg-card)', px: 0.5 } } }}>
                <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    {QUICK_REACTIONS.map((e) => (
                        <Box key={e} component="button" type="button" aria-label={`React ${e}`}
                            onClick={() => { if (reactFor) react(reactFor.m, e); setReactFor(null); }}
                            sx={{ border: 'none', background: reactFor?.m.reactions?.[uid] === e ? 'var(--indigo-soft)' : 'transparent', borderRadius: '50%', fontSize: '1.4rem', width: 40, height: 40, cursor: 'pointer', transition: 'transform 0.1s', '&:hover': { transform: 'scale(1.25)' } }}>
                            {e}
                        </Box>
                    ))}
                    <EmojiPicker size="small" onPick={(e) => { if (reactFor) react(reactFor.m, e); setReactFor(null); }} />
                </Box>
            </Popover>

            {/* Message menu */}
            <Menu anchorEl={msgMenu?.el} open={!!msgMenu} onClose={() => setMsgMenu(null)}>
                {msgMenu && [
                    <MenuItem key="reply" onClick={() => { setReplyTo(msgMenu.m); setMsgMenu(null); inputRef.current?.focus(); }}><ListItemIcon><Reply fontSize="small" /></ListItemIcon>Reply</MenuItem>,
                    msgMenu.m.text && <MenuItem key="copy" onClick={() => { navigator.clipboard?.writeText(msgMenu.m.text).catch(() => undefined); setMsgMenu(null); }}><ListItemIcon><ContentCopy fontSize="small" /></ListItemIcon>Copy text</MenuItem>,
                    msgMenu.m.attachment && <MenuItem key="open" component="a" href={msgMenu.m.attachment.url} target="_blank" rel="noopener noreferrer" onClick={(e: React.MouseEvent) => { const u = msgMenu.m.attachment!.url; setMsgMenu(null); fileClick(u, setError)(e); }}><ListItemIcon><OpenInNew fontSize="small" /></ListItemIcon>Open / download</MenuItem>,
                    isOfficerHere && <MenuItem key="pin" onClick={() => { togglePin(msgMenu.m); setMsgMenu(null); }}><ListItemIcon><PushPin fontSize="small" /></ListItemIcon>{msgMenu.m.pinned ? 'Unpin' : 'Pin for everyone'}</MenuItem>,
                    (msgMenu.m.senderId === uid || isOfficerHere) && <MenuItem key="del" onClick={() => { const m = msgMenu.m; setMsgMenu(null); remove(m); }} sx={{ color: 'var(--coral-ink)' }}><ListItemIcon><DeleteOutline fontSize="small" /></ListItemIcon>Delete for everyone</MenuItem>,
                ].filter(Boolean)}
            </Menu>

            {/* Photo viewer */}
            <Dialog open={!!viewer} onClose={() => setViewer(null)} maxWidth="lg" PaperProps={{ sx: { background: '#000', border: 'none', position: 'relative' } }}>
                <IconButton aria-label="Close photo" onClick={() => setViewer(null)} sx={{ position: 'absolute', top: 8, right: 8, color: '#fff', bgcolor: 'rgba(0,0,0,0.5)' }}><Close /></IconButton>
                {viewer && <Box component="img" src={viewer} alt="Shared photo" sx={{ maxWidth: '90vw', maxHeight: '85vh', display: 'block' }} />}
            </Dialog>

            {/* Media & docs */}
            <Dialog open={mediaOpen} onClose={() => setMediaOpen(false)} fullWidth maxWidth="sm">
                <DialogTitle sx={{ display: 'flex', alignItems: 'center', fontWeight: 600 }}>
                    <Box sx={{ flex: 1 }}>{active?.name}: media & docs</Box>
                    <IconButton aria-label="Close" onClick={() => setMediaOpen(false)}><Close /></IconButton>
                </DialogTitle>
                <Tabs value={mediaTab} onChange={(_, v) => setMediaTab(v)} sx={{ px: 2 }}>
                    <Tab label={`Media (${media.length})`} />
                    <Tab label={`Docs (${docs.length})`} />
                    <Tab label={`Pinned (${pinned.length})`} />
                </Tabs>
                <DialogContent sx={{ minHeight: 260 }}>
                    {mediaTab === 0 && (media.length === 0 ? <Typography sx={{ color: 'var(--text-muted)' }}>No photos or videos shared yet.</Typography> : (
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 1 }}>
                            {media.map((m) => m.attachment!.type === 'image' ? (
                                <Box key={m.id} component="img" src={m.attachment!.url} alt={m.attachment!.name} onClick={() => setViewer(m.attachment!.url)}
                                    sx={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: '8px', cursor: 'zoom-in', border: '1.5px solid var(--border-light)' }} />
                            ) : (
                                <Box key={m.id} component="video" src={m.attachment!.url} controls preload="metadata" sx={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: '8px', background: '#000' }} />
                            ))}
                        </Box>
                    ))}
                    {mediaTab === 1 && (docs.length === 0 ? <Typography sx={{ color: 'var(--text-muted)' }}>No documents shared yet.</Typography> : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {docs.map((m) => (
                                <Box key={m.id}>
                                    <AttachmentView a={m.attachment!} mine={false} onOpenImage={setViewer} />
                                    <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)', ml: 0.5 }}>{m.senderName} · {toDate(m.createdAt)?.toLocaleDateString()}</Typography>
                                </Box>
                            ))}
                        </Box>
                    ))}
                    {mediaTab === 2 && (pinned.length === 0 ? <Typography sx={{ color: 'var(--text-muted)' }}>No pinned messages.</Typography> : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            {pinned.map((m) => (
                                <Box key={m.id} role="button" tabIndex={0} onClick={() => { setMediaOpen(false); setTimeout(() => jumpTo(m.id), 150); }}
                                    sx={{ p: 1.2, border: '1.5px solid var(--border-light)', borderRadius: '10px', cursor: 'pointer', '&:hover': { background: 'var(--sun-soft)' } }}>
                                    <Typography sx={{ fontSize: '0.75rem', fontWeight: 600 }}>{m.senderName}</Typography>
                                    <Typography sx={{ fontSize: '0.85rem' }}>{previewOf(m)}</Typography>
                                </Box>
                            ))}
                        </Box>
                    ))}
                </DialogContent>
            </Dialog>
        </Box>
    );
};
