import { AIWriteButton } from '../shared/AIWriteButton';
import { ReportDialog } from '../shared/ReportDialog';
import React, { useEffect, useState, useRef } from 'react';
import { useLocation } from 'react-router-dom';
const CommunicationPanel = React.lazy(() => import('../admin/CommunicationPanel').then((m) => ({ default: m.CommunicationPanel })));
import {
    Typography,
    Box,
    List,
    ListItem,
    ListItemText,
    ListItemAvatar,
    Avatar,
    TextField,
    IconButton,
    Paper,
    Stack,
    Tab,
    Tabs,
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    Divider,
    Tooltip,
    Menu,
    MenuItem,
    Chip,
    Alert,
    InputAdornment,
    useMediaQuery,
} from '@mui/material';
import {
    Send,
    Search,
    PushPin,
    AddCircle,
    Block,
    Campaign,
    DoneAll,
    CheckCircle,
    FormatQuote,
    Lock,
    MoreVert,
    Undo,
    DeleteOutline,
    ContentCopy,
} from '@mui/icons-material';
import { useAuth } from '../../context/AuthContext';
import { forumService } from '../../services/forumService';
import { directMessageService } from '../../services/directMessageService';
import { sendClubChatMessage } from '../../services/clubChatService';
import { notificationService } from '../../services/notificationService';
import { NotificationType } from '../../types';
import { ClubCommunityChat } from './ClubCommunityChat';
import { EmojiPicker, QUICK_REACTIONS } from './EmojiPicker';
import { collection, getDocs, query as fsQuery, where as fsWhere, limit as fsLimit } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { clubRepository } from '../../repositories/clubRepository';
import { userRepository } from '../../repositories/userRepository';
import { Club, ForumThread, ForumReply, DirectMessage, User, UserRole } from '../../types';

// Officer Quick Templates
const QUICK_TEMPLATES = [
    { title: '👋 Welcome to Club', text: "Welcome to our club! We are thrilled to have you as an active member. Let us know if you have any questions!" },
    { title: '📅 Meeting Reminder', text: "Hi! Just a friendly reminder about our upcoming club meeting. Hope to see you there!" },
    { title: '🏆 Participation Appreciation', text: "Thank you for your fantastic participation in our recent event! Keep up the great work." },
    { title: '❓ Attendance Check-in', text: "Hi! We missed you at our recent session. Is everything going well with your schedule?" }
];


export const MessagingCenter: React.FC = () => {
    const { user } = useAuth();
    const location = useLocation();
    const locationState = location.state as { recipientId?: string; clubId?: string } | null;

    // 0: Direct chat, 1: Club community (students start in their club community)
    const [tab, setTab] = useState(
        user?.role === UserRole.ADMINISTRATOR && new URLSearchParams(window.location.search).get('tab') === 'announcements' ? 2
            : user?.role === UserRole.STUDENT ? 1 : 0,
    );
    // Phones show one pane at a time: list → (threads) → conversation
    const isMobile = useMediaQuery('(max-width:899px)');
    const [mobilePane, setMobilePane] = useState<'list' | 'threads' | 'chat'>('list');
    const paneVisible = (pane: 'list' | 'threads' | 'chat') => !isMobile || mobilePane === pane;
    const [subFilter, setSubFilter] = useState<'joined' | 'all' | 'managers' | 'students'>(user?.role === UserRole.ADMINISTRATOR ? 'managers' : 'joined'); // DM filter for officers / admins
    const isAdminUser = user?.role === UserRole.ADMINISTRATOR;
    const inboxSenders = useRef(new Set<string>());
    
    // Club & Thread States
    const [clubs, setClubs] = useState<Club[]>([]);
    const [activeClub, setActiveClub] = useState<Club | null>(null);
    const [threads, setThreads] = useState<ForumThread[]>([]);
    const [activeThread, setActiveThread] = useState<ForumThread | null>(null);
    const [replies, setReplies] = useState<ForumReply[]>([]);
    
    // Message Input
    const [message, setMessage] = useState('');

    // User Identities
    const [usersMap, setUsersMap] = useState<Record<string, User>>({});

    // DM Specific States
    const [activeDMUser, setActiveDMUser] = useState<User | null>(null);
    const [dmMessages, setDmMessages] = useState<DirectMessage[]>([]);
    const [isBlockedByMe, setIsBlockedByMe] = useState(false);
    const [reportTarget, setReportTarget] = useState<{ type: 'MESSAGE'; id: string; userId: string; snippet?: string } | null>(null);
    const [isBlockedByThem, setIsBlockedByThem] = useState(false);

    // Search Query
    const [searchQuery, setSearchQuery] = useState('');

    // Action Menus
    const [templateAnchorEl, setTemplateAnchorEl] = useState<null | HTMLElement>(null);
    const [msgMenuAnchorEl, setMsgMenuAnchorEl] = useState<null | HTMLElement>(null);
    const [selectedMsg, setSelectedMsg] = useState<DirectMessage | null>(null);

    // Broadcast Modal
    const [isBroadcastOpen, setIsBroadcastOpen] = useState(false);
    const [broadcastClubId, setBroadcastClubId] = useState('');
    const [broadcastMessage, setBroadcastMessage] = useState('');
    const [broadcastSending, setBroadcastSending] = useState(false);
    const [broadcastSuccess, setBroadcastSuccess] = useState('');

    // Thread Creation Modal
    const [isCreateThreadOpen, setIsCreateThreadOpen] = useState(false);
    const [newThreadTitle, setNewThreadTitle] = useState('');
    const [newThreadContent, setNewThreadContent] = useState('');

    // Toast feedback
    const [toastText, setToastText] = useState<string | null>(null);

    // Auto Scroll Ref
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const isOfficerOrAdmin = user?.role === UserRole.CLUB_OFFICER || user?.role === UserRole.ADMINISTRATOR;

    const showToast = (txt: string) => {
        setToastText(txt);
        setTimeout(() => setToastText(null), 3000);
    };

    // Load only relevant profiles: people in the user's clubs + the requested recipient.
    // (Previously this read every user document — 5,000+ reads per visit.)
    const MAX_CONTACT_PRELOAD = 300;
    useEffect(() => {
        const fetchUsers = async () => {
            try {
                const ids = new Set<string>();
                clubs.forEach(club => {
                    (club.memberIds || []).forEach(id => ids.add(id));
                    (club.officerIds || []).forEach(id => ids.add(id));
                    if (club.managerId) ids.add(club.managerId);
                });
                if (locationState?.recipientId) ids.add(locationState.recipientId);
                // People who have messaged me (e.g. an officer writing to a student) always show up.
                if (user?.userId) {
                    try {
                        const inbox = await getDocs(fsQuery(collection(db, 'directMessages'), fsWhere('recipientId', '==', user.userId), fsLimit(100)));
                        inbox.docs.forEach(d => { const sid = (d.data() as any).senderId; if (sid) { ids.add(sid); inboxSenders.current.add(sid); } });
                    } catch (e) { console.warn('Could not load inbox senders:', e); }
                    ids.delete(user.userId);
                }

                const idList = Array.from(ids);
                if (locationState?.recipientId) {
                    // make sure the requested recipient is always loaded
                    idList.sort((a, b) => (a === locationState.recipientId ? -1 : b === locationState.recipientId ? 1 : 0));
                }
                const users = await userRepository.getUsersByIds(idList.slice(0, MAX_CONTACT_PRELOAD));
                // Admins can message any student, in a club or not: load the newest 200.
                if (user?.role === UserRole.ADMINISTRATOR) {
                    try {
                        const studentsSnap = await getDocs(fsQuery(collection(db, 'users'), fsWhere('role', '==', UserRole.STUDENT), fsLimit(200)));
                        studentsSnap.docs.forEach(d => { if (!users.some(u => u.userId === d.id)) users.push({ ...d.data(), userId: d.id } as User); });
                    } catch (e) { console.warn('Could not load students:', e); }
                }
                // Campus admins: club managers see them unless an admin turned that off; students see only
                // admins who chose "Students can message me directly" (Settings → Privacy).
                if (user) {
                    try {
                        const adminsSnap = await getDocs(fsQuery(collection(db, 'users'), fsWhere('role', '==', UserRole.ADMINISTRATOR), fsLimit(20)));
                        adminsSnap.docs.forEach(d => {
                            if (d.id === user.userId) return;
                            const p = (d.data() as any).privacySettings || {};
                            const visible = user.role === UserRole.ADMINISTRATOR
                                || (user.role === UserRole.CLUB_OFFICER ? p.allowManagerMessages !== false : p.allowStudentMessages === true);
                            if (visible || ids.has(d.id)) users.push({ ...d.data(), userId: d.id } as User);
                        });
                    } catch (e) { console.warn('Could not load admins:', e); }
                }
                setUsersMap(prev => {
                    const map: Record<string, User> = { ...prev };
                    users.forEach(u => { if (u?.userId) map[u.userId] = u; });
                    return map;
                });

                const recipient = users.find(u => u.userId === locationState?.recipientId);
                if (recipient) {
                    setActiveDMUser(recipient);
                    setTab(0);
                }
            } catch (error) {
                console.error('Error fetching users:', error);
            }
        };
        fetchUsers();
    }, [clubs, locationState?.recipientId, user?.userId]);

    // Fetch clubs for logged in user
    useEffect(() => {
        const fetchClubs = async () => {
            if (!user) return;
            try {
                let userClubs: Club[] = [];
                if (user.role === UserRole.CLUB_OFFICER) {
                    userClubs = await clubRepository.getClubsByOfficer(user.userId);
                } else if (user.role === UserRole.ADMINISTRATOR) {
                    userClubs = await clubRepository.getAllClubs();
                } else {
                    userClubs = await clubRepository.getClubsByMember(user.userId);
                }

                setClubs(userClubs);
                if (userClubs.length > 0) {
                    setActiveClub(userClubs[0]);
                    setBroadcastClubId(userClubs[0].clubId);
                }
            } catch (error) {
                console.error('Error fetching clubs:', error);
            }
        };
        fetchClubs();
    }, [user]);

    // Joined Members for Officer's Clubs
    const joinedStudents = React.useMemo(() => {
        if (!isOfficerOrAdmin) return [];
        const memberIdSet = new Set<string>();
        clubs.forEach(club => {
            (club.memberIds || []).forEach(id => {
                if (id !== user?.userId) {
                    memberIdSet.add(id);
                }
            });
        });

        return Array.from(memberIdSet)
            .map(id => usersMap[id])
            .filter((u): u is User => Boolean(u));
    }, [clubs, usersMap, user?.userId, isOfficerOrAdmin]);

    // Auto-select first DM user if none selected
    useEffect(() => {
        if (!activeDMUser && tab === 0) {
            if (isOfficerOrAdmin && joinedStudents.length > 0) {
                setActiveDMUser(joinedStudents[0]);
            } else {
                const otherUsers = Object.values(usersMap).filter(u => u.userId !== user?.userId && (isOfficerOrAdmin || u.role !== UserRole.STUDENT));
                if (otherUsers.length > 0) {
                    setActiveDMUser(otherUsers[0]);
                }
            }
        }
    }, [activeDMUser, tab, joinedStudents, usersMap, user?.userId, isOfficerOrAdmin]);

    // Real-time Firestore subscription for DMs
    useEffect(() => {
        if (!activeDMUser || !user) {
            setDmMessages([]);
            return;
        }

        const unsubscribe = directMessageService.subscribeToMessages(
            user.userId,
            activeDMUser.userId,
            (newMessages) => {
                setDmMessages(newMessages);
                newMessages.forEach(msg => {
                    if (msg.recipientId === user.userId && !msg.isRead) {
                        directMessageService.markAsRead(msg.messageId).catch(() => {});
                    }
                });
            }
        );

        return () => {
            if (typeof unsubscribe === 'function') unsubscribe();
        };
    }, [activeDMUser, user]);

    // Check block status
    useEffect(() => {
        const checkBlockStatus = async () => {
            if (!activeDMUser || !user) {
                setIsBlockedByMe(false);
                setIsBlockedByThem(false);
                return;
            }
            try {
                const blockedByMe = await directMessageService.isBlocked(user.userId, activeDMUser.userId);
                const blockedByThem = await directMessageService.isBlocked(activeDMUser.userId, user.userId);
                setIsBlockedByMe(blockedByMe);
                setIsBlockedByThem(blockedByThem);
            } catch (error) {
                console.error('Error checking block status:', error);
            }
        };
        checkBlockStatus();
    }, [activeDMUser, user]);

    // Forum Threads Fetching
    const fetchThreads = async () => {
        if (!activeClub) return;
        try {
            const clubThreads = await forumService.getClubThreads(activeClub.clubId);
            setThreads(clubThreads);
            if (clubThreads.length > 0) {
                if (!activeThread || activeThread.clubId !== activeClub.clubId) {
                    setActiveThread(clubThreads[0]);
                }
            } else {
                setActiveThread(null);
            }
        } catch (error) {
            console.error('Error fetching threads:', error);
        }
    };

    useEffect(() => {
        if (tab === 1) {
            fetchThreads();
        }
    }, [activeClub, tab]);

    // Forum Replies Fetching
    useEffect(() => {
        const fetchReplies = async () => {
            if (!activeThread || tab !== 1) {
                setReplies([]);
                return;
            }
            try {
                const threadReplies = await forumService.getThreadReplies(activeThread.threadId);
                setReplies(threadReplies);
            } catch (error) {
                console.error('Error fetching replies:', error);
            }
        };
        fetchReplies();
    }, [activeThread, tab]);

    // Scroll helper
    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [replies, dmMessages, activeThread, activeDMUser]);

    const handleSendMessage = async () => {
        if (!message.trim() || !user) return;
        const msgText = message.trim();
        setMessage('');

        try {
            if (tab === 1) {
                if (!activeThread) return;
                const newReply = await forumService.postReply(activeThread.threadId, user.userId, msgText);
                setReplies(prev => [...prev, newReply]);
            } else {
                if (!activeDMUser) return;
                const activeClubId = clubs.length > 0 ? clubs[0].clubId : undefined;
                
                // Optimistic Local Append
                const tempMsg: DirectMessage = {
                    messageId: 'temp_' + Date.now(),
                    senderId: user.userId,
                    recipientId: activeDMUser.userId,
                    content: msgText,
                    isRead: false,
                    isPinned: false,
                    isUnsent: false,
                    sentAt: { toMillis: () => Date.now() } as any,
                    clubId: activeClubId
                };

                setDmMessages(prev => [tempMsg, ...prev]);

                // Send to backend/Firestore
                const savedMsg = await directMessageService.sendMessage(
                    user.userId,
                    activeDMUser.userId,
                    msgText,
                    activeClubId
                );

                // Replace temp msg with saved msg
                setDmMessages(prev => prev.map(m => m.messageId === tempMsg.messageId ? savedMsg : m));
            }
        } catch (error) {
            console.error('Error sending message:', error);
        }
    };

    const handleUnsendMessage = async (msg: DirectMessage) => {
        setMsgMenuAnchorEl(null);
        try {
            await directMessageService.unsendMessage(msg.messageId);
            setDmMessages(prev => prev.map(m => m.messageId === msg.messageId ? { ...m, isUnsent: true, content: 'This message was unsent' } : m));
            showToast('Message unsent.');
        } catch (err) {
            console.error('Failed to unsend message:', err);
        }
    };

    const handleTogglePinMessage = async (msg: DirectMessage) => {
        setMsgMenuAnchorEl(null);
        try {
            const nextPinned = !msg.isPinned;
            await directMessageService.togglePinMessage(msg.messageId, nextPinned);
            setDmMessages(prev => prev.map(m => m.messageId === msg.messageId ? { ...m, isPinned: nextPinned } : m));
            showToast(nextPinned ? 'Message pinned to top.' : 'Message unpinned.');
        } catch (err) {
            console.error('Failed to toggle pin:', err);
        }
    };

    const handleDeleteMessage = async (msg: DirectMessage) => {
        setMsgMenuAnchorEl(null);
        if (!user) return;
        try {
            await directMessageService.deleteMessage(msg.messageId, user.userId);
            setDmMessages(prev => prev.filter(m => m.messageId !== msg.messageId));
            showToast('Message deleted.');
        } catch (err) {
            console.error('Failed to delete message:', err);
        }
    };

    const handleAddEmojiReaction = async (msg: DirectMessage, emoji: string) => {
        if (!user) return;
        try {
            await directMessageService.toggleReaction(msg.messageId, user.userId, emoji);
            // Optimistic update
            setDmMessages(prev => prev.map(m => {
                if (m.messageId !== msg.messageId) return m;
                const reactions = { ...(m.reactions || {}) };
                const users = reactions[emoji] || [];
                const newUsers = users.includes(user.userId)
                    ? users.filter(id => id !== user.userId)
                    : [...users, user.userId];
                if (newUsers.length > 0) reactions[emoji] = newUsers;
                else delete reactions[emoji];
                return { ...m, reactions };
            }));
        } catch (err) {
            console.error('Failed to add reaction:', err);
        }
    };

    const handleBroadcastSend = async () => {
        if (!broadcastMessage.trim() || !broadcastClubId || !user) return;
        const targetClub = clubs.find(c => c.clubId === broadcastClubId);
        if (!targetClub || !targetClub.memberIds) return;

        try {
            setBroadcastSending(true);
            const text = broadcastMessage.trim();
            const senderName = `${user.profile?.firstName || ''} ${user.profile?.lastName || ''}`.trim() || user.email;
            // One highlighted announcement in the club's community chat...
            await sendClubChatMessage(broadcastClubId, { userId: user.userId, name: senderName, role: user.role }, text, 'announcement');
            // ...and a notification for each member (push too, when they have enabled it).
            const recipients = targetClub.memberIds.filter(id => id !== user.userId);
            await Promise.all(recipients.map(id => notificationService.createNotification({
                userId: id,
                type: NotificationType.ANNOUNCEMENT,
                title: `${targetClub.name}: announcement`,
                message: text.slice(0, 200),
                data: { clubId: targetClub.clubId, link: '/messages' },
            }).catch(() => undefined)));
            const count = recipients.length;

            setBroadcastSending(false);
            setBroadcastSuccess(`Posted in the ${targetClub.name} chat and sent to ${count} members.`);
            setTimeout(() => {
                setIsBroadcastOpen(false);
                setBroadcastMessage('');
                setBroadcastSuccess('');
            }, 1800);
        } catch (error) {
            console.error('Failed to send broadcast:', error);
            setBroadcastSending(false);
        }
    };

    const handleCreateThread = async () => {
        if (!newThreadTitle.trim() || !newThreadContent.trim() || !activeClub || !user) return;
        try {
            const newThread = await forumService.createThread(
                activeClub.clubId,
                user.userId,
                newThreadTitle.trim(),
                newThreadContent.trim()
            );
            setIsCreateThreadOpen(false);
            setNewThreadTitle('');
            setNewThreadContent('');
            const clubThreads = await forumService.getClubThreads(activeClub.clubId);
            setThreads(clubThreads);
            setActiveThread(newThread);
        } catch (error) {
            console.error('Error creating thread:', error);
        }
    };

    const handlePinToggle = async (thread: ForumThread, e: React.MouseEvent) => {
        e.stopPropagation();
        try {
            await forumService.setThreadPinned(thread.threadId, !thread.isPinned);
            const clubThreads = await forumService.getClubThreads(thread.clubId);
            setThreads(clubThreads);
            if (activeThread && activeThread.threadId === thread.threadId) {
                setActiveThread(prev => prev ? { ...prev, isPinned: !prev.isPinned } : null);
            }
        } catch (error) {
            console.error('Error toggling pin:', error);
        }
    };

    const handleBlockToggle = async () => {
        if (!activeDMUser || !user) return;
        try {
            if (isBlockedByMe) {
                await directMessageService.unblockUser(user.userId, activeDMUser.userId);
                setIsBlockedByMe(false);
            } else {
                await directMessageService.blockUser(user.userId, activeDMUser.userId);
                setIsBlockedByMe(true);
            }
        } catch (error) {
            console.error('Error toggling block:', error);
        }
    };

    // Formatting helpers
    const getUserName = (id: string) => {
        if (id === user?.userId) return 'You';
        const u = usersMap[id];
        if (!u) return id === 'admin_id_001' ? 'System Admin' : 'Unknown User';
        const first = u.profile?.firstName || '';
        const last = u.profile?.lastName || '';
        return `${first} ${last}`.trim() || u.email || 'Unknown User';
    };

    const getUserInitials = (id: string) => {
        const u = usersMap[id];
        if (!u) return id === 'admin_id_001' ? 'SA' : '?';
        const first = u.profile?.firstName?.[0] || '';
        const last = u.profile?.lastName?.[0] || '';
        return `${first}${last}`.toUpperCase() || u.email?.[0]?.toUpperCase() || '?';
    };

    const formatTime = (timestamp: any) => {
        if (!timestamp) return '';
        try {
            const date = typeof timestamp.toDate === 'function' ? timestamp.toDate() : typeof timestamp.toMillis === 'function' ? new Date(timestamp.toMillis()) : new Date(timestamp);
            if (isNaN(date.getTime())) return '';
            return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch (e) {
            return '';
        }
    };

    // Server-side lookup for people outside the user's clubs (by email prefix)
    useEffect(() => {
        const q = searchQuery.trim().toLowerCase();
        if (q.length < 3) return;
        const handle = setTimeout(async () => {
            const found = await userRepository.searchUsersByEmailPrefix(q, 10);
            if (found.length > 0) {
                setUsersMap(prev => {
                    const map: Record<string, User> = { ...prev };
                    found.forEach(u => { if (u?.userId) map[u.userId] = u; });
                    return map;
                });
            }
        }, 400);
        return () => clearTimeout(handle);
    }, [searchQuery]);

    // Filtered users for DM sidebar
    // Admin: each club's manager (and its officers), labelled with the club names.
    const managerClubs = React.useMemo(() => {
        const m: Record<string, string[]> = {};
        if (!isAdminUser) return m;
        clubs.forEach(c => {
            const name = (c.name || '').trim();
            const people = new Set<string>([...(c.managerId ? [c.managerId] : []), ...(c.officerIds || [])]);
            people.forEach(id => { if (id && id !== user?.userId) (m[id] = m[id] || []).push(name); });
        });
        return m;
    }, [clubs, isAdminUser, user?.userId]);

    // Admin: typing an email finds students who aren't loaded yet.
    useEffect(() => {
        if (!isAdminUser || subFilter !== 'students') return;
        const q = searchQuery.trim().toLowerCase();
        if (q.length < 3 || !/^[a-z0-9._%+@-]+$/.test(q)) return;
        const t = setTimeout(async () => {
            const found = await userRepository.searchUsersByEmailPrefix(q, 15).catch(() => [] as User[]);
            if (found.length) setUsersMap(prev => { const map = { ...prev }; found.forEach(u => { map[u.userId] = u; }); return map; });
        }, 400);
        return () => clearTimeout(t);
    }, [isAdminUser, subFilter, searchQuery]);

    const filteredDMUsers = React.useMemo(() => {
        // Officers/admins can chat with their club's members (or anyone they look up).
        // Admins: club managers (by club) or any student. Students only chat with officers/admins.
        const others = Object.values(usersMap).filter(u => u && u.userId !== user?.userId);
        const byName = (a: User, b: User) => `${a.profile?.firstName || ''} ${a.profile?.lastName || ''}`.localeCompare(`${b.profile?.firstName || ''} ${b.profile?.lastName || ''}`);
        const baseList: User[] = isAdminUser
            ? (subFilter === 'students'
                ? others.filter(u => u.role === UserRole.STUDENT).sort(byName)
                : others.filter(u => managerClubs[u.userId]).sort(byName))
            : isOfficerOrAdmin
            ? (subFilter === 'joined' ? joinedStudents : others)
            : others.filter(u => u.role !== UserRole.STUDENT
                // Officers who turned off "Students can message me directly" stay visible only to people already talking to them.
                && (u.role !== UserRole.CLUB_OFFICER || (u.privacySettings as any)?.allowStudentMessages !== false || inboxSenders.current.has(u.userId)));

        const q = searchQuery.toLowerCase().trim();
        if (!q) return baseList;

        return baseList.filter(u => {
            const name = `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.toLowerCase();
            const email = (u.email || '').toLowerCase();
            const dept = (u.profile?.interests?.[0] || '').toLowerCase();
            return name.includes(q) || email.includes(q) || dept.includes(q);
        });
    }, [isOfficerOrAdmin, isAdminUser, managerClubs, subFilter, joinedStudents, usersMap, user?.userId, searchQuery]);

    const filteredClubs = clubs.filter(c =>
        c && c.name && c.name.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const sortedMessages = [...dmMessages].reverse();
    const pinnedMessages = sortedMessages.filter(m => m.isPinned && !m.isUnsent);

    const isOfficerOrAdminOfActiveClub = user && activeClub && (
        (activeClub.officerIds || []).includes(user.userId) || user.role === UserRole.ADMINISTRATOR
    );

    return (
        <Box sx={{ height: 'calc(100vh - 110px)', display: 'flex', flexDirection: 'column' }}>
            {/* Notification Toast */}
            {toastText && (
                <Alert severity="success" sx={{ position: 'fixed', top: 20, right: 20, zIndex: 9999, borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
                    {toastText}
                </Alert>
            )}

            {/* Top Toolbar Header */}
            <Box sx={{ mb: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Typography variant="h5" sx={{ fontWeight: 600, color: 'var(--text-main)', letterSpacing: '-0.02em' }}>
                        Messages
                    </Typography>
                    <Chip
                        icon={<Lock sx={{ fontSize: '12px !important', color: '#2F7A52 !important' }} />}
                        label="Private"
                        size="small"
                        sx={{ height: 22, fontSize: '0.7rem', fontWeight: 600, backgroundColor: '#ecfdf5', color: '#2F7A52', border: 'none' }}
                    />
                </Box>

                <Stack direction="row" spacing={1.5} alignItems="center">
                    {isOfficerOrAdmin && (
                        <Button
                            variant="contained"
                            startIcon={<Campaign sx={{ fontSize: '18px !important' }} />}
                            onClick={() => setIsBroadcastOpen(true)}
                            sx={{
                                backgroundColor: 'var(--primary)',
                                color: '#ffffff',
                                fontWeight: 600,
                                fontSize: '0.82rem',
                                borderRadius: '8px',
                                textTransform: 'none',
                                px: 2,
                                py: 0.6,
                                boxShadow: 'none',
                                '&:hover': {
                                    backgroundColor: 'var(--primary-light)',
                                    boxShadow: 'none'
                                }
                            }}
                        >
                            {isMobile ? 'Broadcast' : 'Broadcast Announcement'}
                        </Button>
                    )}

                    <Tabs
                        value={tab}
                        onChange={(_, v) => { setTab(v); setSearchQuery(''); setMobilePane('list'); }}
                        sx={{
                            minHeight: 34,
                            backgroundColor: 'var(--paper-deep)',
                            borderRadius: '8px',
                            p: 0.4,
                            '& .MuiTabs-indicator': { display: 'none' }
                        }}
                    >
                        <Tab
                            label="Direct Chat"
                            sx={{
                                fontWeight: 600,
                                textTransform: 'none',
                                fontSize: '0.8rem',
                                minHeight: 28,
                                py: 0.4,
                                px: 1.8,
                                borderRadius: '6px',
                                color: tab === 0 ? 'var(--text-main)' : 'var(--text-muted)',
                                backgroundColor: tab === 0 ? 'var(--bg-card)' : 'transparent',
                                boxShadow: tab === 0 ? '0 1px 3px rgba(0,0,0,0.08)' : 'none'
                            }}
                        />
                        <Tab
                            label="Club Community"
                            sx={{
                                fontWeight: 600,
                                textTransform: 'none',
                                fontSize: '0.8rem',
                                minHeight: 28,
                                py: 0.4,
                                px: 1.8,
                                borderRadius: '6px',
                                color: tab === 1 ? 'var(--text-main)' : 'var(--text-muted)',
                                backgroundColor: tab === 1 ? 'var(--bg-card)' : 'transparent',
                                boxShadow: tab === 1 ? '0 1px 3px rgba(0,0,0,0.08)' : 'none'
                            }}
                        />
                        {user?.role === UserRole.ADMINISTRATOR && (
                            <Tab
                                label="Announcements"
                                value={2}
                                sx={{
                                    fontWeight: 600,
                                    textTransform: 'none',
                                    fontSize: '0.8rem',
                                    minHeight: 28,
                                    py: 0.4,
                                    px: 1.8,
                                    borderRadius: '6px',
                                    color: tab === 2 ? 'var(--text-main)' : 'var(--text-muted)',
                                    backgroundColor: tab === 2 ? 'var(--bg-card)' : 'transparent',
                                    boxShadow: tab === 2 ? '0 1px 3px rgba(0,0,0,0.08)' : 'none'
                                }}
                            />
                        )}
                    </Tabs>
                </Stack>
            </Box>

            {tab === 1 && user && <ClubCommunityChat user={user} clubs={clubs} />}
            {tab === 2 && user?.role === UserRole.ADMINISTRATOR && (
                <React.Suspense fallback={null}>
                    <CommunicationPanel />
                </React.Suspense>
            )}

            {/* Split Main Frame (private chat: officers/admins with anyone; students with officers only) */}
            <Box
                sx={{
                    flexGrow: 1,
                    display: tab !== 0 ? 'none' : 'flex',
                    backgroundColor: 'var(--bg-card)',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    border: '1px solid var(--border-light)',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
                    height: '100%'
                }}
            >
                {/* ─── LEFT SIDEBAR ─── */}
                <Box
                    sx={{
                        width: { xs: '100%', md: '310px' },
                        flexShrink: 0,
                        borderRight: '1px solid var(--border-light)',
                        display: paneVisible('list') ? 'flex' : 'none',
                        flexDirection: 'column',
                        backgroundColor: 'var(--bg-card)'
                    }}
                >
                    {/* Search & Filter Header */}
                    <Box sx={{ p: 1.8, borderBottom: '1px solid var(--border-light)' }}>
                        <TextField
                            fullWidth
                            size="small"
                            placeholder={tab === 0 ? (isAdminUser ? (subFilter === 'students' ? "Search students by name or email..." : "Search managers...") : isOfficerOrAdmin ? "Search people..." : "Search your club officers...") : "Search clubs..."}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            InputProps={{
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <Search sx={{ fontSize: 18, color: 'var(--text-dim)' }} />
                                    </InputAdornment>
                                ),
                                sx: {
                                    borderRadius: '8px',
                                    backgroundColor: 'var(--paper)',
                                    fontSize: '0.85rem'
                                }
                            }}
                        />

                        {tab === 0 && isAdminUser && (
                            <Box sx={{ mt: 1.2, display: 'flex', gap: 0.8 }}>
                                {([['managers', `Club managers (${Object.keys(managerClubs).length})`], ['students', 'Students']] as const).map(([key, label]) => (
                                    <Button
                                        key={key}
                                        size="small"
                                        onClick={() => setSubFilter(key)}
                                        sx={{
                                            flex: 1, fontSize: '0.72rem', fontWeight: 600, textTransform: 'none', borderRadius: '6px', py: 0.3,
                                            backgroundColor: subFilter === key ? 'var(--paper-deep)' : 'transparent',
                                            color: subFilter === key ? 'var(--primary)' : 'var(--text-muted)'
                                        }}
                                    >
                                        {label}
                                    </Button>
                                ))}
                            </Box>
                        )}
                        {tab === 0 && isOfficerOrAdmin && !isAdminUser && (
                            <Box sx={{ mt: 1.2, display: 'flex', gap: 0.8 }}>
                                <Button
                                    size="small"
                                    onClick={() => setSubFilter('joined')}
                                    sx={{
                                        flex: 1,
                                        fontSize: '0.72rem',
                                        fontWeight: 600,
                                        textTransform: 'none',
                                        borderRadius: '6px',
                                        py: 0.3,
                                        backgroundColor: subFilter === 'joined' ? 'var(--paper-deep)' : 'transparent',
                                        color: subFilter === 'joined' ? 'var(--primary)' : 'var(--text-muted)'
                                    }}
                                >
                                    Club members ({joinedStudents.length})
                                </Button>
                                <Button
                                    size="small"
                                    onClick={() => setSubFilter('all')}
                                    sx={{
                                        flex: 1,
                                        fontSize: '0.72rem',
                                        fontWeight: 600,
                                        textTransform: 'none',
                                        borderRadius: '6px',
                                        py: 0.3,
                                        backgroundColor: subFilter === 'all' ? 'var(--paper-deep)' : 'transparent',
                                        color: subFilter === 'all' ? 'var(--primary)' : 'var(--text-muted)'
                                    }}
                                >
                                    Everyone
                                </Button>
                            </Box>
                        )}
                    </Box>

                    {/* Member List */}
                    <List sx={{ flexGrow: 1, overflowY: 'auto', p: 0.8 }}>
                        {tab === 0 ? (
                            filteredDMUsers.length > 0 ? (
                                filteredDMUsers.map((u) => {
                                    const isSelected = activeDMUser?.userId === u.userId;
                                    const isJoinedMember = joinedStudents.some(js => js.userId === u.userId);
                                    return (
                                        <ListItem
                                            key={u.userId}
                                            onClick={() => { setActiveDMUser(u); setMobilePane('chat'); }}
                                            sx={{
                                                cursor: 'pointer',
                                                borderRadius: '8px',
                                                mb: 0.4,
                                                py: 0.8,
                                                px: 1.2,
                                                backgroundColor: isSelected ? 'var(--paper-deep)' : 'transparent',
                                                borderLeft: isSelected ? '3px solid var(--primary)' : '3px solid transparent',
                                                '&:hover': { backgroundColor: 'var(--paper)' },
                                                transition: 'all 0.15s ease'
                                            }}
                                        >
                                            <ListItemAvatar sx={{ minWidth: 40 }}>
                                                <Avatar sx={{
                                                    width: 32,
                                                    height: 32,
                                                    bgcolor: isSelected ? 'var(--primary)' : 'var(--border-strong)',
                                                    color: '#ffffff',
                                                    fontWeight: 600,
                                                    fontSize: '0.75rem'
                                                }}>
                                                    {getUserInitials(u.userId)}
                                                </Avatar>
                                            </ListItemAvatar>
                                            <ListItemText
                                                primary={
                                                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                        <Typography variant="body2" sx={{ fontWeight: isSelected ? 700 : 600, color: 'var(--ink)', fontSize: '0.84rem' }}>
                                                            {`${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || u.email}
                                                        </Typography>
                                                        {isJoinedMember && (
                                                            <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#2F7A52' }} />
                                                        )}
                                                    </Box>
                                                }
                                                secondary={
                                                    <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontSize: '0.72rem', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {isAdminUser && managerClubs[u.userId]
                                                            ? `Manager · ${managerClubs[u.userId].join(', ')}`
                                                            : isAdminUser && u.role === UserRole.STUDENT
                                                                ? `Student${u.profile?.branch ? ` · ${u.profile.branch}` : ''}`
                                                                : (u.role || '').replace('_', ' ')}
                                                    </Typography>
                                                }
                                            />
                                        </ListItem>
                                    );
                                })
                            ) : (
                                <Box sx={{ p: 2.5, textAlign: 'center', color: 'var(--text-dim)' }}>
                                    <Typography variant="body2" sx={{ fontSize: '0.82rem' }}>{isOfficerOrAdmin ? "No members found." : "No officers to message yet. Join a club to chat with its officers."}</Typography>
                                </Box>
                            )
                        ) : (
                            filteredClubs.map((club) => {
                                const isSelected = activeClub?.clubId === club.clubId;
                                return (
                                    <ListItem
                                        key={club.clubId}
                                        onClick={() => { setActiveClub(club); setMobilePane(tab === 1 ? 'threads' : 'chat'); }}
                                        sx={{
                                            cursor: 'pointer',
                                            borderRadius: '8px',
                                            mb: 0.4,
                                            py: 0.8,
                                            px: 1.2,
                                            backgroundColor: isSelected ? 'var(--paper-deep)' : 'transparent',
                                            borderLeft: isSelected ? '3px solid var(--primary)' : '3px solid transparent',
                                            '&:hover': { backgroundColor: 'var(--paper)' }
                                        }}
                                    >
                                        <ListItemAvatar sx={{ minWidth: 40 }}>
                                            <Avatar sx={{ width: 32, height: 32, bgcolor: 'var(--primary)', color: '#fff', fontWeight: 600, fontSize: '0.75rem' }}>
                                                {(club.name?.[0] || 'C').toUpperCase()}
                                            </Avatar>
                                        </ListItemAvatar>
                                        <ListItemText
                                            primary={club.name || 'Unnamed Club'}
                                            secondary={`${(club.memberIds || []).length} members`}
                                            primaryTypographyProps={{ fontWeight: 600, fontSize: '0.84rem' }}
                                            secondaryTypographyProps={{ fontSize: '0.72rem' }}
                                        />
                                    </ListItem>
                                );
                            })
                        )}
                    </List>
                </Box>

                {/* ─── MIDDLE: Forum Threads (Only in Forum tab) ─── */}
                {tab === 1 && (
                    <Box
                        sx={{
                            width: { xs: '100%', md: '260px' },
                            flexShrink: 0,
                            borderRight: '1px solid var(--border-light)',
                            display: paneVisible('threads') ? 'flex' : 'none',
                            flexDirection: 'column',
                            backgroundColor: '#fafafa'
                        }}
                    >
                        <Box sx={{ p: 1.5, borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-card)' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                {isMobile && <Button size="small" onClick={() => setMobilePane('list')} sx={{ textTransform: 'none', minWidth: 0 }}>←</Button>}
                                <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: '0.82rem' }}>Threads</Typography>
                            </Box>
                            {activeClub && (
                                <Tooltip title="New Thread">
                                    <IconButton size="small" onClick={() => setIsCreateThreadOpen(true)}>
                                        <AddCircle fontSize="small" sx={{ color: 'var(--accent-text)' }} />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Box>
                        <List sx={{ flexGrow: 1, overflowY: 'auto' }}>
                            {threads.length > 0 ? (
                                threads.map((thread) => (
                                    <ListItem
                                        key={thread.threadId}
                                        onClick={() => { setActiveThread(thread); setMobilePane('chat'); }}
                                        sx={{
                                            cursor: 'pointer',
                                            backgroundColor: activeThread?.threadId === thread.threadId ? 'var(--paper-deep)' : 'transparent',
                                            borderBottom: '1px solid var(--border-light)',
                                            py: 1
                                        }}
                                        secondaryAction={
                                            (isOfficerOrAdminOfActiveClub || thread.isPinned) && (
                                                <IconButton
                                                    edge="end"
                                                    size="small"
                                                    onClick={(e) => handlePinToggle(thread, e)}
                                                    disabled={!isOfficerOrAdminOfActiveClub}
                                                >
                                                    <PushPin sx={{ fontSize: 14, color: thread.isPinned ? 'var(--accent-gold)' : 'var(--text-dim)' }} />
                                                </IconButton>
                                            )
                                        }
                                    >
                                        <ListItemText
                                            primary={thread.title || 'Untitled Thread'}
                                            secondary={(thread.content || '').substring(0, 35) + ((thread.content || '').length > 35 ? '...' : '')}
                                            primaryTypographyProps={{ fontWeight: thread.isPinned ? 700 : 600, fontSize: '0.82rem' }}
                                            secondaryTypographyProps={{ fontSize: '0.7rem' }}
                                        />
                                    </ListItem>
                                ))
                            ) : (
                                <Box sx={{ p: 2, textAlign: 'center', color: 'var(--text-dim)' }}>
                                    <Typography variant="body2" sx={{ fontSize: '0.78rem' }}>No threads yet.</Typography>
                                </Box>
                            )}
                        </List>
                    </Box>
                )}

                {/* ─── RIGHT: CHAT AREA ─── */}
                <Box
                    sx={{
                        flexGrow: 1,
                        minWidth: 0,
                        display: paneVisible('chat') ? 'flex' : 'none',
                        flexDirection: 'column',
                        height: '100%',
                        backgroundColor: 'var(--bg-card)'
                    }}
                >
                    {isMobile && (
                        <Box sx={{ px: 1, py: 0.5, borderBottom: '1px solid var(--border-light)' }}>
                            <Button size="small" onClick={() => setMobilePane(tab === 1 ? 'threads' : 'list')} sx={{ textTransform: 'none' }}>
                                ← Back
                            </Button>
                        </Box>
                    )}
                    {tab === 0 ? (
                        activeDMUser ? (
                            <>
                                {/* Clean Header Bar */}
                                <Box
                                    sx={{
                                        p: 1.5,
                                        px: 2.5,
                                        borderBottom: '1px solid var(--border-light)',
                                        display: 'flex',
                                        justify: 'space-between',
                                        alignItems: 'center',
                                        backgroundColor: 'var(--bg-card)'
                                    }}
                                >
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                        <Avatar sx={{ bgcolor: 'var(--primary)', width: 36, height: 36, fontWeight: 600, fontSize: '0.85rem' }}>
                                            {getUserInitials(activeDMUser.userId)}
                                        </Avatar>
                                        <Box>
                                            <Typography variant="subtitle2" sx={{ fontWeight: 600, color: 'var(--ink)', fontSize: '0.9rem', lineHeight: 1.2 }}>
                                                {`${activeDMUser.profile?.firstName || ''} ${activeDMUser.profile?.lastName || ''}`.trim() || activeDMUser.email}
                                            </Typography>
                                            <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>
                                                {activeDMUser.email}
                                            </Typography>
                                        </Box>
                                    </Box>

                                    <Stack direction="row" spacing={1.5} alignItems="center">
                                        {isOfficerOrAdmin && (
                                            <>
                                                <Button
                                                    size="small"
                                                    variant="outlined"
                                                    startIcon={<FormatQuote sx={{ fontSize: '16px !important', color: 'var(--accent-text)' }} />}
                                                    onClick={(e) => setTemplateAnchorEl(e.currentTarget)}
                                                    sx={{
                                                        borderRadius: '20px',
                                                        px: 2,
                                                        py: 0.5,
                                                        textTransform: 'none',
                                                        fontWeight: 600,
                                                        fontSize: '0.8rem',
                                                        borderColor: 'var(--border-strong)',
                                                        color: '#334155',
                                                        backgroundColor: 'var(--paper)',
                                                        '&:hover': {
                                                            backgroundColor: 'var(--paper-deep)',
                                                            borderColor: 'var(--text-dim)'
                                                        }
                                                    }}
                                                >
                                                    Quick Templates
                                                </Button>

                                                <Menu
                                                    anchorEl={templateAnchorEl}
                                                    open={Boolean(templateAnchorEl)}
                                                    onClose={() => setTemplateAnchorEl(null)}
                                                    PaperProps={{ sx: { borderRadius: '10px', width: 250, boxShadow: '0 4px 14px rgba(0,0,0,0.12)', mt: 1 } }}
                                                >
                                                    <Box sx={{ p: 1.2, pb: 0.8, borderBottom: '1px solid var(--border-light)' }}>
                                                        <Typography variant="caption" sx={{ fontWeight: 600, textTransform: 'uppercase', color: 'var(--text-muted)', fontSize: '0.68rem' }}>
                                                            Select Message Template
                                                        </Typography>
                                                    </Box>
                                                    {QUICK_TEMPLATES.map((tmpl, idx) => (
                                                        <MenuItem
                                                            key={idx}
                                                            onClick={() => {
                                                                setMessage(tmpl.text);
                                                                setTemplateAnchorEl(null);
                                                            }}
                                                            sx={{ py: 1, px: 2, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}
                                                        >
                                                            <Typography variant="subtitle2" sx={{ fontWeight: 600, fontSize: '0.8rem', color: 'var(--accent-text)' }}>
                                                                {tmpl.title}
                                                            </Typography>
                                                            <Typography variant="caption" sx={{ color: 'var(--text-muted)', fontSize: '0.72rem', whiteSpace: 'normal' }}>
                                                                {tmpl.text.substring(0, 45)}...
                                                            </Typography>
                                                        </MenuItem>
                                                    ))}
                                                </Menu>
                                            </>
                                        )}

                                        <Button
                                            size="small"
                                            variant="outlined"
                                            color={isBlockedByMe ? "success" : "error"}
                                            startIcon={<Block sx={{ fontSize: '15px !important' }} />}
                                            onClick={handleBlockToggle}
                                            sx={{
                                                borderRadius: '20px',
                                                px: 2,
                                                py: 0.5,
                                                textTransform: 'none',
                                                fontWeight: 600,
                                                fontSize: '0.8rem'
                                            }}
                                        >
                                            {isBlockedByMe ? "Unblock User" : "Block User"}
                                        </Button>
                                    </Stack>
                                </Box>

                                {/* Pinned Messages Bar (if any) */}
                                {pinnedMessages.length > 0 && (
                                    <Box sx={{ py: 1, px: 2.5, backgroundColor: 'var(--sun-soft)', borderBottom: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', gap: 1 }}>
                                        <PushPin sx={{ fontSize: 16, color: '#9A6A0E' }} />
                                        <Typography variant="caption" sx={{ fontWeight: 600, color: '#9A6A0E' }}>
                                            Pinned: "{pinnedMessages[0].content.substring(0, 60)}{pinnedMessages[0].content.length > 60 ? '...' : ''}"
                                        </Typography>
                                    </Box>
                                )}

                                {/* Chat Stream */}
                                <Box
                                    sx={{
                                        flexGrow: 1,
                                        p: 2.5,
                                        overflowY: 'auto',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 1.5,
                                        backgroundColor: 'var(--paper)'
                                    }}
                                >
                                    {sortedMessages.length > 0 ? (
                                        sortedMessages.map((msg) => {
                                            const isMe = msg.senderId === user?.userId;
                                            const isAnnouncement = msg.messageType === 'announcement';

                                            return (
                                                <Box key={msg.messageId} sx={{ alignSelf: isMe ? 'flex-end' : 'flex-start', maxWidth: '72%', position: 'relative', group: 'msgItem' }}>
                                                    <Paper
                                                        elevation={0}
                                                        sx={{
                                                            p: 1.5,
                                                            px: 2,
                                                            borderRadius: isMe ? '14px 14px 2px 14px' : '14px 14px 14px 2px',
                                                            backgroundColor: msg.isUnsent ? 'var(--paper-deep)' : isMe ? 'var(--primary)' : isAnnouncement ? 'var(--sun-soft)' : 'var(--bg-card)',
                                                            color: msg.isUnsent ? 'var(--text-dim)' : isMe ? '#ffffff' : 'var(--ink)',
                                                            border: isMe ? 'none' : isAnnouncement ? '1px solid #fde68a' : '1px solid var(--border-light)',
                                                            boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                                                            fontStyle: msg.isUnsent ? 'italic' : 'normal'
                                                        }}
                                                    >
                                                        {msg.isPinned && (
                                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5, color: isMe ? '#fef3c7' : '#9A6A0E' }}>
                                                                <PushPin sx={{ fontSize: 13 }} />
                                                                <Typography variant="caption" sx={{ fontWeight: 600, fontSize: '0.65rem' }}>
                                                                    PINNED MESSAGE
                                                                </Typography>
                                                            </Box>
                                                        )}

                                                        {isAnnouncement && !msg.isUnsent && (
                                                            <Typography variant="caption" sx={{ fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem', color: '#9A6A0E', display: 'block', mb: 0.4 }}>
                                                                Official Announcement
                                                            </Typography>
                                                        )}

                                                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', lineHeight: 1.45, fontSize: '0.86rem' }}>
                                                            {msg.content}
                                                        </Typography>

                                                        {/* Reaction badges */}
                                                        {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                                                            <Stack direction="row" spacing={0.5} sx={{ mt: 0.8, flexWrap: 'wrap' }}>
                                                                {Object.entries(msg.reactions).map(([emoji, uids]) => (
                                                                    <Chip
                                                                        key={emoji}
                                                                        label={`${emoji} ${uids.length}`}
                                                                        size="small"
                                                                        onClick={() => handleAddEmojiReaction(msg, emoji)}
                                                                        sx={{
                                                                            height: 20,
                                                                            fontSize: '0.68rem',
                                                                            backgroundColor: isMe ? 'rgba(255,255,255,0.2)' : 'var(--paper-deep)',
                                                                            color: isMe ? '#fff' : 'var(--text-secondary)',
                                                                            cursor: 'pointer'
                                                                        }}
                                                                    />
                                                                ))}
                                                            </Stack>
                                                        )}
                                                    </Paper>

                                                    {/* Message Info & 3-dots Menu Button */}
                                                    {!msg.isUnsent && (
                                                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: isMe ? 'flex-end' : 'flex-start', gap: 0.5, mt: 0.3, px: 0.4 }}>
                                                            <IconButton
                                                                size="small"
                                                                onClick={(e) => {
                                                                    setSelectedMsg(msg);
                                                                    setMsgMenuAnchorEl(e.currentTarget);
                                                                }}
                                                                sx={{ p: 0.2, color: 'var(--text-dim)', '&:hover': { color: 'var(--text-secondary)' } }}
                                                            >
                                                                <MoreVert sx={{ fontSize: 15 }} />
                                                            </IconButton>

                                                            <Typography variant="caption" sx={{ color: 'var(--text-dim)', fontSize: '0.68rem', ml: 0.2 }}>
                                                                {formatTime(msg.sentAt)}
                                                            </Typography>

                                                            {isMe && (
                                                                msg.isRead ? (
                                                                    <DoneAll sx={{ fontSize: 13, color: '#2F7A52' }} />
                                                                ) : (
                                                                    <CheckCircle sx={{ fontSize: 12, color: 'var(--text-dim)' }} />
                                                                )
                                                            )}
                                                        </Box>
                                                    )}
                                                </Box>
                                            );
                                        })
                                    ) : (
                                        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGrow: 1, my: 'auto', opacity: 0.4 }}>
                                            <Typography variant="body2" sx={{ fontWeight: 600, color: 'var(--text-muted)' }}>No messages yet.</Typography>
                                            <Typography variant="caption" sx={{ color: 'var(--text-dim)' }}>Send a message to start this direct conversation.</Typography>
                                        </Box>
                                    )}
                                    <div ref={messagesEndRef} />
                                </Box>

                                {/* Message Actions Context Menu with Emoji Bar */}
                                <Menu
                                    anchorEl={msgMenuAnchorEl}
                                    open={Boolean(msgMenuAnchorEl)}
                                    onClose={() => setMsgMenuAnchorEl(null)}
                                    PaperProps={{ sx: { borderRadius: '12px', overflow: 'hidden', boxShadow: '0 6px 20px rgba(0,0,0,0.14)', border: '1px solid var(--border-light)' } }}
                                >
                                    {/* Top Emoji Quick Reaction Bar inside 3-dots */}
                                    <Box sx={{ p: 1, px: 1.5, display: 'flex', gap: 0.8, borderBottom: '1px solid var(--paper-deep)', backgroundColor: 'var(--paper)', alignItems: 'center' }}>
                                        {QUICK_REACTIONS.map(emoji => (
                                            <Typography
                                                key={emoji}
                                                variant="body1"
                                                onClick={() => {
                                                    if (selectedMsg) handleAddEmojiReaction(selectedMsg, emoji);
                                                    setMsgMenuAnchorEl(null);
                                                }}
                                                sx={{
                                                    cursor: 'pointer',
                                                    fontSize: '1.15rem',
                                                    p: 0.5,
                                                    borderRadius: '6px',
                                                    lineHeight: 1,
                                                    transition: 'all 0.15s ease',
                                                    '&:hover': { transform: 'scale(1.25)', backgroundColor: 'rgba(0,0,0,0.06)' }
                                                }}
                                            >
                                                {emoji}
                                            </Typography>
                                        ))}
                                        <EmojiPicker size="small" onPick={(em) => { if (selectedMsg) handleAddEmojiReaction(selectedMsg, em); setMsgMenuAnchorEl(null); }} />
                                    </Box>

                                    {selectedMsg && (
                                        <Box sx={{ py: 0.5 }}>
                                            <MenuItem onClick={() => {
                                                navigator.clipboard.writeText(selectedMsg.content);
                                                setMsgMenuAnchorEl(null);
                                                showToast('Copied to clipboard!');
                                            }} sx={{ fontSize: '0.82rem', py: 0.8 }}>
                                                <ContentCopy sx={{ fontSize: 16, mr: 1, color: 'var(--text-muted)' }} /> Copy Text
                                            </MenuItem>

                                            <MenuItem onClick={() => handleTogglePinMessage(selectedMsg)} sx={{ fontSize: '0.82rem', py: 0.8 }}>
                                                <PushPin sx={{ fontSize: 16, mr: 1, color: '#9A6A0E' }} /> {selectedMsg.isPinned ? 'Unpin Message' : 'Pin to Top'}
                                            </MenuItem>

                                            {selectedMsg.senderId === user?.userId && !selectedMsg.isUnsent && (
                                                <MenuItem onClick={() => handleUnsendMessage(selectedMsg)} sx={{ fontSize: '0.82rem', py: 0.8, color: '#B42318' }}>
                                                    <Undo sx={{ fontSize: 16, mr: 1 }} /> Unsend Message
                                                </MenuItem>
                                            )}

                                            <MenuItem onClick={() => handleDeleteMessage(selectedMsg)} sx={{ fontSize: '0.82rem', py: 0.8, color: '#B42318' }}>
                                                <DeleteOutline sx={{ fontSize: 16, mr: 1 }} /> Delete Message
                                            </MenuItem>

                                            {selectedMsg.senderId !== user?.userId && !selectedMsg.isUnsent && (
                                                <MenuItem onClick={() => {
                                                    setReportTarget({ type: 'MESSAGE', id: selectedMsg.messageId, userId: selectedMsg.senderId, snippet: selectedMsg.content });
                                                    setMsgMenuAnchorEl(null);
                                                }} sx={{ fontSize: '0.82rem', py: 0.8, color: '#B42318' }}>
                                                    <DeleteOutline sx={{ fontSize: 16, mr: 1 }} /> Report Message
                                                </MenuItem>
                                            )}
                                        </Box>
                                    )}
                                </Menu>

                                {/* Input Footer */}
                                <Box sx={{ p: 1.8, borderTop: '1px solid var(--border-light)', backgroundColor: 'var(--bg-card)', pb: 2 }}>
                                    {isBlockedByMe ? (
                                        <Alert severity="warning" sx={{ borderRadius: '6px', py: 0.2 }}>
                                            Blocked. Unblock user to chat.
                                        </Alert>
                                    ) : isBlockedByThem ? (
                                        <Alert severity="error" sx={{ borderRadius: '6px', py: 0.2 }}>
                                            Cannot send messages to this user.
                                        </Alert>
                                    ) : (
                                        <Stack direction="row" spacing={1} alignItems="center">
                                            <EmojiPicker onPick={(em) => setMessage((t) => t + em)} />
                                            <TextField
                                                fullWidth
                                                multiline
                                                maxRows={3}
                                                placeholder="Type a message..."
                                                value={message}
                                                onChange={(e) => setMessage(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' && !e.shiftKey) {
                                                        e.preventDefault();
                                                        handleSendMessage();
                                                    }
                                                }}
                                                sx={{
                                                    '& .MuiOutlinedInput-root': {
                                                        borderRadius: '20px',
                                                        backgroundColor: 'var(--paper)',
                                                        fontSize: '0.86rem',
                                                        px: 2,
                                                        py: 0.8
                                                    }
                                                }}
                                            />
                                            <IconButton
                                                onClick={handleSendMessage}
                                                disabled={!message.trim()}
                                                sx={{
                                                    width: 38,
                                                    height: 38,
                                                    backgroundColor: 'var(--primary)',
                                                    color: '#ffffff',
                                                    borderRadius: '50%',
                                                    flexShrink: 0,
                                                    '&:hover': { backgroundColor: 'var(--primary-light)' },
                                                    '&:disabled': { backgroundColor: 'var(--border-light)', color: 'var(--text-dim)' }
                                                }}
                                            >
                                                <Send sx={{ fontSize: 16 }} />
                                            </IconButton>
                                        </Stack>
                                    )}
                                </Box>
                            </>
                        ) : (
                            <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', opacity: 0.4 }}>
                                <Typography variant="body2" sx={{ fontWeight: 600 }}>Select a member to view conversation</Typography>
                            </Box>
                        )
                    ) : (
                        // Forum View
                        activeThread ? (
                            <>
                                <Box sx={{ p: 1.5, px: 2.5, borderBottom: '1px solid var(--border-light)', backgroundColor: 'var(--bg-card)' }}>
                                    <Typography variant="subtitle2" sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
                                        {activeThread.isPinned && <PushPin sx={{ fontSize: 15, color: 'var(--accent-gold)' }} />}
                                        {activeThread.title || 'Untitled Thread'}
                                    </Typography>
                                    <Typography variant="caption" color="var(--text-muted)">
                                        Started by {getUserName(activeThread.authorId)} in {activeClub?.name || 'Club'}
                                    </Typography>
                                </Box>

                                <Box sx={{ flexGrow: 1, p: 2.5, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1.5, backgroundColor: 'var(--paper)' }}>
                                    <Paper elevation={0} sx={{ p: 1.8, borderRadius: '10px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-light)' }}>
                                        <Typography variant="subtitle2" sx={{ fontWeight: 600, color: 'var(--accent-text)', mb: 0.4, fontSize: '0.82rem' }}>
                                            {getUserName(activeThread.authorId)} (Topic Starter)
                                        </Typography>
                                        <Typography variant="body2" sx={{ fontSize: '0.85rem' }}>{activeThread.content}</Typography>
                                    </Paper>

                                    <Divider sx={{ my: 0.5 }} />

                                    {replies.map((reply) => {
                                        const isMe = reply.authorId === user?.userId;
                                        return (
                                            <Box key={reply.replyId} sx={{ alignSelf: isMe ? 'flex-end' : 'flex-start', maxWidth: '72%' }}>
                                                <Paper elevation={0} sx={{
                                                    p: 1.5,
                                                    px: 2,
                                                    borderRadius: isMe ? '14px 14px 2px 14px' : '14px 14px 14px 2px',
                                                    backgroundColor: isMe ? 'var(--primary)' : 'var(--bg-card)',
                                                    color: isMe ? '#ffffff' : 'var(--ink)',
                                                    border: isMe ? 'none' : '1px solid var(--border-light)'
                                                }}>
                                                    {!isMe && (
                                                        <Typography variant="caption" sx={{ fontWeight: 600, color: 'var(--accent-gold)', display: 'block', mb: 0.4 }}>
                                                            {getUserName(reply.authorId)}
                                                        </Typography>
                                                    )}
                                                    <Typography variant="body2" sx={{ fontSize: '0.85rem' }}>{reply.content}</Typography>
                                                </Paper>
                                                <Typography variant="caption" sx={{ color: 'var(--text-dim)', display: 'block', mt: 0.3, fontSize: '0.68rem', textAlign: isMe ? 'right' : 'left' }}>
                                                    {formatTime(reply.createdAt)}
                                                </Typography>
                                            </Box>
                                        );
                                    })}
                                    <div ref={messagesEndRef} />
                                </Box>

                                <Box sx={{ p: 1.8, borderTop: '1px solid var(--border-light)', backgroundColor: 'var(--bg-card)', pb: 2 }}>
                                    <Stack direction="row" spacing={1} alignItems="center">
                                        <TextField
                                            fullWidth
                                            multiline
                                            maxRows={3}
                                            placeholder="Write a reply..."
                                            value={message}
                                            onChange={(e) => setMessage(e.target.value)}
                                            sx={{
                                                '& .MuiOutlinedInput-root': {
                                                    borderRadius: '20px',
                                                    backgroundColor: 'var(--paper)',
                                                    fontSize: '0.86rem',
                                                    px: 2,
                                                    py: 0.8
                                                }
                                            }}
                                        />
                                        <IconButton aria-label="Send message" onClick={handleSendMessage} disabled={!message.trim()} sx={{ width: 38, height: 38, bgcolor: 'var(--primary)', color: '#fff' }}>
                                            <Send sx={{ fontSize: 16 }} />
                                        </IconButton>
                                    </Stack>
                                </Box>
                            </>
                        ) : (
                            <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', opacity: 0.4 }}>
                                <Typography variant="body2" sx={{ fontWeight: 600 }}>Select a thread to participate</Typography>
                            </Box>
                        )
                    )}
                </Box>
            </Box>

            {/* Broadcast Announcement Modal */}
            <Dialog open={isBroadcastOpen} onClose={() => setIsBroadcastOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: '12px', p: 1 } }}>
                <DialogTitle sx={{ fontWeight: 600, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Campaign sx={{ color: 'var(--accent-text)', fontSize: 22 }} />
                    Broadcast Announcement
                </DialogTitle>
                <DialogContent>
                    {broadcastSuccess ? (
                        <Alert severity="success" sx={{ my: 1.5, borderRadius: '6px' }}>
                            {broadcastSuccess}
                        </Alert>
                    ) : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.8, mt: 1 }}>
                            <Typography variant="body2" color="var(--text-muted)" sx={{ fontSize: '0.82rem' }}>
                                Dispatches an official announcement directly to joined members' channels.
                            </Typography>

                            <TextField
                                select
                                fullWidth
                                size="small"
                                label="Target Club"
                                value={broadcastClubId}
                                onChange={(e) => setBroadcastClubId(e.target.value)}
                            >
                                {clubs.map((c) => (
                                    <MenuItem key={c.clubId} value={c.clubId}>
                                        {c.name} ({(c.memberIds || []).length} joined members)
                                    </MenuItem>
                                ))}
                            </TextField>

                            <TextField
                                fullWidth
                                multiline
                                rows={4}
                                label="Announcement Message"
                                placeholder="Type official announcement..."
                                value={broadcastMessage}
                                onChange={(e) => setBroadcastMessage(e.target.value)}
                            />
                            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 1 }}>
                                <AIWriteButton
                                    label={broadcastMessage.trim() ? 'Polish with AI' : 'Draft with AI'}
                                    feature="announcement"
                                    buildPrompt={() => {
                                        const clubName = clubs.find(c => c.clubId === broadcastClubId)?.name || 'our club';
                                        return broadcastMessage.trim()
                                            ? `Rewrite this announcement from ${clubName} to university students so it is clear, friendly and under 120 words. Keep every fact (dates, places, links). Plain text, no markdown:
"${broadcastMessage}"`
                                            : `Write a short, friendly announcement (under 100 words) from ${clubName} inviting members to stay active and check upcoming events on ClubConnect. Plain text, no markdown.`;
                                    }}
                                    onResult={setBroadcastMessage}
                                />
                            </Box>
                        </Box>
                    )}
                </DialogContent>
                <DialogActions sx={{ p: 1.5 }}>
                    <Button onClick={() => setIsBroadcastOpen(false)} sx={{ color: 'var(--text-muted)', textTransform: 'none', fontWeight: 600 }}>
                        Cancel
                    </Button>
                    <Button
                        variant="contained"
                        onClick={handleBroadcastSend}
                        disabled={!broadcastMessage.trim() || !broadcastClubId || broadcastSending}
                        startIcon={broadcastSending ? undefined : <Send sx={{ fontSize: '15px !important' }} />}
                        sx={{
                            backgroundColor: 'var(--primary)',
                            fontWeight: 600,
                            borderRadius: '6px',
                            textTransform: 'none',
                            px: 2,
                            '&:hover': { backgroundColor: 'var(--primary-light)' }
                        }}
                    >
                        {broadcastSending ? 'Sending...' : 'Dispatch Broadcast'}
                    </Button>
                </DialogActions>
            </Dialog>

            {/* Create Thread Modal */}
            <Dialog open={isCreateThreadOpen} onClose={() => setIsCreateThreadOpen(false)} fullWidth maxWidth="sm" PaperProps={{ sx: { borderRadius: '12px' } }}>
                <DialogTitle sx={{ fontWeight: 600, fontSize: '1rem' }}>Create Thread in {activeClub?.name || 'Club'}</DialogTitle>
                <DialogContent>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.8, mt: 1 }}>
                        <TextField
                            fullWidth
                            size="small"
                            label="Thread Title"
                            value={newThreadTitle}
                            onChange={(e) => setNewThreadTitle(e.target.value)}
                        />
                        <TextField
                            fullWidth
                            multiline
                            rows={4}
                            label="Content"
                            value={newThreadContent}
                            onChange={(e) => setNewThreadContent(e.target.value)}
                        />
                    </Box>
                </DialogContent>
                <DialogActions sx={{ p: 1.5 }}>
                    <Button onClick={() => setIsCreateThreadOpen(false)} sx={{ textTransform: 'none' }}>Cancel</Button>
                    <Button variant="contained" onClick={handleCreateThread} disabled={!newThreadTitle.trim() || !newThreadContent.trim()} sx={{ backgroundColor: 'var(--primary)', textTransform: 'none' }}>
                        Create Thread
                    </Button>
                </DialogActions>
            </Dialog>
            {user && (
                <ReportDialog
                    open={!!reportTarget}
                    onClose={() => setReportTarget(null)}
                    reporterId={user.userId}
                    target={reportTarget}
                    onReported={() => showToast('Thanks — an admin will review this.')}
                />
            )}
        </Box>
    );
};
