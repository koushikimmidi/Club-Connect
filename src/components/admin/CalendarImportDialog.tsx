import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
    IconButton, LinearProgress, MenuItem, TextField, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { Close, UploadFile, EventAvailable } from '@mui/icons-material';
import { Club, Event as ClubEvent, EventType } from '../../types';
import { clubRepository } from '../../repositories/clubRepository';
import { parseCalendarPages, rowsToSessions } from '../../utils/calendarPdfParser';
import {
    CAMPUS_CLUB_ID, CAMPUS_CLUB_NAME, CalendarImportDraft, createCalendarEvents, draftProblem, duplicateKey,
    guessEventType, localDateTime, readPdfText,
} from '../../services/calendarImportService';

interface Props {
    open: boolean;
    onClose: () => void;
    /** Called after events were added, so the page can reload its list. */
    onImported: () => void;
    existingEvents: ClubEvent[];
}

type Step = 'pick' | 'reading' | 'review' | 'saving' | 'done';

const TYPE_LABELS: Record<EventType, string> = {
    [EventType.WORKSHOP]: 'Workshop',
    [EventType.HACKATHON]: 'Hackathon',
    [EventType.SEMINAR]: 'Seminar',
    [EventType.SOCIAL_GATHERING]: 'Social',
    [EventType.MEETING]: 'Meeting',
    [EventType.COMPETITION]: 'Competition',
};

const SLOT_LABEL = { MORNING: 'Morning', AFTERNOON: 'Afternoon', FULL_DAY: 'Full day' } as const;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Finds the app's club for a name printed in the PDF (full or clipped). */
function matchClub(label: string, clubs: Club[]): Club | null {
    const first = squash(label.split('/')[0] || '');
    if (first.length < 3) return null;
    return clubs.find((c) => squash(c.name) === first)
        || clubs.find((c) => first.length >= 4 && (squash(c.name).startsWith(first) || first.startsWith(squash(c.name))))
        || clubs.find((c) => first.length >= 5 && squash(c.name).includes(first))
        || null;
}

const weekday = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    return localDateTime(date, '12:00').toLocaleDateString(undefined, { weekday: 'short' });
};

export const CalendarImportDialog: React.FC<Props> = ({ open, onClose, onImported, existingEvents }) => {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const fileInput = useRef<HTMLInputElement>(null);
    const [step, setStep] = useState<Step>('pick');
    const [error, setError] = useState('');
    const [fileName, setFileName] = useState('');
    const [sourceTitle, setSourceTitle] = useState('');
    const [warnings, setWarnings] = useState<string[]>([]);
    const [rowCount, setRowCount] = useState(0);
    const [drafts, setDrafts] = useState<CalendarImportDraft[]>([]);
    const [clubs, setClubs] = useState<Club[]>([]);
    const [capacity, setCapacity] = useState(200);
    const [progress, setProgress] = useState({ done: 0, total: 0 });
    const [result, setResult] = useState<{ created: number; failed: { title: string; error: string }[] } | null>(null);
    const [dragOver, setDragOver] = useState(false);

    useEffect(() => {
        if (!open) return;
        setStep('pick'); setError(''); setDrafts([]); setResult(null); setWarnings([]); setFileName('');
        clubRepository.getAllClubs().then((cs) => setClubs(cs.sort((a, b) => a.name.localeCompare(b.name)))).catch(() => setClubs([]));
    }, [open]);

    const existingKeys = useMemo(() => new Set(existingEvents
        .filter((e) => e.status !== 'CANCELLED' && (e.startTime as any)?.toDate)
        .map((e) => duplicateKey(e.name, e.startTime.toDate()))), [existingEvents]);

    const isDuplicate = (d: CalendarImportDraft) => existingKeys.has(duplicateKey(d.title, localDateTime(d.date, '12:00')));
    const isPast = (d: CalendarImportDraft) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && localDateTime(d.date, d.end || '23:59').getTime() < Date.now();

    const readFile = async (file: File) => {
        setError(''); setFileName(file.name); setStep('reading');
        try {
            const pages = await readPdfText(file);
            const cal = parseCalendarPages(pages);
            const sessions = rowsToSessions(cal, clubs.map((c) => c.name));
            if (!sessions.length) {
                setError(cal.warnings[0] || 'No events were found in this PDF.');
                setStep('pick');
                return;
            }
            const list: CalendarImportDraft[] = sessions.map((s) => {
                // "Conducted by" is always the club as printed in the PDF; linking it to a ClubConnect
                // club (for the club page and members) happens automatically when the names match.
                const club = s.clubLabel ? matchClub(s.clubLabel, clubs) : null;
                const d: CalendarImportDraft = {
                    key: s.key,
                    include: true,
                    date: s.date,
                    start: s.start,
                    end: s.end,
                    title: s.title,
                    clubId: club ? club.clubId : CAMPUS_CLUB_ID,
                    clubName: s.clubLabel || CAMPUS_CLUB_NAME,
                    type: guessEventType(s.title),
                    tentative: s.tentative,
                    slotLabel: SLOT_LABEL[s.slot],
                    pdfClub: s.clubLabel,
                    clubCheck: s.clubGuessed,
                };
                return d;
            });
            // Tick only what can be added straight away: upcoming, not already there, nothing missing.
            setDrafts(list.map((d) => ({ ...d, include: !isPast(d) && !isDuplicate(d) && !draftProblem(d) })));
            setSourceTitle(cal.title);
            setWarnings(cal.warnings);
            setRowCount(cal.rows.length);
            setStep('review');
        } catch (e: any) {
            setError(e?.message || 'Could not read that PDF.');
            setStep('pick');
        }
    };

    const update = (key: string, patch: Partial<CalendarImportDraft>) =>
        setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

    /** Links every event whose PDF club is `pdfClub` to a ClubConnect club (the printed name stays). */
    const mapPdfClub = (pdfClub: string, clubId: string) =>
        setDrafts((ds) => ds.map((d) => (d.pdfClub === pdfClub ? { ...d, clubId } : d)));
    const pdfClubs = useMemo(() => {
        const names = new Map<string, { count: number; clubId: string }>();
        for (const d of drafts) {
            if (!d.pdfClub) continue;
            const cur = names.get(d.pdfClub);
            // Show the mapping only for names the importer couldn't match on its own.
            names.set(d.pdfClub, { count: (cur?.count || 0) + 1, clubId: cur ? (cur.clubId === d.clubId ? d.clubId : '') : d.clubId });
        }
        return [...names.entries()].filter(([, v]) => v.count > 0);
    }, [drafts]);
    const [showMapping, setShowMapping] = useState(true);
    const linkedCount = pdfClubs.filter(([, v]) => v.clubId && v.clubId !== CAMPUS_CLUB_ID).length;

    const selected = drafts.filter((d) => d.include);
    const selectedProblems = selected.filter((d) => draftProblem(d));
    const upcoming = drafts.filter((d) => !isPast(d) && !isDuplicate(d));

    const save = async () => {
        setStep('saving');
        setProgress({ done: 0, total: selected.length });
        const res = await createCalendarEvents(selected, { capacity, sourceTitle }, (done, total) => setProgress({ done, total }));
        setResult(res);
        setStep('done');
        if (res.created) onImported();
    };

    const busy = step === 'reading' || step === 'saving';

    const cellInput = { size: 'small' as const, fullWidth: true, sx: { '& .MuiInputBase-input': { fontSize: '0.85rem', py: 0.9 } } };

    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="lg" fullScreen={phone}>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pr: 7 }}>
                <EventAvailable sx={{ color: 'var(--accent-text)' }} />
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600, fontSize: '1.1rem', lineHeight: 1.3 }}>Import events calendar</Typography>
                    <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                        {step === 'review' ? `${fileName} · ${sourceTitle}` : 'Add a whole year of club events from a PDF'}
                    </Typography>
                </Box>
                <IconButton aria-label="Close" onClick={onClose} disabled={busy} sx={{ position: 'absolute', right: 12, top: 12 }}><Close /></IconButton>
            </DialogTitle>

            <DialogContent dividers sx={{ p: { xs: 1.5, sm: 2.5 } }}>
                {(step === 'pick' || step === 'reading') && (
                    <Box>
                        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                        <Box
                            role="button"
                            tabIndex={0}
                            aria-label="Choose a calendar PDF"
                            onClick={() => !busy && fileInput.current?.click()}
                            onKeyDown={(e) => { if (!busy && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fileInput.current?.click(); } }}
                            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                            onDragLeave={() => setDragOver(false)}
                            onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f && !busy) readFile(f); }}
                            sx={{
                                border: '1.5px dashed', borderColor: dragOver ? 'var(--crimson)' : 'var(--line-strong)', borderRadius: '16px',
                                background: dragOver ? 'var(--crimson-50)' : 'var(--bg-input)', p: { xs: 3, sm: 5 }, textAlign: 'center',
                                cursor: busy ? 'default' : 'pointer', transition: 'background .15s ease, border-color .15s ease',
                            }}
                        >
                            {step === 'reading' ? (
                                <>
                                    <CircularProgress size={32} sx={{ mb: 1.5 }} />
                                    <Typography sx={{ fontWeight: 500 }}>Reading {fileName}…</Typography>
                                </>
                            ) : (
                                <>
                                    <UploadFile sx={{ fontSize: 40, color: 'var(--accent-text)', mb: 1 }} />
                                    <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Drop the calendar PDF here, or click to choose it</Typography>
                                    <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.88rem', maxWidth: 520, mx: 'auto' }}>
                                        The PDF should have a table with a Date column, morning and afternoon sessions and the club.
                                        You'll check every event before anything is added.
                                    </Typography>
                                </>
                            )}
                        </Box>
                        <input ref={fileInput} type="file" accept="application/pdf,.pdf" hidden
                            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readFile(f); }} />
                    </Box>
                )}

                {step === 'review' && (
                    <Box>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mb: 2 }}>
                            <Typography sx={{ fontSize: '0.9rem', color: 'var(--text-secondary)', flex: '1 1 260px' }}>
                                Found <strong>{drafts.length}</strong> sessions on <strong>{rowCount}</strong> dates.
                                Past dates and events already in the calendar start unticked.
                            </Typography>
                            <Button size="small" variant="outlined" onClick={() => setDrafts((ds) => ds.map((d) => ({ ...d, include: !isPast(d) && !isDuplicate(d) })))}>
                                Tick upcoming ({upcoming.length})
                            </Button>
                            <Button size="small" variant="outlined" onClick={() => setDrafts((ds) => ds.map((d) => ({ ...d, include: true })))}>Tick all</Button>
                            <Button size="small" variant="text" onClick={() => setDrafts((ds) => ds.map((d) => ({ ...d, include: false })))}>Clear</Button>
                        </Box>

                        {warnings.map((w) => <Alert key={w} severity="warning" sx={{ mb: 1.5 }}>{w}</Alert>)}

                        {pdfClubs.length > 0 && (
                            <Box sx={{ border: '1px solid var(--line)', borderRadius: '14px', p: { xs: 1.5, sm: 2 }, mb: 2, background: 'var(--bg-card)' }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                    <Typography sx={{ fontWeight: 600, fontSize: '0.92rem', flex: 1, minWidth: 200 }}>
                                        Link the PDF's clubs to ClubConnect clubs{' '}
                                        <Typography component="span" sx={{ fontWeight: 400, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                                            · optional · {linkedCount} of {pdfClubs.length} linked
                                        </Typography>
                                    </Typography>
                                    <Button size="small" onClick={() => setShowMapping((v) => !v)}>{showMapping ? 'Hide' : 'Show'}</Button>
                                </Box>
                                {showMapping && (
                                    <>
                                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)', mb: 1.5, mt: 0.3 }}>
                                            Events always show the club exactly as printed in the PDF under "Conducted by". Linking a name to a
                                            ClubConnect club also puts the events on that club's page. Names that match are linked for you.
                                        </Typography>
                                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr' }, gap: 1.25 }}>
                                            {pdfClubs.map(([name, v]) => (
                                                <TextField key={name} select size="small" label={`${name} (${v.count})`} value={v.clubId || CAMPUS_CLUB_ID}
                                                    onChange={(e) => mapPdfClub(name, e.target.value)}
                                                    SelectProps={{ renderValue: (val) => (val === CAMPUS_CLUB_ID ? <span style={{ color: 'var(--text-muted)' }}>Not linked</span> : clubs.find((c) => c.clubId === val)?.name || '') }}
                                                    InputLabelProps={{ shrink: true }}>
                                                    <MenuItem value={CAMPUS_CLUB_ID}>Not linked</MenuItem>
                                                    {clubs.map((c) => <MenuItem key={c.clubId} value={c.clubId}>{c.name}</MenuItem>)}
                                                </TextField>
                                            ))}
                                        </Box>
                                    </>
                                )}
                            </Box>
                        )}

                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mb: 2 }}>
                            <TextField label="Seats per event" size="small" type="number" value={capacity} sx={{ width: 160 }}
                                onChange={(e) => setCapacity(Math.max(1, Math.min(10000, Number(e.target.value) || 1)))} inputProps={{ min: 1, max: 10000 }} />
                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)', flex: '1 1 260px' }}>
                                Venue and registration deadline are left as “to be decided”. Set them later from Events monitoring.
                            </Typography>
                        </Box>

                        <Box sx={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: '14px' }}>
                            <Box component="table" sx={{ width: '100%', minWidth: 900, borderCollapse: 'collapse', '& td, & th': { borderBottom: '1px solid var(--line)', p: 1, verticalAlign: 'top', textAlign: 'left' }, '& th': { fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-muted)', background: 'var(--bg-card)', position: 'sticky', top: 0 }, '& tr:last-of-type td': { borderBottom: 0 } }}>
                                <thead>
                                    <tr>
                                        <th style={{ width: 44 }} />
                                        <th style={{ width: 150 }}>Date</th>
                                        <th style={{ width: 190 }}>Time</th>
                                        <th>Event</th>
                                        <th style={{ width: 210 }}>Conducted by</th>
                                        <th style={{ width: 140 }}>Type</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {drafts.map((d) => {
                                        const problem = draftProblem(d);
                                        const past = isPast(d);
                                        const dup = isDuplicate(d);
                                        return (
                                            <Box component="tr" key={d.key} sx={{ opacity: d.include ? 1 : 0.62, transition: 'opacity .15s ease' }}>
                                                <td>
                                                    <Checkbox size="small" checked={d.include} onChange={(e) => update(d.key, { include: e.target.checked })}
                                                        inputProps={{ 'aria-label': `Include ${d.title}` }} />
                                                </td>
                                                <td>
                                                    <TextField {...cellInput} type="date" value={d.date} onChange={(e) => update(d.key, { date: e.target.value })} inputProps={{ 'aria-label': 'Date' }} />
                                                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--text-muted)', mt: 0.4 }}>{weekday(d.date)} · {d.slotLabel}</Typography>
                                                </td>
                                                <td>
                                                    <Box sx={{ display: 'flex', gap: 0.75 }}>
                                                        <TextField {...cellInput} type="time" value={d.start} onChange={(e) => update(d.key, { start: e.target.value })} inputProps={{ 'aria-label': 'Start time' }} />
                                                        <TextField {...cellInput} type="time" value={d.end} onChange={(e) => update(d.key, { end: e.target.value })} inputProps={{ 'aria-label': 'End time' }} />
                                                    </Box>
                                                </td>
                                                <td>
                                                    <TextField {...cellInput} value={d.title} onChange={(e) => update(d.key, { title: e.target.value })} inputProps={{ 'aria-label': 'Event name', maxLength: 120 }} />
                                                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.6 }}>
                                                        {d.tentative && <Chip size="small" label="Tentative" sx={{ height: 20, fontSize: '0.7rem', bgcolor: 'var(--crimson-50)', color: 'var(--sun-ink)' }} />}
                                                        {past && <Chip size="small" label="Date has passed" sx={{ height: 20, fontSize: '0.7rem' }} />}
                                                        {dup && <Chip size="small" label="Already in calendar" sx={{ height: 20, fontSize: '0.7rem' }} />}
                                                        {d.clubCheck && (
                                                            <Tooltip title="The PDF prints only one club for this date, so the same club was used for both sessions. Check it.">
                                                                <Chip size="small" label="Check club" sx={{ height: 20, fontSize: '0.7rem', bgcolor: 'rgba(176,122,18,0.12)', color: 'var(--warning)' }} />
                                                            </Tooltip>
                                                        )}
                                                        {problem && d.include && <Typography sx={{ fontSize: '0.74rem', color: 'var(--danger)' }}>● {problem}</Typography>}
                                                    </Box>
                                                </td>
                                                <td>
                                                    <TextField {...cellInput} value={d.clubName} onChange={(e) => update(d.key, { clubName: e.target.value })}
                                                        error={!d.clubName.trim() && d.include} inputProps={{ 'aria-label': 'Conducted by', maxLength: 80 }} />
                                                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--text-muted)', mt: 0.4 }}>
                                                        {d.clubId && d.clubId !== CAMPUS_CLUB_ID ? `Linked to ${clubs.find((c) => c.clubId === d.clubId)?.name || 'club'}` : 'Not linked to a ClubConnect club'}
                                                    </Typography>
                                                </td>
                                                <td>
                                                    <TextField {...cellInput} select value={d.type} onChange={(e) => update(d.key, { type: e.target.value as EventType })} inputProps={{ 'aria-label': 'Type' }}>
                                                        {Object.values(EventType).map((t) => <MenuItem key={t} value={t}>{TYPE_LABELS[t]}</MenuItem>)}
                                                    </TextField>
                                                </td>
                                            </Box>
                                        );
                                    })}
                                </tbody>
                            </Box>
                        </Box>
                    </Box>
                )}

                {step === 'saving' && (
                    <Box sx={{ py: 6, textAlign: 'center', maxWidth: 420, mx: 'auto' }}>
                        <Typography sx={{ fontWeight: 500, mb: 1.5 }}>Adding {progress.done} of {progress.total} events…</Typography>
                        <LinearProgress variant="determinate" value={progress.total ? (progress.done / progress.total) * 100 : 0} />
                    </Box>
                )}

                {step === 'done' && result && (
                    <Box sx={{ py: 3 }}>
                        {result.created > 0 && (
                            <Alert severity="success" sx={{ mb: 2 }}>
                                Added {result.created} event{result.created === 1 ? '' : 's'} to the calendar. Students can see them in Events now.
                            </Alert>
                        )}
                        {result.failed.length > 0 && (
                            <Alert severity="error">
                                {result.failed.length} couldn't be added:
                                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                                    {result.failed.slice(0, 10).map((f) => <li key={f.title + f.error}>{f.title}: {f.error}</li>)}
                                </Box>
                            </Alert>
                        )}
                    </Box>
                )}
            </DialogContent>

            <DialogActions sx={{ px: { xs: 1.5, sm: 2.5 }, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                {step === 'review' && (
                    <>
                        <Typography sx={{ mr: 'auto', fontSize: '0.85rem', color: selectedProblems.length ? 'var(--danger)' : 'var(--text-muted)' }}>
                            {selectedProblems.length
                                ? `${selectedProblems.length} ticked event${selectedProblems.length === 1 ? '' : 's'} need${selectedProblems.length === 1 ? 's' : ''} a fix`
                                : `${selected.length} selected`}
                        </Typography>
                        <Button onClick={() => setStep('pick')}>Choose another PDF</Button>
                        <Button variant="contained" onClick={save} disabled={!selected.length || selectedProblems.length > 0}>
                            Add {selected.length} event{selected.length === 1 ? '' : 's'}
                        </Button>
                    </>
                )}
                {(step === 'pick' || step === 'reading') && <Button onClick={onClose} disabled={busy}>Cancel</Button>}
                {step === 'done' && <Button variant="contained" onClick={onClose}>Done</Button>}
            </DialogActions>
        </Dialog>
    );
};
