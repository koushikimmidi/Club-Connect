import React, { useEffect, useMemo, useState } from 'react';
import { Box, Typography, IconButton, Tooltip, Chip } from '@mui/material';
import { Description, OpenInNew, PictureAsPdf, Image as ImageIcon, TableChart, Slideshow, Event as EventIcon } from '@mui/icons-material';
import { GlassCard } from '../shared/DesignSystem';
import { Club, ClubDocument } from '../../types';
import { clubDocumentService } from '../../services/clubDocumentService';
import { fileClick } from '../../services/uploadService';

import { PageLoader } from '../shared/PageLoader';
interface Props {
    club: Club;
    userId: string;
    canManage: boolean;
    canView: boolean;
    color: string;
}

const ms = (t: any) => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() : 0);
const formatSize = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
const iconFor = (type?: string) => {
    if (!type) return <Description />;
    if (type.includes('pdf')) return <PictureAsPdf />;
    if (type.startsWith('image/')) return <ImageIcon />;
    if (type.includes('sheet') || type.includes('excel')) return <TableChart />;
    if (type.includes('presentation') || type.includes('powerpoint')) return <Slideshow />;
    return <Description />;
};

/**
 * Club page → Documents: resources the club's officers shared after their events, grouped by event.
 * Every student can view them; officers upload from the Club Manager Portal → Documents.
 */
export const ClubDocumentsTab: React.FC<Props> = ({ club, canManage, color }) => {
    const [docs, setDocs] = useState<ClubDocument[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        clubDocumentService.getDocumentsByClub(club.clubId)
            .then((list) => { if (!cancelled) setDocs(list); })
            .catch((e) => console.error(e))
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [club.clubId]);

    // Newest event first; files with no event go last under "General".
    const groups = useMemo(() => {
        const m = new Map<string, { name: string; date: number; items: ClubDocument[] }>();
        docs.forEach((d) => {
            const k = d.eventId || '_general';
            if (!m.has(k)) m.set(k, { name: d.eventName || 'General club documents', date: d.eventId ? ms(d.eventDate) || ms(d.uploadedAt) : -1, items: [] });
            m.get(k)!.items.push(d);
        });
        const out = Array.from(m.values());
        out.forEach((g) => g.items.sort((a, b) => ms(b.uploadedAt) - ms(a.uploadedAt)));
        return out.sort((a, b) => b.date - a.date);
    }, [docs]);

    return (
        <GlassCard sx={{ p: { xs: 2.5, sm: 4 }, background: 'var(--bg-card)', borderRadius: '20px', border: '1px solid var(--border-light)' }}>
            <Typography variant="h5" sx={{ fontWeight: 850, mb: 1, display: 'flex', alignItems: 'center', gap: 1.5, fontSize: '1.3rem' }}>
                <Description sx={{ color }} /> Documents
            </Typography>
            <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.88rem', mb: 3 }}>
                Slides, notes and resources {club.name} shared from its events.
                {canManage && ' Officers: share new files from the Club Manager Portal → Documents.'}
            </Typography>

            {loading ? (
                <PageLoader inline minHeight={160} />
            ) : groups.length === 0 ? (
                <Box sx={{ p: 4, textAlign: 'center', bgcolor: 'var(--paper)', borderRadius: '12px', border: '1px dashed var(--border-light)' }}>
                    <Typography sx={{ color: 'var(--text-muted)' }}>No documents shared yet. Resources from this club's events will appear here.</Typography>
                </Box>
            ) : groups.map((g) => (
                <Box key={g.name + g.date} sx={{ mb: 3 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.2, flexWrap: 'wrap' }}>
                        <EventIcon sx={{ color, fontSize: 20 }} />
                        <Typography sx={{ fontWeight: 800 }}>{g.name}</Typography>
                        {g.date > 0 && <Chip size="small" label={new Date(g.date).toLocaleDateString([], { dateStyle: 'medium' })} sx={{ height: 22, fontWeight: 700 }} />}
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{g.items.length} file{g.items.length === 1 ? '' : 's'}</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {g.items.map((d) => (
                            <Box key={d.documentId} component="a" href={d.fileUrl} target="_blank" rel="noopener noreferrer" onClick={fileClick(d.fileUrl)}
                                sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, borderRadius: '12px', border: '1px solid var(--border-light)', textDecoration: 'none', color: 'inherit', '&:hover': { bgcolor: 'var(--paper)', borderColor: color } }}>
                                <Box sx={{ color, display: 'flex' }}>{iconFor(d.fileType)}</Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography noWrap sx={{ fontWeight: 700, fontSize: '0.92rem' }}>{d.title}</Typography>
                                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                        {d.note ? `${d.note} · ` : ''}{[d.fileName, formatSize(d.fileSize), new Date(ms(d.uploadedAt)).toLocaleDateString()].filter(Boolean).join(' · ')}
                                    </Typography>
                                </Box>
                                <Tooltip title="Open"><IconButton aria-label={`Open ${d.title}`} size="small" component="span"><OpenInNew fontSize="small" /></IconButton></Tooltip>
                            </Box>
                        ))}
                    </Box>
                </Box>
            ))}
        </GlassCard>
    );
};
