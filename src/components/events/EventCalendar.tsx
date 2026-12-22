import React, { useMemo, useState } from 'react';
import { Box, Typography, IconButton, Button, Tooltip, Zoom, LinearProgress, useMediaQuery, useTheme } from '@mui/material';
import { ChevronLeft, ChevronRight, Schedule, LocationOn, ArrowForward, Groups, EventBusy, PlayArrow, Stop, OpenInNew, EventAvailable, Edit } from '@mui/icons-material';
import { Event, EventType } from '../../types';
import { useNavigate } from 'react-router-dom';
import { isVenueUnconfirmed, venueLabel } from '../../utils/eventUtils';
import { usePendingVenues } from '../../hooks/usePendingVenues';

interface EventCalendarProps {
    events: Event[];
    /** When given (admins), each event's card shows a pencil that opens the edit form. */
    onEdit?: (e: Event) => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** One colour per event type (fill + readable text), from the Campus Pop palette. */
const TYPE_COLORS: Record<string, { bg: string; fg: string; label: string }> = {
    [EventType.WORKSHOP]: { bg: '#A3133F', fg: '#fff', label: 'Workshop' },
    [EventType.HACKATHON]: { bg: '#E891A8', fg: 'var(--ink)', label: 'Hackathon' },
    [EventType.SEMINAR]: { bg: '#D3EADC', fg: 'var(--ink)', label: 'Seminar' },
    [EventType.SOCIAL_GATHERING]: { bg: '#F9DEE5', fg: 'var(--ink)', label: 'Social' },
    [EventType.MEETING]: { bg: '#F2BCCB', fg: 'var(--ink)', label: 'Meeting' },
    [EventType.COMPETITION]: { bg: '#B07A12', fg: 'var(--ink)', label: 'Competition' },
};
const colorFor = (t?: string) => TYPE_COLORS[t || ''] || { bg: 'var(--ink)', fg: '#fff', label: 'Event' };

const toDate = (t: any): Date => (t?.toDate ? t.toDate() : new Date(t));
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const sameDay = (a: Date, b: Date) => dayKey(a) === dayKey(b);
const timeOf = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const DAY = 86_400_000;
/** First and last calendar day an event covers (an end at exactly midnight belongs to the day before). */
const spanOf = (e: Event): { first: Date; last: Date } => {
    const start = toDate(e.startTime);
    const endRaw = e.endTime ? toDate(e.endTime) : start;
    const end = endRaw.getTime() > start.getTime() ? new Date(endRaw.getTime() - 1) : start;
    return { first: startOfDay(start), last: startOfDay(end) };
};
const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY);
const shortDate = (d: Date) => d.toLocaleDateString([], { day: 'numeric', month: 'short' });
type Bar = { e: Event; col: number; span: number; lane: number; startsHere: boolean; endsHere: boolean };

const fullDateTime = (d: Date) => d.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** Venue only once an admin approved it (or a venue that needed no booking); otherwise "Not yet decided". */
const confirmedVenue = (e: Event): string | null => (isVenueUnconfirmed(e) ? null : (e.location || '').trim() || null);

const relTime = (ms: number): string => {
    const abs = Math.abs(ms);
    const m = Math.round(abs / 60000), h = Math.round(abs / 3600000), d = Math.round(abs / 86400000);
    return m < 60 ? `${m} min` : h < 36 ? `${h} hr${h === 1 ? '' : 's'}` : `${d} day${d === 1 ? '' : 's'}`;
};
const gcalDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** The small interactive card shown when hovering an event in the calendar. */
const EventHoverCard: React.FC<{ e: Event; onOpen: () => void; onEdit?: (e: Event) => void }> = ({ e, onOpen, onEdit }) => {
    const c = colorFor(e.type);
    const start = toDate(e.startTime);
    const end = e.endTime ? toDate(e.endTime) : start;
    const deadline = e.registrationDeadline ? toDate(e.registrationDeadline) : null;
    const venue = confirmedVenue(e);
    const now = Date.now();
    const status = e.status === 'CANCELLED'
        ? { text: 'Cancelled', bg: '#6b7280' }
        : now < start.getTime() ? { text: `Starts in ${relTime(start.getTime() - now)}`, bg: 'var(--indigo)' }
        : now < end.getTime() ? { text: 'Happening now', bg: '#B42318' }
        : { text: `Ended ${relTime(now - end.getTime())} ago`, bg: '#6b7280' };
    const regOpen = now < (deadline ? deadline.getTime() : start.getTime()) && e.status !== 'CANCELLED';
    const cap = Number(e.capacity || 0), taken = Number(e.registeredCount || 0);
    const pct = cap > 0 ? Math.min(100, Math.round((taken / cap) * 100)) : 0;
    const gcal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.name)}&dates=${gcalDate(start)}/${gcalDate(end)}&details=${encodeURIComponent(`${(e.clubName || '').trim()} on ClubConnect`)}${venue ? `&location=${encodeURIComponent(venue)}` : ''}`;
    const row = (icon: React.ReactNode, label: string, value: string, muted = false) => (
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
            <Box sx={{ color: 'var(--text-muted)', display: 'flex', mt: '1px', '& svg': { fontSize: '1rem' } }}>{icon}</Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.64rem', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-muted)', lineHeight: 1.3 }}>{label}</Typography>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: muted ? 'var(--text-muted)' : 'var(--ink)', fontStyle: muted ? 'italic' : 'normal', lineHeight: 1.35 }}>{value}</Typography>
            </Box>
        </Box>
    );
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ background: c.bg, color: c.fg, px: 1.6, pt: 1.3, pb: 1.1, borderBottom: '1px solid var(--line-strong)' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                    <Typography sx={{ fontSize: '0.66rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'inherit', opacity: 0.85 }}>{c.label}</Typography>
                    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 0.5 }}>
                        <Box component="span" sx={{ fontSize: '0.66rem', fontWeight: 600, color: '#fff', background: status.bg, border: '1px solid var(--line-strong)', borderRadius: '999px', px: 0.9, py: 0.15, whiteSpace: 'nowrap' }}>{status.text}</Box>
                        {onEdit && (
                            <IconButton size="small" aria-label={`Edit ${e.name}`} title="Edit event details" onClick={() => onEdit(e)}
                                sx={{ width: 26, height: 26, color: 'inherit', background: 'rgba(255,255,255,0.22)', border: '1px solid rgba(255,255,255,0.45)', '&:hover': { background: 'rgba(255,255,255,0.38)' } }}>
                                <Edit sx={{ fontSize: '0.95rem' }} />
                            </IconButton>
                        )}
                    </Box>
                </Box>
                <Typography sx={{ fontWeight: 600, fontSize: '1.02rem', color: 'inherit', lineHeight: 1.25, mt: 0.4 }}>{e.name}</Typography>
            </Box>
            <Box sx={{ p: 1.6, display: 'flex', flexDirection: 'column', gap: 1 }}>
                {row(<Groups />, 'Conducted by', (e.clubName || '').trim() || 'Club')}
                {row(<PlayArrow />, 'Starts', fullDateTime(start))}
                {e.endTime && row(<Stop />, 'Ends', fullDateTime(end))}
                {row(<EventBusy />, 'Registration deadline', deadline ? `${fullDateTime(deadline)}${regOpen ? '' : ' (closed)'}` : e.scheduleSource === 'CALENDAR_PDF' && regOpen ? 'To be decided' : regOpen ? 'Open until the event starts' : 'Closed', !deadline)}
                {row(<LocationOn />, 'Venue', venue || 'Not yet decided', !venue)}
                {cap > 0 && (
                    <Box>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-muted)', mb: 0.4 }}>
                            <span>Seats</span><span>{taken} / {cap}{pct >= 100 ? ' · full' : ''}</span>
                        </Box>
                        <LinearProgress variant="determinate" value={pct} sx={{ height: 7, borderRadius: 999, background: 'var(--paper-deep, #eee)', '& .MuiLinearProgress-bar': { background: pct >= 90 ? '#B42318' : 'var(--indigo)', borderRadius: 999 } }} />
                    </Box>
                )}
                <Box sx={{ display: 'flex', gap: 0.8, mt: 0.4 }}>
                    <Button size="small" variant="contained" startIcon={<OpenInNew sx={{ fontSize: '0.9rem !important' }} />} onClick={onOpen}
                        sx={{ flex: 1, textTransform: 'none', fontWeight: 600, fontSize: '0.75rem', borderRadius: '10px', boxShadow: 'none', py: 0.5 }}>
                        Open event
                    </Button>
                    {now < end.getTime() && e.status !== 'CANCELLED' && (
                        <Button size="small" variant="outlined" component="a" href={gcal} target="_blank" rel="noopener noreferrer" startIcon={<EventAvailable sx={{ fontSize: '0.9rem !important' }} />}
                            sx={{ flex: 1, textTransform: 'none', fontWeight: 600, fontSize: '0.75rem', borderRadius: '10px', py: 0.5, whiteSpace: 'nowrap' }}>
                            Google Calendar
                        </Button>
                    )}
                </Box>
            </Box>
        </Box>
    );
};

const hoverCardSx = {
    tooltip: {
        sx: {
            background: 'var(--bg-dialog)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: '16px',
            boxShadow: '0 18px 40px -18px rgba(20,10,14,0.45)', p: 0, overflow: 'hidden', maxWidth: 290, width: 290,
        },
    },
    arrow: { sx: { color: 'var(--bg-dialog)', '&::before': { border: '1px solid var(--line)' } } },
};
const hoverProps = { arrow: true, enterDelay: 120, enterNextDelay: 80, leaveDelay: 120, TransitionComponent: Zoom, componentsProps: hoverCardSx } as const;

/** Month calendar: pick a day to see its events in the side panel (below on phones). */
export const EventCalendar: React.FC<EventCalendarProps> = ({ events, onEdit }) => {
    const navigate = useNavigate();
    usePendingVenues();
    const theme = useTheme();
    const compact = useMediaQuery(theme.breakpoints.down('sm'));
    const today = new Date();
    const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
    const [selected, setSelected] = useState<Date>(today);

    // Events grouped by every day they cover (a 3-day hackathon is listed on all 3 days)
    const byDay = useMemo(() => {
        const map = new Map<string, Event[]>();
        for (const e of events) {
            const { first, last } = spanOf(e);
            const n = Math.min(daysBetween(first, last), 60);
            for (let i = 0; i <= n; i++) {
                const k = dayKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
                if (!map.has(k)) map.set(k, []);
                map.get(k)!.push(e);
            }
        }
        map.forEach((list) => list.sort((a, b) => toDate(a.startTime).getTime() - toDate(b.startTime).getTime()));
        return map;
    }, [events]);

    // 6x7 grid starting on Monday
    const cells = useMemo(() => {
        const first = new Date(month.getFullYear(), month.getMonth(), 1);
        const offset = (first.getDay() + 6) % 7;
        const start = new Date(first);
        start.setDate(first.getDate() - offset);
        const weeks = Math.ceil((offset + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7);
        return Array.from({ length: weeks * 7 }, (_, i) => {
            const d = new Date(start);
            d.setDate(start.getDate() + i);
            return d;
        });
    }, [month]);

    const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
    const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    const monthCount = events.filter((e) => {
        const { first, last } = spanOf(e);
        return first <= monthEnd && last >= monthStart;
    }).length;

    // Week rows with event bars: each event is ONE bar from its first to its last day in that week.
    const MAX_LANES = 2;
    const weeks = useMemo(() => {
        const out: { days: Date[]; bars: Bar[]; hidden: number[] }[] = [];
        for (let w = 0; w < cells.length / 7; w++) {
            const days = cells.slice(w * 7, w * 7 + 7);
            const wStart = days[0], wEnd = days[6];
            const inWeek = events
                .map((e) => ({ e, ...spanOf(e) }))
                .filter((x) => x.first <= wEnd && x.last >= wStart)
                .sort((a, b) => a.first.getTime() - b.first.getTime()
                    || daysBetween(b.first, b.last) - daysBetween(a.first, a.last)
                    || toDate(a.e.startTime).getTime() - toDate(b.e.startTime).getTime());
            const laneEnds: number[] = [];
            const bars: Bar[] = [];
            const hidden = [0, 0, 0, 0, 0, 0, 0];
            for (const x of inWeek) {
                const col = Math.max(0, daysBetween(wStart, x.first));
                const endCol = Math.min(6, daysBetween(wStart, x.last));
                let lane = laneEnds.findIndex((end) => end < col);
                if (lane === -1) { lane = laneEnds.length; laneEnds.push(endCol); } else laneEnds[lane] = endCol;
                if (lane >= MAX_LANES) { for (let c = col; c <= endCol; c++) hidden[c]++; continue; }
                bars.push({ e: x.e, col, span: endCol - col + 1, lane, startsHere: x.first >= wStart, endsHere: x.last <= wEnd });
            }
            out.push({ days, bars, hidden });
        }
        return out;
    }, [cells, events]);
    const selectedEvents = byDay.get(dayKey(selected)) || [];
    const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
    const goToday = () => {
        setMonth(new Date(today.getFullYear(), today.getMonth(), 1));
        setSelected(today);
    };

    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 300px' }, gap: 2.5, alignItems: 'start' }}>
            {/* Month grid */}
            <Box sx={{ background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', boxShadow: 'var(--pop-shadow)', overflow: 'hidden' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 2, sm: 3 }, py: 2, borderBottom: '1px solid var(--line-strong)', background: 'var(--sun-soft)' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: { xs: '1.35rem', sm: '1.7rem' }, lineHeight: 1.1 }}>
                            {month.toLocaleString(undefined, { month: 'long' })}{' '}
                            <Box component="span" sx={{ color: 'var(--text-muted)', fontWeight: 600 }}>{month.getFullYear()}</Box>
                        </Typography>
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {monthCount === 0 ? 'No events this month' : `${monthCount} event${monthCount === 1 ? '' : 's'} this month`}
                        </Typography>
                    </Box>
                    <Button size="small" variant="outlined" onClick={goToday} sx={{ minWidth: 0, px: 1.5 }}>Today</Button>
                    <IconButton aria-label="Previous month" onClick={() => shift(-1)} sx={{ border: '1px solid var(--line-strong)', background: 'var(--bg-card)', width: 36, height: 36 }}>
                        <ChevronLeft />
                    </IconButton>
                    <IconButton aria-label="Next month" onClick={() => shift(1)} sx={{ border: '1px solid var(--line-strong)', background: 'var(--bg-card)', width: 36, height: 36 }}>
                        <ChevronRight />
                    </IconButton>
                </Box>

                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', borderBottom: '2px solid var(--border-light)' }}>
                    {WEEKDAYS.map((d, i) => (
                        <Typography key={d} sx={{ textAlign: 'center', py: 1, fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: i >= 5 ? 'var(--coral)' : 'var(--text-muted)' }}>
                            {compact ? d[0] : d}
                        </Typography>
                    ))}
                </Box>

                {weeks.map((week, w) => (
                    <Box key={w} sx={{ position: 'relative', borderBottom: w < weeks.length - 1 ? '1px solid var(--border-light)' : 'none' }}>
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
                            {week.days.map((d, i) => {
                                const inMonth = d.getMonth() === month.getMonth();
                                const isToday = sameDay(d, today);
                                const isSel = sameDay(d, selected);
                                const list = byDay.get(dayKey(d)) || [];
                                return (
                                    <Box
                                        key={i}
                                        role="button"
                                        tabIndex={0}
                                        aria-label={`${d.toDateString()}${list.length ? `, ${list.length} event${list.length > 1 ? 's' : ''}` : ''}`}
                                        onClick={() => setSelected(d)}
                                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(d); } }}
                                        sx={{
                                            minHeight: { xs: 54, sm: 104 },
                                            p: { xs: 0.5, sm: 0.8 },
                                            borderRight: i < 6 ? '1px solid var(--border-light)' : 'none',
                                            cursor: 'pointer',
                                            background: isSel ? 'var(--indigo-soft)' : inMonth ? 'var(--bg-card)' : 'var(--paper)',
                                            outline: isSel ? '2px solid var(--indigo)' : 'none',
                                            outlineOffset: -2,
                                            transition: 'background 0.15s ease',
                                            '&:hover': { background: isSel ? 'var(--indigo-soft)' : 'var(--sun-soft)' },
                                            display: 'flex', flexDirection: 'column',
                                        }}
                                    >
                                        <Box sx={{
                                            width: { xs: 24, sm: 28 }, height: { xs: 24, sm: 28 }, borderRadius: '50%',
                                            display: 'grid', placeItems: 'center', mx: { xs: 'auto', sm: 0 },
                                            fontSize: { xs: '0.78rem', sm: '0.85rem' }, fontWeight: isToday ? 800 : 600,
                                            color: !inMonth ? 'var(--text-dim)' : 'var(--ink)',
                                            background: isToday ? 'var(--sun)' : 'transparent',
                                            border: isToday ? '1px solid var(--line-strong)' : '2px solid transparent',
                                        }}>
                                            {d.getDate()}
                                        </Box>
                                        {compact && list.length > 0 && (
                                            <Box sx={{ display: 'flex', justifyContent: 'center', gap: 0.4, mt: 0.5 }}>
                                                {list.slice(0, 3).map((e) => (
                                                    <Box key={e.eventId} sx={{ width: 7, height: 7, borderRadius: '50%', background: colorFor(e.type).bg, border: '1px solid var(--line-strong)' }} />
                                                ))}
                                            </Box>
                                        )}
                                        {!compact && week.hidden[i] > 0 && (
                                            <Typography sx={{ mt: 'auto', fontSize: '0.66rem', fontWeight: 600, color: 'var(--text-muted)', pl: 0.3 }}>+{week.hidden[i]} more</Typography>
                                        )}
                                    </Box>
                                );
                            })}
                        </Box>
                        {!compact && week.bars.length > 0 && (
                            <Box sx={{ position: 'absolute', left: 0, right: 0, top: 40, display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gridAutoRows: '22px', rowGap: '4px', pointerEvents: 'none' }}>
                                {week.bars.map((b) => {
                                    const c = colorFor(b.e.type);
                                    const sp = spanOf(b.e);
                                    const multi = !sameDay(sp.first, sp.last);
                                    const label = b.startsHere ? `${timeOf(toDate(b.e.startTime))} ${b.e.name}` : `${b.e.name} (continued)`;
                                    return (
                                        <Tooltip key={`${b.e.eventId}-${w}`} title={<EventHoverCard e={b.e} onOpen={() => navigate(`/events/${b.e.eventId}`)} onEdit={onEdit} />} placement="top" {...hoverProps}>
                                        <Box
                                            role="link"
                                            tabIndex={0}
                                            onClick={() => navigate(`/events/${b.e.eventId}`)}
                                            onKeyDown={(ev) => { if (ev.key === 'Enter') navigate(`/events/${b.e.eventId}`); }}
                                            aria-label={multi ? `${b.e.name}: ${shortDate(sp.first)} to ${shortDate(sp.last)}` : b.e.name}
                                            sx={{
                                                gridColumn: `${b.col + 1} / span ${b.span}`, gridRow: b.lane + 1,
                                                ml: b.startsHere ? '6px' : 0, mr: b.endsHere ? '6px' : 0,
                                                pointerEvents: 'auto', cursor: 'pointer',
                                                background: c.bg, color: c.fg,
                                                borderStyle: 'solid', borderColor: 'var(--ink)',
                                                borderWidth: `1.5px ${b.endsHere ? 1.5 : 0}px 1.5px ${b.startsHere ? 1.5 : 0}px`,
                                                borderRadius: `${b.startsHere ? 6 : 0}px ${b.endsHere ? 6 : 0}px ${b.endsHere ? 6 : 0}px ${b.startsHere ? 6 : 0}px`,
                                                px: 0.7, fontSize: '0.68rem', fontWeight: 600, lineHeight: '19px',
                                                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                                opacity: b.e.status === 'CANCELLED' ? 0.5 : 1,
                                                transition: 'filter .15s ease', '&:hover': { filter: 'brightness(1.08)' },
                                            }}
                                        >
                                            {label}
                                        </Box>
                                        </Tooltip>
                                    );
                                })}
                            </Box>
                        )}
                    </Box>
                ))}
            </Box>

            {/* Selected day */}
            <Box sx={{ background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', boxShadow: 'var(--pop-shadow)', p: 2.5, position: { lg: 'sticky' }, top: { lg: 90 } }}>
                <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                    {sameDay(selected, today) ? 'Today' : selected.toLocaleDateString(undefined, { weekday: 'long' })}
                </Typography>
                <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.4rem', mb: 1.5 }}>
                    {selected.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}
                </Typography>
                {selectedEvents.length === 0 ? (
                    <Typography sx={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>No events on this day.</Typography>
                ) : (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.2 }}>
                        {selectedEvents.map((e) => {
                            const c = colorFor(e.type);
                            return (
                                <Tooltip key={e.eventId} title={<EventHoverCard e={e} onOpen={() => navigate(`/events/${e.eventId}`)} onEdit={onEdit} />} placement="left" {...hoverProps} enterDelay={300}>
                                <Box
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => navigate(`/events/${e.eventId}`)}
                                    onKeyDown={(ev) => { if (ev.key === 'Enter') navigate(`/events/${e.eventId}`); }}
                                    sx={{
                                        display: 'flex', gap: 1.2, p: 1.2, borderRadius: '12px', border: '1px solid var(--line-strong)', cursor: 'pointer',
                                        transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                                        '&:hover': { transform: 'translate(-1px,-1px)', boxShadow: 'var(--pop-shadow-sm)' },
                                    }}
                                >
                                    <Box sx={{ width: 6, borderRadius: 4, background: c.bg, border: '1px solid var(--line-strong)', flexShrink: 0 }} />
                                    <Box sx={{ minWidth: 0, flex: 1 }}>
                                        <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', lineHeight: 1.25 }}>{e.name}</Typography>
                                        {e.clubName && <Typography sx={{ fontSize: '0.75rem', color: 'var(--accent-text)', fontWeight: 600 }}>{e.clubName}</Typography>}
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.4, color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                                            <Schedule sx={{ fontSize: '0.9rem' }} />
                                            {(() => {
                                                const { first, last } = spanOf(e);
                                                if (sameDay(first, last)) return `${timeOf(toDate(e.startTime))}${e.endTime ? ` – ${timeOf(toDate(e.endTime))}` : ''}`;
                                                return `Day ${daysBetween(first, selected) + 1} of ${daysBetween(first, last) + 1} · ${shortDate(first)} ${timeOf(toDate(e.startTime))} – ${shortDate(last)}${e.endTime ? ` ${timeOf(toDate(e.endTime))}` : ''}`;
                                            })()}
                                        </Box>
                                        {venueLabel(e, '') && (
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                                                <LocationOn sx={{ fontSize: '0.9rem' }} /> {venueLabel(e)}
                                            </Box>
                                        )}
                                    </Box>
                                    <ArrowForward sx={{ fontSize: '1rem', alignSelf: 'center', color: 'var(--text-muted)' }} />
                                </Box>
                                </Tooltip>
                            );
                        })}
                    </Box>
                )}
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8, mt: 2.5, pt: 2, borderTop: '2px solid var(--border-light)' }}>
                    {Object.values(TYPE_COLORS).map((c) => (
                        <Box key={c.label} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            <Box sx={{ width: 10, height: 10, borderRadius: '3px', background: c.bg, border: '1px solid var(--line-strong)' }} />
                            {c.label}
                        </Box>
                    ))}
                </Box>
            </Box>
        </Box>
    );
};
