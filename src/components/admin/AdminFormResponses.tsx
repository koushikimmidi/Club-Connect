/* Admin → Forms → Responses: totals, single responses with names, and the export. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from '@mui/material';
import { ChevronLeft, ChevronRight, DeleteOutline, Download, PersonOutline, PrintOutlined, Refresh } from '@mui/icons-material';
import { getDocs, getDocsFromCache, onSnapshot, query, where } from 'firebase/firestore';
import { CampusForm, FormResponse, countResponses, deleteResponse, fmtDuration, fmtWhen, refreshSummary, responsesOf, toResponse } from '../../services/formsService';
import { fileClick } from '../../services/uploadService';
import { ChoiceAnswer, FileAnswer, FormItem, FormKey, OTHER, answerText, countAnswers, isQuestion, isRight, pointsOf, scoreOf, sheetColumns, tallyOf } from '../../utils/formLogic';
import { downloadCsv } from '../../utils/exportUtils';
import { useToast } from '../../context/ToastContext';
import { PageLoader } from '../shared/PageLoader';
import { FormTheme, printPart } from '../forms/FormBits';
import { AnswersSheet } from '../forms/FormFill';
import { FormResults, WrittenAnswer } from '../forms/FormResults';

const ASK_ABOVE = 1000;

/** Responses already saved on this device are reused; only new ones are read from the database. */
function useResponses(formId: string) {
    const [all, setAll] = useState<FormResponse[] | null>(null);
    const [ask, setAsk] = useState<number | null>(null);
    const [error, setError] = useState('');
    const [agreed, setAgreed] = useState(false);
    const [round, setRound] = useState(0);
    useEffect(() => {
        let live = true;
        let stop = () => { /* not listening yet */ };
        const at = (r: FormResponse) => r.updatedAt?.toMillis?.() || 0;
        const newestOf = (m: Map<string, FormResponse>) => [...m.values()].reduce<FormResponse | null>((a, r) => (!a || at(r) > at(a) ? r : a), null);
        (async () => {
            const col = responsesOf(formId);
            const total = await countResponses(formId);
            const saved = round ? null : await getDocsFromCache(col).catch(() => null);
            const map = new Map((saved?.docs || []).map((d) => [d.id, toResponse(d)]));
            if (total - map.size > ASK_ABOVE && !agreed) { if (live) setAsk(total - map.size); return; }
            const newest = newestOf(map);
            (await getDocs(newest ? query(col, where('updatedAt', '>', newest.updatedAt)) : col)).docs.forEach((d) => map.set(d.id, toResponse(d)));
            if (map.size > total) { // some were deleted elsewhere
                map.clear();
                (await getDocs(col)).docs.forEach((d) => map.set(d.id, toResponse(d)));
            }
            if (!live) return;
            const show = () => setAll([...map.values()].sort((a, b) => b.submittedAt.toMillis() - a.submittedAt.toMillis()));
            show();
            const last = newestOf(map);
            stop = onSnapshot(last ? query(col, where('updatedAt', '>', last.updatedAt)) : col, (snap) => {
                const changes = snap.docChanges();
                changes.forEach((c) => (c.type === 'removed' ? map.delete(c.doc.id) : map.set(c.doc.id, toResponse(c.doc))));
                if (changes.length) show();
            }, (e) => console.error('Live responses stopped:', e));
        })().catch((e) => { console.error(e); if (live) setError('The responses could not be loaded. Check your connection and try again.'); });
        return () => { live = false; stop(); };
    }, [formId, agreed, round]);
    return {
        all, error, ask,
        load: () => { setAsk(null); setAgreed(true); },
        again: () => { setAll(null); setError(''); setRound((r) => r + 1); },
        drop: (id: string) => setAll((l) => l && l.filter((r) => r.id !== id)),
    };
}

export const AdminFormResponses: React.FC<{ form: CampusForm; quizKey: FormKey }> = ({ form, quizKey }) => {
    const { all, error, ask, load, again, drop } = useResponses(form.id);
    const [one, setOne] = useState<string | null>(null);
    const [who, setWho] = useState<{ item: FormItem; code: string; label: string } | null>(null);
    const sheet = useRef<HTMLDivElement>(null);
    const quiz = form.kind === 'QUIZ';
    const { showToast } = useToast();

    const sums = useMemo(() => {
        const list = all || [];
        const questions = form.items.filter(isQuestion);
        const written: Record<string, WrittenAnswer[]> = {};
        const rightCounts: Record<string, number> = {};
        questions.forEach((q) => {
            const put = (r: FormResponse, text: React.ReactNode) => { (written[q.id] ||= []).push({ text, by: r.name || r.email, responseId: r.id }); };
            if (quiz && pointsOf(q) > 0) rightCounts[q.id] = list.filter((r) => isRight(q, quizKey[q.id], r.answers[q.id])).length;
            list.forEach((r) => {
                const a = r.answers[q.id];
                if (a === undefined) return;
                if (q.type === 'TEXT' || q.type === 'DATE') put(r, answerText(q, a));
                else if (q.type === 'CHOICE' && (a as ChoiceAnswer).o.includes(OTHER) && (a as ChoiceAnswer).x) put(r, (a as ChoiceAnswer).x);
                else if (q.type === 'FILE') put(r, (a as FileAnswer[]).map((f) => <div key={f.url}><a href={f.url} target="_blank" rel="noopener noreferrer" onClick={fileClick(f.url, (m) => showToast(m, 'error'))}>{f.name}</a></div>));
            });
        });
        const scores = quiz ? list.map((r) => scoreOf(form.items, quizKey, r.answers)) : [];
        return {
            counts: countAnswers(form.items, list.map((r) => r.answers)), written, rightCounts,
            seconds: list.length ? list.reduce((n, r) => n + (r.seconds || 0), 0) / list.length : 0,
            score: scores.length ? `${(scores.reduce((n, s) => n + s.score, 0) / scores.length).toFixed(1)} / ${scores[0].max}` : '–',
        };
    }, [all, form.items, quiz, quizKey, showToast]);

    if (error) return <Alert severity="error" action={<Button onClick={again}>Try again</Button>}>{error}</Alert>;
    if (ask !== null) return <Alert severity="info" action={<Button onClick={load}>Load them</Button>}>There are {ask.toLocaleString('en-IN')} responses to load. Each one uses a database read, and the free plan allows 50,000 a day.</Alert>;
    if (!all) return <PageLoader inline minHeight={200} />;
    if (!all.length) return <Typography sx={{ textAlign: 'center', color: 'var(--text-muted)', py: 6 }}>No responses yet. They appear here as soon as people submit them.</Typography>;

    const exportAll = () => {
        const cols = sheetColumns(form.items);
        downloadCsv(`${form.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'form'} responses`,
            ['No.', 'Submitted', 'Last changed', 'Name', 'Email', 'College ID', 'Branch', 'Role', 'Time taken (seconds)', ...(quiz ? ['Score', 'Out of'] : []), ...cols.map((c) => c.title)],
            [...all].reverse().map((r, i) => {
                const s = quiz ? scoreOf(form.items, quizKey, r.answers) : null;
                return [i + 1, fmtWhen(r.submittedAt), fmtWhen(r.updatedAt), r.name, r.email, r.collegeId, r.branch, r.role === 'CLUB_OFFICER' ? 'Club manager' : 'Student', r.seconds, ...(s ? [s.score, s.max] : []), ...cols.map((c) => c.value(r.answers))];
            }));
    };
    const tiles: [string, string][] = [
        ['Responses', all.length.toLocaleString('en-IN')], ['Average time', fmtDuration(sums.seconds)], quiz ? ['Average score', sums.score] : ['Latest', fmtWhen(all[0].submittedAt)],
    ];
    if (one !== null) {
        return <Single form={form} quizKey={quizKey} all={all} id={one} onId={setOne} onBack={() => setOne(null)}
            onDelete={async (r) => { await deleteResponse(form.id, r); drop(r.id); refreshSummary(form.id); setOne(null); showToast('Response deleted.', 'success'); }} />;
    }
    const chosen = who ? all.filter((r) => tallyOf(who.item, r.answers[who.item.id]).includes(who.code)) : [];
    return (
        <Stack spacing={2}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 1.5 }}>
                {tiles.map(([label, value]) => (
                    <Box key={label} sx={{ p: 2, background: 'var(--bg-card)', border: '1px solid var(--line)', borderRadius: '14px' }}>
                        <Typography sx={{ fontSize: '1.35rem', fontWeight: 600 }}>{value}</Typography><Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{label}</Typography>
                    </Box>
                ))}
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" startIcon={<PersonOutline />} onClick={() => setOne(all[0].id)}>Individual responses</Button>
                <Button variant="outlined" startIcon={<Download />} onClick={exportAll}>Download for Excel</Button>
                <Button variant="outlined" startIcon={<PrintOutlined />} onClick={() => printPart(sheet.current, `${form.title} - responses`)}>Print or save as PDF</Button>
                <IconButton aria-label="Load all responses again" title="Load all responses again" onClick={again}><Refresh /></IconButton>
            </Box>
            <Box ref={sheet}>
                <FormTheme theme={form.theme}>
                    <FormResults items={form.items} counts={sums.counts} total={all.length} written={sums.written} quizKey={quiz ? quizKey : undefined} rightCounts={quiz ? sums.rightCounts : undefined}
                        onWho={(item, code, label) => setWho({ item, code, label })} onOpen={setOne} />
                </FormTheme>
            </Box>
            <Dialog open={!!who} onClose={() => setWho(null)} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ fontWeight: 600 }}>{who?.label}</DialogTitle>
                <DialogContent>
                    <Typography sx={{ color: 'var(--text-secondary)', mb: 1 }}>{chosen.length} {chosen.length === 1 ? 'person' : 'people'} answered this.</Typography>
                    {chosen.slice(0, 300).map((r) => <Button key={r.id} fullWidth sx={{ justifyContent: 'flex-start' }} onClick={() => { setWho(null); setOne(r.id); }}>{r.name || r.email}{r.collegeId ? ` · ${r.collegeId}` : ''}</Button>)}
                    {chosen.length > 300 && <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>The first 300 are shown. The Excel download has everyone.</Typography>}
                </DialogContent>
                <DialogActions><Button onClick={() => setWho(null)}>Close</Button></DialogActions>
            </Dialog>
        </Stack>
    );
};

const Single: React.FC<{ form: CampusForm; quizKey: FormKey; all: FormResponse[]; id: string; onId: (id: string) => void; onBack: () => void; onDelete: (r: FormResponse) => Promise<void> }> = ({ form, quizKey, all, id, onId, onBack, onDelete }) => {
    const [search, setSearch] = useState('');
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const sheet = useRef<HTMLDivElement>(null);
    const term = search.trim().toLowerCase();
    const hits = term ? all.filter((r) => `${r.name} ${r.email} ${r.collegeId}`.toLowerCase().includes(term)) : all;
    const at = Math.max(0, hits.findIndex((r) => r.id === id));
    const r = hits[at];
    const score = form.kind === 'QUIZ' && r ? scoreOf(form.items, quizKey, r.answers) : null;
    return (
        <Box sx={{ maxWidth: 820 }}>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 2 }}>
                <Button onClick={onBack}>Back to totals</Button>
                <TextField size="small" placeholder="Name, email or college ID" value={search} onChange={(e) => { setSearch(e.target.value); }} inputProps={{ 'aria-label': 'Search responses' }} sx={{ flex: '1 1 200px' }} />
                <IconButton aria-label="Previous response" disabled={at === 0} onClick={() => onId(hits[at - 1].id)}><ChevronLeft /></IconButton>
                <Typography sx={{ fontSize: '0.88rem' }}>{hits.length ? at + 1 : 0} of {hits.length}</Typography>
                <IconButton aria-label="Next response" disabled={at >= hits.length - 1} onClick={() => onId(hits[at + 1].id)}><ChevronRight /></IconButton>
            </Box>
            {!r ? <Typography sx={{ color: 'var(--text-muted)' }}>Nobody matches this search.</Typography> : (
                <>
                    <Box ref={sheet} key={r.id}>
                        <AnswersSheet form={form} answers={r.answers} quizKey={form.kind === 'QUIZ' ? quizKey : undefined}>
                            <Typography sx={{ mt: 1, fontWeight: 600 }}>{r.name || 'No name'}</Typography>
                            <Typography sx={{ fontSize: '0.88rem', overflowWrap: 'anywhere' }}>{[r.email, r.collegeId, r.branch, r.role === 'CLUB_OFFICER' ? 'Club manager' : 'Student'].filter(Boolean).join(' · ')}</Typography>
                            <Typography sx={{ fontSize: '0.88rem' }}>{fmtWhen(r.submittedAt)}{r.updatedAt.toMillis() > r.submittedAt.toMillis() ? `, changed ${fmtWhen(r.updatedAt)}` : ''} · took {fmtDuration(r.seconds || 0)}</Typography>
                            {score && <Typography sx={{ mt: 1, fontWeight: 600 }}>{score.score} out of {score.max} points</Typography>}
                        </AnswersSheet>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 1, mt: 2, flexWrap: 'wrap' }}>
                        <Button variant="outlined" startIcon={<PrintOutlined />} onClick={() => printPart(sheet.current, `${form.title} - ${r.name}`)}>Print or save as PDF</Button>
                        <Button color="error" startIcon={<DeleteOutline />} onClick={() => setSure(true)}>Delete this response</Button>
                    </Box>
                    <Dialog open={sure} onClose={() => !busy && setSure(false)} maxWidth="xs" fullWidth>
                        <DialogTitle sx={{ fontWeight: 600 }}>Delete this response?</DialogTitle>
                        <DialogContent><Typography>The answers of <strong>{r.name || r.email}</strong> will be deleted. This can't be undone. While the form is open, they can answer it again.</Typography>{error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}</DialogContent>
                        <DialogActions>
                            <Button onClick={() => setSure(false)} disabled={busy}>Cancel</Button>
                            <Button color="error" disabled={busy} onClick={async () => { setBusy(true); try { await onDelete(r); } catch (e) { console.error(e); setError('It could not be deleted. Please try again.'); setBusy(false); } }}>Delete</Button>
                        </DialogActions>
                    </Dialog>
                </>
            )}
        </Box>
    );
};
