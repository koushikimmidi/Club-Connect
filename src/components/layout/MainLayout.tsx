import { listenForForegroundPush } from '../../services/pushService';
import { useToast } from '../../context/ToastContext';
import React, { useState, useEffect } from 'react';
import {
    Box, Typography, Drawer, List, ListItem, ListItemIcon,
    ListItemText, Avatar, IconButton, AppBar, Toolbar,
    useMediaQuery, useTheme, Badge as MuiBadge,
    Divider, Tooltip, Zoom
} from '@mui/material';
import {
    Dashboard, Event, Groups, Assessment, Message,
    Settings, Logout, Menu as MenuIcon,
    Search as SearchIcon, Notifications as NotificationsIcon,
    PendingActions, Business, MeetingRoom,
    AddCircle, CardMembership, Comment, Leaderboard, Folder, WorkspacePremium
, HelpOutline, AssignmentOutlined, ChevronLeft, ChevronRight, LightMode, DarkMode } from '@mui/icons-material';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useDarkMode } from '../shared/ThemeSync';
import { GeminiAssistant } from '../shared/GeminiAssistant';
import { GlobalSearch } from './GlobalSearch';
import { useUnreadNotifications } from '../../hooks/useUnreadNotifications';
import { useClubDesignation } from '../../hooks/useClubDesignation';

const DRAWER_WIDTH = 240;
const COLLAPSED_WIDTH = 84;

// Navigation items are constructed dynamically within the component based on role

export const MainLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [mobileOpen, setMobileOpen] = useState(false);
    const [isDark, setDark] = useDarkMode();
    // Desktop: the menu can collapse to icons only (remembered on this device).
    const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('cc_sidebar_collapsed') === '1'; } catch { return false; } });
    const toggleCollapsed = () => setCollapsed((c) => { try { localStorage.setItem('cc_sidebar_collapsed', c ? '0' : '1'); } catch { /* ignore */ } return !c; });
    const drawerWidth = collapsed ? COLLAPSED_WIDTH : DRAWER_WIDTH;
    const [pendingOfficerCount, setPendingOfficerCount] = useState(0);
    const { user, signOut, isAdmin, isOfficer } = useAuth();
    const { showToast: showPushToast } = useToast();
    const unread = useUnreadNotifications(user?.userId, user?.preferences as any);
    const { label: designation, role: clubRole } = useClubDesignation(user);
    const [mobileSearch, setMobileSearch] = useState(false);

    // Pushes that arrive while the app is open are shown as a toast.
    useEffect(() => {
        if (!user) return;
        let unsubscribe = () => {};
        listenForForegroundPush((title, body) => showPushToast(`${title}${body ? ': ' + body : ''}`, 'info'))
            .then(fn => { unsubscribe = fn; });
        return () => unsubscribe();
    }, [user?.userId]);
    const navigate = useNavigate();
    const location = useLocation();
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));

    // Build navigation items dynamically based on role and requested order
    const allNavItems = React.useMemo(() => {
        // Admins are also "officers" (isOfficer), so check admin first.
        if (isAdmin) {
            return [
                { text: 'Dashboard', icon: <Dashboard />, path: '/admin/dashboard' },
                { text: 'Requests', icon: <PendingActions />, path: '/admin/requests', badge: pendingOfficerCount },
                { text: 'Events monitoring', icon: <Event />, path: '/admin/events' },
                { text: 'Clubs', icon: <Business />, path: '/admin/clubs' },
                { text: 'Users', icon: <Groups />, path: '/admin/users' },
                { text: 'Create content', icon: <AddCircle />, path: '/officer/create-content' },
                { text: 'Forms', icon: <AssignmentOutlined />, path: '/admin/forms' },
                { text: 'Reports', icon: <Assessment />, path: '/reports' },
                { text: 'Messages', icon: <Message />, path: '/messages' },
                { text: 'Help', icon: <HelpOutline />, path: '/help' },
                { text: 'Settings', icon: <Settings />, path: '/profile' },
            ] as { text: string; icon: React.ReactNode; path: string; badge?: number }[];
        }
        
        if (isOfficer) {
            return [
                { text: 'Dashboard', icon: <Dashboard />, path: '/officer/dashboard' },
                { text: 'Create content', icon: <AddCircle />, path: '/officer/create-content' },
                { text: 'Events', icon: <Event />, path: '/events' },
                { text: 'Members', icon: <Groups />, path: '/officer/members' },
                ...(clubRole === 'PRESIDENT' ? [{ text: 'Approvals', icon: <PendingActions />, path: '/officer/approvals' }] : []),
                { text: 'Documents', icon: <Folder />, path: '/officer/documents' },
                { text: 'Certificates & Badges', icon: <WorkspacePremium />, path: '/officer/certificates' },
                { text: 'Forms', icon: <AssignmentOutlined />, path: '/forms' },
                { text: 'Reports', icon: <Assessment />, path: '/reports' },
                { text: 'Messages', icon: <Message />, path: '/messages' },
                { text: 'Help', icon: <HelpOutline />, path: '/help' },
                { text: 'Settings', icon: <Settings />, path: '/profile' },
            ];
        }
        
        // Student / Guest
        return [
            { text: 'Dashboard', icon: <Dashboard />, path: '/dashboard' },
            { text: 'Events', icon: <Event />, path: '/events' },
            { text: 'Clubs', icon: <Groups />, path: '/clubs' },
            { text: 'Badges & Certificates', icon: <CardMembership />, path: '/certificates' },
            { text: 'Forms', icon: <AssignmentOutlined />, path: '/forms' },
            { text: 'Feedback', icon: <Comment />, path: '/feedback' },
            { text: 'Leaderboard', icon: <Leaderboard />, path: '/leaderboard' },
            { text: 'Messages', icon: <Message />, path: '/messages' },
            { text: 'Help', icon: <HelpOutline />, path: '/help' },
                { text: 'Settings', icon: <Settings />, path: '/profile' },
        ];
    }, [isOfficer, isAdmin, clubRole, pendingOfficerCount]);

    // Pre-fetch pending officer requests count for badge
    useEffect(() => {
        if (!isAdmin) return;
        import('../../services/adminService')
            .then(mod => mod.adminService.getPendingOfficerRequests())
            .then(reqs => setPendingOfficerCount(reqs.length))
            .catch(() => { });
    }, [isAdmin]);

    const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + '?')
        || (path.endsWith('/forms') && location.pathname.startsWith(path + '/'));

    const navItem = (item: { text: string; icon: React.ReactNode; path: string; badge?: number }, small = false) => {
        const active = small ? location.pathname === item.path : isActive(item.path);
        const narrow = collapsed && !isMobile;
        const row = (
            <ListItem
                component="div"
                key={item.text}
                role="link"
                tabIndex={0}
                aria-label={item.text}
                onClick={() => { navigate(item.path); setMobileOpen(false); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { navigate(item.path); setMobileOpen(false); } }}
                sx={{
                    mx: narrow ? 'auto' : 1.5, mb: small ? 0.5 : 0.6,
                    borderRadius: '10px',
                    border: '1px solid transparent',
                    boxShadow: active ? 'var(--pop-shadow-sm), 0 4px 12px -6px rgba(60,20,30,0.18)' : 'none',
                    width: narrow ? 52 : 'calc(100% - 24px)',
                    justifyContent: narrow ? 'center' : 'flex-start',
                    cursor: 'pointer',
                    px: narrow ? 0 : 1.5, py: small ? 0.9 : 1.1,
                    backgroundColor: active ? 'var(--sidebar-active-bg)' : 'transparent',
                    transition: 'background-color .15s ease, transform .15s ease, width .25s ease',
                    '&:hover': {
                        backgroundColor: active ? 'var(--sidebar-active-bg)' : 'var(--sidebar-hover)',
                    },
                    '&:focus-visible': { outline: '2px solid var(--crimson)', outlineOffset: 2 },
                }}
            >
                <ListItemIcon sx={{
                    color: active ? 'var(--ink)' : 'var(--sidebar-text)',
                    minWidth: narrow ? 0 : 38,
                    justifyContent: 'center',
                    '& .MuiSvgIcon-root': { fontSize: small ? '1.1rem' : '1.2rem' },
                }}>
                    {(item.badge || 0) > 0 ? <MuiBadge badgeContent={item.badge} color="error" max={99}>{item.icon}</MuiBadge> : item.icon}
                </ListItemIcon>
                {!narrow && (
                    <ListItemText
                        primary={item.text}
                        primaryTypographyProps={{ fontSize: small ? '0.85rem' : '0.88rem', fontWeight: active ? 600 : 500, color: active ? 'var(--ink)' : 'var(--sidebar-text)', noWrap: !small, lineHeight: small ? 1.25 : undefined }}
                    />
                )}
            </ListItem>
        );
        // Collapsed: the page name appears in a small card beside the icon.
        return narrow ? (
            <Tooltip key={item.text} title={item.text} placement="right" arrow TransitionComponent={Zoom}
                componentsProps={{
                    tooltip: { sx: { background: 'var(--bg-dialog)', color: 'var(--ink)', border: '1px solid var(--line-strong)', borderRadius: '10px', boxShadow: 'var(--pop-shadow-sm)', fontWeight: 600, fontSize: '0.82rem', px: 1.4, py: 0.7 } },
                    arrow: { sx: { color: 'var(--bg-dialog)' } },
                }}>
                {row}
            </Tooltip>
        ) : row;
    };

    // Rendered in place (not as a nested component) so the menu isn't rebuilt on every page change
    // and keeps its scroll position when you click an item near the bottom.
    const renderSidebar = () => {
        const narrow = collapsed && !isMobile;
        return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--sidebar-bg)', backdropFilter: 'blur(22px) saturate(140%)', WebkitBackdropFilter: 'blur(22px) saturate(140%)', boxShadow: '1px 0 0 var(--sidebar-edge)', overflow: 'hidden' }}>
            {/* Logo + collapse */}
            <Box sx={{ px: narrow ? 0 : 2.5, py: 3, display: 'flex', flexDirection: narrow ? 'column' : 'row', alignItems: 'center', justifyContent: narrow ? 'center' : 'flex-start', gap: narrow ? 1.2 : 1.3 }}>
                <Box sx={{
                    width: 34, height: 34, borderRadius: '10px', background: 'var(--crimson)', flexShrink: 0,
                    display: 'grid', placeItems: 'center',
                    fontFamily: 'var(--font-ui)', fontWeight: 600, color: '#fff', fontSize: '0.9rem', letterSpacing: '-0.02em',
                }}>cc</Box>
                {!narrow && (
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography className="sidebar-logo-text" sx={{ lineHeight: 1.1 }} noWrap>ClubConnect</Typography>
                        <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.74rem', fontWeight: 400, mt: 0.2 }}>find your people</Typography>
                    </Box>
                )}
                {!isMobile && (
                    <Tooltip title={narrow ? 'Expand menu' : 'Collapse menu'} placement="right">
                        <IconButton aria-label={narrow ? 'Expand menu' : 'Collapse menu'} onClick={toggleCollapsed} size="small"
                            sx={{ color: 'var(--sidebar-text)', border: '1px solid var(--line)', borderRadius: '10px', '&:hover': { background: 'var(--sidebar-hover)', color: 'var(--ink)' } }}>
                            {narrow ? <ChevronRight fontSize="small" /> : <ChevronLeft fontSize="small" />}
                        </IconButton>
                    </Tooltip>
                )}
            </Box>

            {/* Main nav: scrolls, with the scrollbar hidden */}
            <Box sx={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', py: 2, scrollbarWidth: 'none', msOverflowStyle: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
                <List disablePadding>
                    {allNavItems.map((item) => navItem(item as any))}
                </List>

                {isAdmin && (
                    <Box sx={{ px: narrow ? 0 : 2, mt: 1, mb: 1 }}>
                        {narrow ? <Divider sx={{ borderColor: 'var(--line)', mx: 2, mb: 1 }} /> : (
                            <Typography sx={{ fontSize: '0.68rem', fontWeight: 500, letterSpacing: '0.06em', color: 'var(--text-muted)', textTransform: 'uppercase', mb: 1, px: 0.5 }}>
                                Campus tools
                            </Typography>
                        )}
                        <List disablePadding>
                            {[
                                { text: 'Venues', icon: <MeetingRoom />, path: '/admin/venues' },
                                { text: 'Badges & Certificates', icon: <CardMembership />, path: '/admin/certificates' },
                                { text: 'Documents', icon: <Folder />, path: '/admin/documents' },
                            ].map((item) => navItem(item, true))}
                        </List>
                    </Box>
                )}
            </Box>

            {/* Bottom */}
            <Box sx={{ py: 2, borderTop: '1px solid var(--line)' }}>
                <List disablePadding>
                    {(() => {
                        const row = (
                            <ListItem component="div" role="button" tabIndex={0} aria-label="Logout" onClick={signOut}
                                onKeyDown={(e) => { if (e.key === 'Enter') signOut(); }}
                                sx={{ mx: narrow ? 'auto' : 1.5, borderRadius: '12px', width: narrow ? 52 : 'calc(100% - 24px)', justifyContent: narrow ? 'center' : 'flex-start', cursor: 'pointer', px: narrow ? 0 : 1.5, py: 1.1, '&:hover': { backgroundColor: 'var(--crimson-50)' } }}>
                                <ListItemIcon sx={{ color: 'var(--coral-ink)', minWidth: narrow ? 0 : 38, justifyContent: 'center', '& .MuiSvgIcon-root': { fontSize: '1.2rem' } }}><Logout /></ListItemIcon>
                                {!narrow && <ListItemText primary="Logout" primaryTypographyProps={{ fontSize: '0.88rem', fontWeight: 500, color: 'var(--coral-ink)' }} />}
                            </ListItem>
                        );
                        return narrow ? <Tooltip title="Logout" placement="right" arrow>{row}</Tooltip> : row;
                    })()}
                </List>
            </Box>
        </Box>
        );
    };

    const themeToggle = (
        <Tooltip title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}>
            <IconButton aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDark(!isDark)}
                sx={{ color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: '10px', background: 'var(--bg-card)', '&:hover': { background: 'var(--bg-card-hover)' }, '& svg': { fontSize: '1.2rem', transition: 'transform .25s ease' }, '&:hover svg': { transform: 'rotate(20deg)' } }}>
                {isDark ? <LightMode /> : <DarkMode />}
            </IconButton>
        </Tooltip>
    );

    return (
        <Box sx={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-page)' }}>
            {/* Mobile Topbar */}
            {isMobile && (
                <AppBar position="fixed" elevation={0} sx={{
                    background: 'var(--topbar-bg)',
                    backdropFilter: 'blur(16px) saturate(140%)',
                    WebkitBackdropFilter: 'blur(16px) saturate(140%)',
                    borderBottom: '1px solid var(--line)',
                    color: 'var(--text-main)',
                }}>
                    <Toolbar sx={{ gap: 1 }}>
                        <IconButton onClick={() => setMobileOpen(true)} edge="start">
                            <MenuIcon sx={{ color: 'var(--ink)' }} />
                        </IconButton>
                        <Typography noWrap sx={{ fontWeight: 600, fontFamily: 'var(--font-display)', fontSize: '1.1rem', letterSpacing: '-0.02em', color: 'var(--ink)', flexGrow: 1, minWidth: 0 }}>
                            ClubConnect
                        </Typography>
                        <IconButton aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => setDark(!isDark)}>
                            {isDark ? <LightMode sx={{ color: 'var(--ink)' }} /> : <DarkMode sx={{ color: 'var(--ink)' }} />}
                        </IconButton>
                        <IconButton aria-label="Search" onClick={() => setMobileSearch((v) => !v)}>
                            <SearchIcon sx={{ color: 'var(--ink)' }} />
                        </IconButton>
                        <IconButton aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`} onClick={() => navigate('/notifications')}>
                            <MuiBadge badgeContent={unread} color="secondary" max={99}>
                                <NotificationsIcon sx={{ color: 'var(--ink)' }} />
                            </MuiBadge>
                        </IconButton>
                        <Avatar
                            src={user?.photoURL}
                            sx={{ width: 34, height: 34, bgcolor: 'var(--crimson-100)', color: 'var(--crimson-700)', fontWeight: 600, fontSize: '0.8rem' }}
                        >
                            {!user?.photoURL && user?.profile?.firstName?.[0]}
                        </Avatar>
                    </Toolbar>
                    {mobileSearch && (
                        <Box sx={{ px: 2, pb: 1.5 }}>
                            <GlobalSearch autoFocus onNavigate={() => setMobileSearch(false)} />
                        </Box>
                    )}
                </AppBar>
            )}

            {/* Sidebar Drawer */}
            <Box component="nav" sx={{ width: { md: drawerWidth }, flexShrink: { md: 0 }, transition: 'width .25s ease' }}>
                <Drawer
                    variant={isMobile ? 'temporary' : 'permanent'}
                    open={isMobile ? mobileOpen : true}
                    onClose={() => setMobileOpen(false)}
                    ModalProps={{ keepMounted: true }}
                    sx={{
                        '& .MuiDrawer-paper': {
                            width: isMobile ? DRAWER_WIDTH : drawerWidth,
                            boxSizing: 'border-box',
                            border: 'none',
                            background: isMobile ? 'var(--bg-dialog)' : 'transparent',
                            overflowX: 'hidden',
                            transition: 'width .25s ease',
                        },
                    }}
                >
                    {renderSidebar()}
                </Drawer>
            </Box>

            {/* Main Area */}
            <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                {/* Top Header (Desktop) */}
                {!isMobile && (
                    <Box sx={{
                        background: 'var(--topbar-bg)',
                        backdropFilter: 'blur(16px) saturate(140%)',
                        WebkitBackdropFilter: 'blur(16px) saturate(140%)',
                        borderBottom: '1px solid var(--line)',
                        px: 4, py: 1.5,
                        display: 'flex', alignItems: 'center', gap: 2,
                        position: 'sticky', top: 0, zIndex: 100,
                    }}>
                        {/* Search */}
                        <Box sx={{ flex: '0 1 360px' }}>
                            <GlobalSearch />
                        </Box>

                        <Box sx={{ flex: 1 }} />

                        {themeToggle}

                        {/* Notifications */}
                        <IconButton
                            aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
                            onClick={() => navigate('/notifications')}
                            sx={{ color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: '10px', background: isActive('/notifications') ? 'var(--sidebar-active-bg)' : 'var(--bg-card)', '&:hover': { background: 'var(--bg-card-hover)' }, '& svg': { fontSize: '1.2rem' } }}
                        >
                            <MuiBadge badgeContent={unread} color="secondary" max={99}>
                                <NotificationsIcon sx={{ animation: unread ? 'wiggle 0.6s ease 2' : 'none' }} />
                            </MuiBadge>
                        </IconButton>

                        <Divider orientation="vertical" flexItem sx={{ mx: 1 }} />

                        {/* User Info */}
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                            <Box sx={{ textAlign: 'right' }}>
                                <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)', lineHeight: 1.2 }}>
                                    {user?.profile?.firstName || ''} {user?.profile?.lastName || ''}
                                </Typography>
                                <Typography sx={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--accent-text)', background: 'var(--crimson-50)', boxShadow: 'inset 0 0 0 1px var(--crimson-100)', borderRadius: '999px', px: 1, display: 'inline-block' }}>
                                    {designation || (user?.role === 'ADMINISTRATOR' ? 'Administrator' : user?.role === 'CLUB_OFFICER' ? 'Club officer' : 'Student')}
                                </Typography>
                            </Box>
                            <Avatar
                                src={user?.photoURL || user?.profile?.photoUrl}
                                onClick={() => navigate('/profile')}
                                role="button"
                                aria-label="Open settings"
                                sx={{
                                    cursor: 'pointer',
                                    width: 36,
                                    height: 36,
                                    bgcolor: 'var(--crimson-100)', color: 'var(--crimson-700)',
                                    fontSize: '0.85rem', fontWeight: 600,
                                }}
                            >
                                {!(user?.photoURL || user?.profile?.photoUrl) && `${user?.profile?.firstName?.[0] || ''}${user?.profile?.lastName?.[0] || ''}`}
                            </Avatar>
                        </Box>
                    </Box>
                )}

                {/* Page Content */}
                <Box sx={{
                    flex: 1,
                    p: { xs: 2, sm: 3, md: 4 },
                    mt: { xs: '56px', md: 0 },
                    maxWidth: 1280,
                    animation: 'pop-in 0.35s ease both',
                    width: '100%',
                    mx: 'auto',
                }}>
                    {children}
                </Box>
                <GeminiAssistant />
            </Box>
        </Box>
    );
};
