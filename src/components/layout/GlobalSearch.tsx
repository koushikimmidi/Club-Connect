import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, InputBase, Paper, Popper, ClickAwayListener, Typography } from '@mui/material';
import { Search as SearchIcon, Groups, Event as EventIcon } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { catalogService } from '../../services/catalogService';
import { Club, Event, EventStatus } from '../../types';

interface Result { kind: 'club' | 'event'; id: string; title: string; sub: string; path: string }

const toDate = (t: any): Date | null => {
    if (!t) return null;
    if (typeof t.toDate === 'function') return t.toDate();
    if (typeof t.seconds === 'number') return new Date(t.seconds * 1000);
    const d = new Date(t);
    return isNaN(d.getTime()) ? null : d;
};

/**
 * Header search over clubs and events. Uses the cached catalog (one shared read for the whole app,
 * see catalogService), so typing costs no extra Firestore reads.
 */
export const GlobalSearch: React.FC<{ autoFocus?: boolean; onNavigate?: () => void }> = ({ autoFocus, onNavigate }) => {
    const navigate = useNavigate();
    const anchor = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [q, setQ] = useState('');
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [clubs, setClubs] = useState<Club[]>([]);
    const [events, setEvents] = useState<Event[]>([]);
    const [loaded, setLoaded] = useState(false);

    const load = () => {
        if (loaded) return;
        setLoaded(true);
        catalogService.getCatalog().then((c) => { setClubs(c.clubs || []); setEvents(c.events || []); }).catch(() => setLoaded(false));
    };

    // "/" focuses the search from anywhere (except while typing in another field).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement)?.tagName;
            if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && !(e.target as HTMLElement)?.isContentEditable) {
                e.preventDefault();
                inputRef.current?.focus();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const results = useMemo<Result[]>(() => {
        const term = q.trim().toLowerCase();
        if (term.length < 2) return [];
        const clubName = new Map(clubs.map((c) => [c.clubId, c.name]));
        const clubHits = clubs
            .filter((c) => `${c.name} ${c.category || ''}`.toLowerCase().includes(term))
            .slice(0, 5)
            .map<Result>((c) => ({ kind: 'club', id: c.clubId, title: c.name, sub: c.category || 'Club', path: `/clubs/${c.clubId}` }));
        const now = Date.now();
        const eventHits = events
            .filter((e) => e.status !== EventStatus.CANCELLED && `${e.name} ${clubName.get(e.clubId) || ''}`.toLowerCase().includes(term))
            .sort((a, b) => {
                // upcoming first, soonest first; past events after
                const da = toDate(a.startTime)?.getTime() || 0;
                const dbt = toDate(b.startTime)?.getTime() || 0;
                const ua = da >= now, ub = dbt >= now;
                if (ua !== ub) return ua ? -1 : 1;
                return ua ? da - dbt : dbt - da;
            })
            .slice(0, 6)
            .map<Result>((e) => {
                const d = toDate(e.startTime);
                return {
                    kind: 'event', id: e.eventId, title: e.name,
                    sub: [clubName.get(e.clubId), d?.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })].filter(Boolean).join(' · '),
                    path: `/events/${e.eventId}`,
                };
            });
        return [...clubHits, ...eventHits];
    }, [q, clubs, events]);

    const go = (r: Result) => {
        setOpen(false);
        setQ('');
        inputRef.current?.blur();
        navigate(r.path);
        onNavigate?.();
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
        else if (e.key === 'Enter' && results[active]) { e.preventDefault(); go(results[active]); }
        else if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur(); }
    };

    return (
        <ClickAwayListener onClickAway={() => setOpen(false)}>
            <Box sx={{ width: '100%' }}>
                <Box ref={anchor} sx={{
                    display: 'flex', alignItems: 'center', gap: 1,
                    background: 'var(--bg-card)', borderRadius: '999px',
                    border: '1px solid var(--line-strong)', boxShadow: 'var(--pop-shadow-sm)',
                    '&:focus-within': { boxShadow: 'var(--shadow-card)' },
                    px: 2, py: 0.8,
                }}>
                    <SearchIcon sx={{ color: 'var(--text-muted)', fontSize: '1.1rem' }} />
                    <InputBase
                        inputRef={inputRef}
                        autoFocus={autoFocus}
                        placeholder="Search clubs and events…"
                        value={q}
                        onFocus={() => { load(); setOpen(true); }}
                        onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
                        onKeyDown={onKeyDown}
                        inputProps={{ 'aria-label': 'Search clubs and events' }}
                        sx={{ fontSize: '0.88rem', color: 'var(--text-secondary)', flex: 1 }}
                    />
                    <Box sx={{ display: { xs: 'none', md: 'block' }, fontSize: '0.7rem', fontWeight: 600, border: '1.5px solid var(--border-light)', borderRadius: '6px', px: 0.7, color: 'var(--text-dim)' }}>/</Box>
                </Box>
                <Popper open={open && q.trim().length >= 2} anchorEl={anchor.current} placement="bottom-start" style={{ zIndex: 1400, width: anchor.current?.offsetWidth ? Math.max(anchor.current.offsetWidth, 300) : 320 }}>
                    <Paper sx={{ mt: 1, background: 'var(--bg-dialog)', backdropFilter: 'none', border: '1px solid var(--line)', boxShadow: '0 18px 40px -18px rgba(20,10,14,0.45)', borderRadius: '14px', overflow: 'hidden', maxHeight: 420, overflowY: 'auto' }}>
                        {results.length === 0 ? (
                            <Typography sx={{ p: 2, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                {loaded && (clubs.length || events.length) ? `No clubs or events match "${q.trim()}".` : 'Loading…'}
                            </Typography>
                        ) : results.map((r, i) => (
                            <Box
                                key={`${r.kind}-${r.id}`}
                                onMouseEnter={() => setActive(i)}
                                onMouseDown={(e) => { e.preventDefault(); go(r); }}
                                sx={{
                                    display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.2, cursor: 'pointer',
                                    background: i === active ? 'var(--sun-soft)' : 'transparent',
                                    borderTop: i > 0 && results[i - 1].kind !== r.kind ? '2px solid var(--border-light)' : 'none',
                                }}
                            >
                                <Box sx={{
                                    width: 32, height: 32, borderRadius: '10px', border: '1px solid var(--line-strong)', flexShrink: 0,
                                    display: 'grid', placeItems: 'center',
                                    background: r.kind === 'club' ? 'var(--mint)' : 'var(--indigo)', color: r.kind === 'club' ? 'var(--ink)' : '#fff',
                                }}>
                                    {r.kind === 'club' ? <Groups sx={{ fontSize: 18 }} /> : <EventIcon sx={{ fontSize: 18 }} />}
                                </Box>
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--ink)' }}>{r.title}</Typography>
                                    <Typography noWrap sx={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{r.kind === 'club' ? 'Club' : 'Event'} · {r.sub}</Typography>
                                </Box>
                            </Box>
                        ))}
                    </Paper>
                </Popper>
            </Box>
        </ClickAwayListener>
    );
};
