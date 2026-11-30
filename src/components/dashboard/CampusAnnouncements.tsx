import React, { useEffect, useState } from 'react';
import { Alert, AlertTitle, Box } from '@mui/material';
import { Campaign } from '@mui/icons-material';
import { User } from '../../types';
import { Announcement, getMyAnnouncements } from '../../services/adminConsoleService';

const DISMISS_KEY = 'cc_dismissed_announcements';

/** Latest campus-wide announcements for this user (1 query, dismissible per device). */
export const CampusAnnouncements: React.FC<{ user: User }> = ({ user }) => {
    const [items, setItems] = useState<Announcement[]>([]);
    const [dismissed, setDismissed] = useState<string[]>(() => {
        try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]'); } catch { return []; }
    });

    useEffect(() => {
        getMyAnnouncements(user).then(setItems).catch((e) => console.error('Announcements failed:', e));
    }, [user.userId]);

    const dismiss = (id: string) => {
        const next = [...dismissed, id].slice(-50);
        setDismissed(next);
        try { localStorage.setItem(DISMISS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    };

    const visible = items.filter((a) => !dismissed.includes(a.id));
    if (visible.length === 0) return null;
    return (
        <Box sx={{ mb: 3, display: 'flex', flexDirection: 'column', gap: 1 }}>
            {visible.map((a) => (
                <Alert key={a.id} severity="info" icon={<Campaign />} onClose={() => dismiss(a.id)}>
                    <AlertTitle sx={{ fontWeight: 700 }}>{a.title}</AlertTitle>
                    <span style={{ whiteSpace: 'pre-wrap' }}>{a.body}</span>
                </Alert>
            ))}
        </Box>
    );
};
