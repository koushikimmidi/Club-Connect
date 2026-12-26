import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Box, Button, Chip, CircularProgress, Stack, Typography } from '@mui/material';
import { ArrowBack, BarChart, CheckCircle, Edit, LockClock, LockOutlined, PrintOutlined, Replay, Timer, Visibility } from '@mui/icons-material';
import { useAuth } from '../../context/AuthContext';
import {
    CLOSED_TEXT, CampusForm, FormMeta, FormResponse, MAX_RESPONSES_EACH, Summary, THANKS_TEXT, fmtDuration, fmtWhen, getForm, getKey, getMyResponses, getStart,
    getSummary, startClock, submitResponse, useFormList, useNow,
} from '../../services/formsService';
import { Answers, FormKey, closedOn, fmtDay, formState, isClosed, pointsOf, scoreOf } from '../../utils/formLogic';
import { User } from '../../types';
import { GradientButton } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';
import { FormTheme, printPart } from './FormBits';
import { AnswersSheet, FormFill } from './FormFill';
import { FormResults } from './FormResults';

const MAX_WIDTH = 760;

// ─────────────── drafts: answers are kept on this device until they are sent (and wiped at sign-out) ───────────────

export const DRAFT_PREFIX = 'cc_form_draft_';
interface Draft { answers?: Answers; seconds?: number; behind?: number }
const draftKey = (formId: string, uid: string, what: string) => `${DRAFT_PREFIX}${uid}_${formId}_${what}`;
const readDraft = (key: string): Draft => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; } };
const writeDraft = (key: string, d: Draft | null) => {
    try { if (d) localStorage.setItem(key, JSON.stringify(d)); else localStorage.removeItem(key); } catch { /* storage full or blocked */ }
};

/** /forms/:formId for students and club managers. */
export const FormPage: React.FC = () => {
    const { formId = '' } = useParams();
    const { user, isAdmin } = useAuth();
    const { forms, failed } = useFormList();
    const now = useNow(2000);
    const meta = forms?.find((f) => f.id === formId);

    if (forms === null) return <PageLoader />;
    if (!meta) return <Message icon={<LockOutlined />} title={failed ? 'This form could not be loaded' : 'This form is not available'} text={failed ? 'Check your connection and reload the page.' : 'It may have been removed. Check the link, or look in Forms.'} />;
    const state = formState(meta, now);
    if (isAdmin) {
        return (
            <Message icon={<Visibility />} title={meta.title} text="You're signed in as an administrator. Students and club managers fill in this form here; you manage it in Admin → Forms.">
                <GradientButton {...({ component: Link, to: `/admin/forms/${formId}` } as any)}>Open in Admin → Forms</GradientButton>
            </Message>
        );
    }
    if (state === 'SCHEDULED') return <Message icon={<LockClock />} title={meta.title} text={`This form opens on ${fmtWhen(meta.startAt)}.`} />;
    // `key`: another form in the same tab starts from scratch.
    return <Loaded key={formId} meta={meta} closed={isClosed(state)} closedAt={closedOn(meta, now)} user={user!} />;
};

const Message: React.FC<{ icon: React.ReactNode; title: string; text: string; children?: React.ReactNode }> = ({ icon, title, text, children }) => (
    <Box sx={{ maxWidth: MAX_WIDTH, mx: 'auto' }}>
        <BackLink />
        <Box sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center', background: 'var(--bg-card)', border: '1px solid var(--line)', borderRadius: '18px', boxShadow: 'var(--shadow-card)' }}>
            <Box sx={{ width: 56, height: 56, mx: 'auto', mb: 1.5, borderRadius: '16px', display: 'grid', placeItems: 'center', background: 'var(--crimson-50)', color: 'var(--accent-text)', '& svg': { fontSize: 30 } }}>{icon}</Box>
            <Typography component="h1" sx={{ fontWeight: 600, fontSize: '1.35rem', overflowWrap: 'anywhere' }}>{title}</Typography>
            <Typography sx={{ color: 'var(--text-secondary)', mt: 0.75, whiteSpace: 'pre-wrap' }}>{text}</Typography>
            {children && <Box sx={{ mt: 2.5, display: 'flex', gap: 1.25, justifyContent: 'center', flexWrap: 'wrap' }}>{children}</Box>}
        </Box>
    </Box>
);

const BackLink: React.FC<{ onClick?: () => void }> = ({ onClick }) => (
    <Button size="small" startIcon={<ArrowBack />} sx={{ mb: 1.5 }} {...(onClick ? { onClick } : { component: Link, to: '/forms' })}>{onClick ? 'Back' : 'All forms'}</Button>
);

type View = { at: 'home' | 'everyone' } | { at: 'fill'; editing?: FormResponse } | { at: 'mine'; index: number };

const Loaded: React.FC<{ meta: FormMeta; closed: boolean; closedAt: number | null; user: User }> = ({ meta, closed, closedAt, user }) => {
    const navigate = useNavigate();
    const [form, setForm] = useState<CampusForm | null>(null);
    const [mine, setMine] = useState<FormResponse[] | null>(null);
    const [error, setError] = useState('');
    const [view, setView] = useState<View | null>(null);
    const [justSent, setJustSent] = useState(false);
    const wasFilling = useRef(false);

    // A new `rev` means the admin changed the form while it was open here: fetch the new version.
    useEffect(() => {
        let live = true;
        getForm(meta.id, meta.rev)
            .then((f) => { if (live) { if (f) setForm(f); else setError('This form was removed.'); } })
            .catch((e) => { console.error(e); if (live) setError('This form could not be loaded. Check your connection and reload the page.'); });
        return () => { live = false; };
    }, [meta.id, meta.rev]);
    useEffect(() => {
        getMyResponses(meta, user.userId).then(setMine)
            .catch((e) => { console.error(e); setError('Your answers could not be loaded. Check your connection and reload the page.'); });
    }, [meta.id, user.userId]);

    if (error && !form) return <Message icon={<LockOutlined />} title={meta.title} text={error} />;
    if (!form || !mine) return <PageLoader />;

    const answered = mine.length > 0;
    const shown: View = view || { at: answered || closed ? 'home' : 'fill' };
    if (shown.at === 'fill' && !closed) wasFilling.current = true;
    const everyone = meta.results !== 'NONE' && (closed || (answered && meta.kind !== 'QUIZ'));
    const isQuiz = form.kind === 'QUIZ' && form.items.some((i) => pointsOf(i) > 0);

    if (shown.at === 'fill' && !closed) {
        return (
            <Filling form={form} user={user} earlier={mine} editing={shown.editing} onBack={answered ? () => setView({ at: 'home' }) : undefined}
                onSent={(list) => { wasFilling.current = false; setMine(list); setJustSent(true); setView({ at: 'home' }); window.scrollTo({ top: 0 }); }} />
        );
    }
    if (shown.at === 'mine') return <Mine form={form} responses={mine} index={shown.index} marks={isQuiz && form.showMarks} onIndex={(index) => setView({ at: 'mine', index })} onBack={() => setView({ at: 'home' })} />;
    if (shown.at === 'everyone' && everyone) return <Everyone form={form} mine={mine} onBack={() => setView({ at: 'home' })} />;

    const last = mine[mine.length - 1];
    const again = !closed && !form.onePerPerson && mine.length < MAX_RESPONSES_EACH;
    const cutOff = closed && wasFilling.current && !justSent;
    return (
        <Message
            icon={closed && !justSent ? <LockOutlined /> : <CheckCircle />}
            title={justSent ? form.thankYou || THANKS_TEXT : closed ? 'This form has been closed' : 'You have answered this form'}
            text={[
                `${form.title}${justSent ? '' : closed ? `\n${meta.closedMessage || CLOSED_TEXT}` : ''}`,
                closed && closedAt ? `Closed on ${fmtWhen(closedAt)}.` : '',
                cutOff ? 'It closed while you were filling it in, so your answers were not sent.' : '',
                answered ? `${mine.length > 1 ? `You answered ${mine.length} times, last on` : 'You answered on'} ${fmtWhen(last.updatedAt)}.` : closed && !cutOff ? "You didn't answer this form." : '',
            ].filter(Boolean).join('\n')}
        >
            {answered && <Button variant="outlined" startIcon={<Visibility />} onClick={() => setView({ at: 'mine', index: mine.length - 1 })}>{isQuiz && form.showMarks ? 'See my result' : 'See my answers'}</Button>}
            {everyone && <Button variant="outlined" startIcon={<BarChart />} onClick={() => setView({ at: 'everyone' })}>See everyone’s responses</Button>}
            {answered && !closed && form.allowEdit && <Button variant="outlined" startIcon={<Edit />} onClick={() => setView({ at: 'fill', editing: last })}>Change my answers</Button>}
            {again && <Button variant="outlined" startIcon={<Replay />} onClick={() => { setJustSent(false); setView({ at: 'fill' }); }}>Submit another response</Button>}
            {justSent && <GradientButton onClick={() => navigate('/forms')}>Done</GradientButton>}
        </Message>
    );
};

// ─────────────── filling in ───────────────

const Filling: React.FC<{ form: CampusForm; user: User; earlier: FormResponse[]; editing?: FormResponse; onBack?: () => void; onSent: (all: FormResponse[]) => void }> = ({ form, user, earlier, editing, onBack, onSent }) => {
    const key = draftKey(form.id, user.userId, editing ? `edit_${editing.id}` : `new_${earlier.length}`);
    const [draft] = useState<Draft>(() => readDraft(key));
    const answers = useRef<Answers>(draft.answers || editing?.answers || {});
    const seconds = useRef(draft.seconds || 0);
    const [restored, setRestored] = useState(() => Object.keys(draft.answers || {}).length > 0);
    const [round, setRound] = useState(0);
    // For a time limit: when they pressed Start (server time) and how far this device's clock is behind.
    const [clock, setClock] = useState<{ at: number; behind: number } | null | undefined>(form.timeLimit ? undefined : null);
    const [problem, setProblem] = useState('');

    useEffect(() => {
        const t = setInterval(() => { if (!document.hidden) seconds.current += 1; }, 1000);
        return () => clearInterval(t);
    }, []);
    useEffect(() => {
        if (!form.timeLimit) return;
        getStart(form.id, user.userId).then((at) => setClock(at ? { at, behind: draft.behind || 0 } : null))
            .catch((e) => { console.error(e); setProblem('This form could not be loaded. Check your connection and reload the page.'); });
    }, [form.id, form.timeLimit, user.userId]);

    const keep = (a: Answers, behind = clock?.behind) => { answers.current = a; writeDraft(key, { answers: a, seconds: seconds.current, behind }); };
    const send = useCallback(async (a: Answers) => {
        const saved = await submitResponse(form, user, a, { seconds: seconds.current, editing, earlier });
        writeDraft(key, null);
        onSent(editing ? earlier.map((r) => (r.id === saved.id ? saved : r)) : [...earlier, saved]);
    }, [form, user, editing, earlier, key, onSent]);

    if (form.timeLimit && !editing) {
        if (problem) return <Message icon={<LockClock />} title={form.title} text={problem} />;
        if (clock === undefined) return <PageLoader />;
        if (clock === null) return <StartScreen form={form} user={user} onStart={(c) => { setClock(c); keep(answers.current, c.behind); }} />;
    }
    return (
        <Box sx={{ maxWidth: MAX_WIDTH, mx: 'auto' }}>
            <BackLink onClick={onBack} />
            {restored && (
                <Alert severity="info" onClose={() => setRestored(false)} sx={{ mb: 1.5 }}
                    action={<Button size="small" onClick={() => { keep(editing?.answers || {}); setRestored(false); setRound(round + 1); }}>Start again</Button>}>
                    We kept the answers you had already filled in on this device.
                </Alert>
            )}
            {clock && <Countdown form={form} clock={clock} onTimeUp={() => send(answers.current)} />}
            <FormFill key={round} form={form} seed={user.userId} initial={answers.current} uploadFolder={`forms/${form.id}/${user.userId}`} onAnswers={keep} onSubmit={send}
                submitLabel={editing ? 'Save my changes' : 'Submit'} />
        </Box>
    );
};

const StartScreen: React.FC<{ form: CampusForm; user: User; onStart: (c: { at: number; behind: number }) => void }> = ({ form, user, onStart }) => {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const start = async () => {
        setBusy(true);
        setError('');
        try {
            onStart(await startClock(form.id, user.userId));
        } catch (e) {
            console.error(e);
            setError('The form could not be started. Check your connection and try again.');
            setBusy(false);
        }
    };
    return (
        <Message icon={<Timer />} title={form.title}
            text={`${form.description ? `${form.description}\n\n` : ''}You have ${form.timeLimit} minute${form.timeLimit === 1 ? '' : 's'}. The clock starts when you press Start and keeps running if you leave the page. When the time is up, your answers are sent as they are.`}>
            <GradientButton onClick={start} disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <Timer />}>Start</GradientButton>
            {error && <Alert severity="error" sx={{ width: '100%' }}>{error}</Alert>}
        </Message>
    );
};

const Countdown: React.FC<{ form: CampusForm; clock: { at: number; behind: number }; onTimeUp: () => Promise<void> }> = ({ form, clock, onTimeUp }) => {
    const [now, setNow] = useState(Date.now);
    const [over, setOver] = useState('');
    const sent = useRef(false);
    const deadline = Math.min(clock.at + form.timeLimit * 60_000, form.endAt?.toMillis() || Infinity);
    const left = (deadline - (now + clock.behind)) / 1000;
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(t);
    }, []);
    useEffect(() => {
        if (left > 0 || sent.current) return;
        sent.current = true;
        setOver('Time is up. Sending your answers…');
        onTimeUp().catch((e) => { console.error(e); setOver(`Time is up. ${e?.message || 'Your answers could not be sent.'}`); });
    }, [left, onTimeUp]);
    return (
        <Box role="timer" aria-live={left < 60 ? 'polite' : 'off'} sx={{
            position: 'sticky', top: 76, zIndex: 5, mb: 1.5, px: 2, py: 1, borderRadius: '12px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1,
            background: 'var(--bg-card-solid)', border: '1px solid', borderColor: left < 60 ? 'var(--danger)' : 'var(--line-strong)', color: left < 60 ? 'var(--danger)' : 'var(--ink)', boxShadow: 'var(--shadow-card)',
        }}>
            <Timer fontSize="small" /> {over || `${fmtDuration(left)} left`}
        </Box>
    );
};

// ─────────────── looking back ───────────────

const Mine: React.FC<{ form: CampusForm; responses: FormResponse[]; index: number; marks: boolean; onIndex: (n: number) => void; onBack: () => void }> = ({ form, responses, index, marks, onIndex, onBack }) => {
    const [key, setKey] = useState<FormKey | null>(null);
    const [failed, setFailed] = useState(false);
    const sheet = useRef<HTMLDivElement>(null);
    useEffect(() => { if (marks) getKey(form.id).then(setKey).catch((e) => { console.error(e); setFailed(true); }); }, [form.id, marks]);
    const r = responses[index];
    const result = key ? scoreOf(form.items, key, r.answers) : null;
    if (marks && !key && !failed) return <PageLoader />;
    return (
        <Box sx={{ maxWidth: MAX_WIDTH, mx: 'auto' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                <BackLink onClick={onBack} />
                <Button size="small" startIcon={<PrintOutlined />} onClick={() => printPart(sheet.current, `${form.title} - my answers`)} sx={{ mb: 1.5 }}>Print or save as PDF</Button>
            </Box>
            {responses.length > 1 && (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
                    {responses.map((x, i) => <Chip key={x.id} label={`${i + 1}: ${fmtWhen(x.submittedAt)}`} color={i === index ? 'primary' : 'default'} onClick={() => onIndex(i)} />)}
                </Box>
            )}
            {failed && <Alert severity="warning" sx={{ mb: 1.5 }}>Your marks could not be loaded. Reload the page to try again.</Alert>}
            <Box ref={sheet}>
                <AnswersSheet form={form} answers={r.answers} quizKey={key || undefined}>
                    <Typography sx={{ mt: 1, fontSize: '0.88rem', opacity: 0.95 }}>{r.name} · {fmtWhen(r.updatedAt)}</Typography>
                    {result && <Typography sx={{ mt: 1, fontWeight: 600, fontSize: '1.15rem' }}>{result.score} out of {result.max} points</Typography>}
                </AnswersSheet>
            </Box>
        </Box>
    );
};

/** Totals of everyone's answers. Never shows who answered what. */
const Everyone: React.FC<{ form: CampusForm; mine: FormResponse[]; onBack: () => void }> = ({ form, mine, onBack }) => {
    const [data, setData] = useState<Summary | null>(null);
    const [error, setError] = useState('');
    const sheet = useRef<HTMLDivElement>(null);
    useEffect(() => { getSummary(form.id).then(setData).catch((e) => { console.error(e); setError(e?.message || 'The responses could not be loaded.'); }); }, [form.id]);
    if (error) return <Message icon={<BarChart />} title={form.title} text={error}><Button variant="outlined" onClick={onBack}>Back</Button></Message>;
    if (!data) return <PageLoader />;
    // Totals are counted every few minutes. If I answered since, add my own answers so I find them here.
    const newer = mine.filter((r) => r.submittedAt.toMillis() > data.at);
    const counts = { ...data.counts };
    newer.forEach((r) => r.tally.forEach((code) => { counts[code] = (counts[code] || 0) + 1; }));
    const total = data.total + newer.length;
    const dates = new Set(form.items.filter((i) => i.type === 'DATE').map((i) => i.id));
    return (
        <Box sx={{ maxWidth: MAX_WIDTH + 80, mx: 'auto' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                <BackLink onClick={onBack} />
                <Button size="small" startIcon={<PrintOutlined />} onClick={() => printPart(sheet.current, `${form.title} - responses`)} sx={{ mb: 1.5 }}>Print or save as PDF</Button>
            </Box>
            <Box ref={sheet}>
                <FormTheme theme={form.theme}>
                    <Stack spacing={0.5} sx={{ mb: 2 }}>
                        <Typography component="h1" sx={{ fontWeight: 600, fontSize: '1.4rem', overflowWrap: 'anywhere' }}>{form.title}</Typography>
                        <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                            {total.toLocaleString('en-IN')} {total === 1 ? 'response' : 'responses'} · counted {fmtWhen(newer.length ? newer[newer.length - 1].submittedAt : data.at)} · names are never shown
                        </Typography>
                    </Stack>
                    <FormResults items={form.items} counts={counts} total={total}
                        written={Object.fromEntries(Object.entries(data.texts).map(([id, list]) => [id, list.map((text) => ({ text: dates.has(id) ? fmtDay(text) : text }))]))}
                        writtenNote={form.results === 'FULL' ? undefined : 'Written answers and files are only shown to Student Affairs.'} />
                </FormTheme>
            </Box>
        </Box>
    );
};
