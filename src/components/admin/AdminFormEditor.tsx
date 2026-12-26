import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Switch, Tab, Tabs, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ArrowBack, Computer, ContentCopy, Download, LockOutlined, NotificationsActive, PhoneIphone, Save, Send, Share, Visibility } from '@mui/icons-material';
import { QRCodeCanvas } from 'qrcode.react';
import { Timestamp } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { CLOSED_TEXT, CampusForm, SharedResults, THANKS_TEXT, formLink, getForm, getKey, logForm, notifyPhones, saveForm, useNow } from '../../services/formsService';
import { isWorkerConfigured } from '../../services/workerClient';
import { FormKey, formState, isClosed, publishProblems, usesBranching, usesSections } from '../../utils/formLogic';
import { GradientButton } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';
import { StateChip, timingText } from '../forms/FormBits';
import { FormFill } from '../forms/FormFill';
import { AdminFormQuestions, EditWarning } from './AdminFormQuestions';
import { AdminFormResponses } from './AdminFormResponses';

interface Work { form: CampusForm; key: FormKey }
/** Changes to a published form that were not saved yet, so opening another page doesn't lose them. */
const unsaved = new Map<string, Work & { expect: number }>();
const stamp = (f: CampusForm) => f.updatedAt.toMillis();
type Ask = 'publish' | 'close' | 'reopen' | 'share' | 'preview' | null;

export const AdminFormEditor: React.FC = () => {
    const { formId = '' } = useParams();
    return <Editor key={formId} formId={formId} />;
};

const Editor: React.FC<{ formId: string }> = ({ formId }) => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const tab = params.get('tab') || 'questions';
    const now = useNow();
    const [work, setWork] = useState<Work | null>(null);
    const [dirty, setDirty] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [ask, setAsk] = useState<Ask>(null);
    const [branching, setBranching] = useState(false);
    const latest = useRef<Work | null>(null);
    const expect = useRef(0);
    const changed = useRef(false);
    const queue = useRef<Promise<unknown>>(Promise.resolve());

    useEffect(() => {
        let live = true;
        (async () => {
            const kept = unsaved.get(formId);
            const form = kept?.form || await getForm(formId);
            if (!live) return;
            if (!form) { setError('This form does not exist any more.'); return; }
            const next = kept || { form, key: form.kind === 'QUIZ' ? await getKey(formId) : {} };
            if (!live) return;
            latest.current = { form: next.form, key: next.key };
            expect.current = kept?.expect || stamp(form);
            changed.current = !!kept;
            setDirty(!!kept);
            setBranching(usesBranching(form.items));
            setWork(latest.current);
        })().catch((e) => { console.error(e); if (live) setError('This form could not be loaded. Check your connection and reload the page.'); });
        return () => { live = false; };
    }, [formId]);

    /** Saves one after the other. Typing during a save stays, and is saved next. */
    const save = useCallback((patch: Partial<CampusForm> = {}): Promise<CampusForm> => {
        const run = queue.current.then(async () => {
            const sent = latest.current!;
            setSaving(true);
            try {
                const saved = await saveForm({ ...sent.form, ...patch }, sent.key, expect.current);
                expect.current = stamp(saved);
                const typedMeanwhile = latest.current !== sent;
                // What the save itself decides (state, dates, linked settings) wins; the typing stays.
                latest.current = typedMeanwhile
                    ? { ...latest.current!, form: { ...latest.current!.form, ...patch, updatedAt: saved.updatedAt } }
                    : { ...sent, form: saved };
                changed.current = typedMeanwhile;
                setDirty(typedMeanwhile);
                if (!typedMeanwhile) unsaved.delete(formId);
                setWork(latest.current);
                setError('');
                return saved;
            } catch (e: any) {
                console.error('Saving the form failed:', e);
                setError(e?.name === 'FirebaseError' ? 'Your changes are not saved yet. Check your connection and try again.' : e?.message || 'Your changes could not be saved.');
                throw e;
            } finally {
                setSaving(false);
            }
        });
        queue.current = run.catch(() => undefined);
        return run;
    }, [formId]);

    const change = (patch: Partial<CampusForm>, key?: FormKey) => {
        const next = { form: { ...latest.current!.form, ...patch }, key: key || latest.current!.key };
        latest.current = next;
        changed.current = true;
        setWork(next);
        setDirty(true);
    };

    const draft = work?.form.status === 'DRAFT';
    useEffect(() => { // drafts save themselves
        if (!dirty || !draft) return undefined;
        const t = setTimeout(() => { save().catch(() => undefined); }, 1200);
        return () => clearTimeout(t);
    }, [work, dirty, draft, save]);
    useEffect(() => () => { // leaving the page
        if (!changed.current || !latest.current) return;
        if (latest.current.form.status === 'DRAFT') save().catch(() => undefined);
        else unsaved.set(formId, { ...latest.current, expect: expect.current });
    }, [formId, save]);
    useEffect(() => {
        const warn = (e: BeforeUnloadEvent) => { if (changed.current) e.preventDefault(); };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, []);

    if (!work) return error ? <Alert severity="error" action={<Button onClick={() => navigate('/admin/forms')}>All forms</Button>}>{error}</Alert> : <PageLoader />;
    const { form, key } = work;
    const state = formState(form, now);
    const closed = isClosed(state);
    const problems = publishProblems(form, key, now);
    const discard = async () => {
        unsaved.delete(formId);
        changed.current = false;
        const fresh = await getForm(formId);
        if (!fresh) { navigate('/admin/forms'); return; }
        latest.current = { form: fresh, key: fresh.kind === 'QUIZ' ? await getKey(formId) : {} };
        expect.current = stamp(fresh);
        setBranching(usesBranching(fresh.items));
        setWork(latest.current);
        setDirty(false);
        setError('');
    };
    const saveNow = async () => {
        if (problems.some((p) => p.itemId || !p.text.startsWith('The end date has'))) { setAsk('publish'); return; }
        try { await save(); showToast('Changes saved. Everyone sees them now.', 'success'); } catch { /* shown above */ }
    };

    return (
        <Box sx={{ maxWidth: 940, mx: 'auto' }}>
            <Button size="small" component={Link} to="/admin/forms" startIcon={<ArrowBack />} sx={{ mb: 1 }}>All forms</Button>
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 600, fontSize: '1.45rem', overflowWrap: 'anywhere' }}>{form.title || 'Untitled'}</Typography>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                        <StateChip state={state} />
                        <Typography sx={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>{[timingText(form, now), saving ? 'Saving…' : dirty ? 'Not saved yet' : 'All changes saved'].filter(Boolean).join(' · ')}</Typography>
                    </Box>
                </Box>
                <Button startIcon={<Visibility />} onClick={() => setAsk('preview')}>Preview</Button>
                {!draft && <Button startIcon={<Share />} onClick={() => setAsk('share')}>Share</Button>}
                {!draft && dirty && <Button onClick={() => discard().catch(() => setError('The saved version could not be loaded.'))}>Undo changes</Button>}
                {!draft && dirty && <Button variant="outlined" startIcon={<Save />} disabled={saving} onClick={saveNow}>Save changes</Button>}
                {draft && <GradientButton startIcon={<Send />} onClick={() => setAsk('publish')}>Publish</GradientButton>}
                {!draft && !closed && <Button variant="contained" color="error" startIcon={<LockOutlined />} onClick={() => setAsk('close')}>Close form</Button>}
                {closed && <GradientButton onClick={() => setAsk('reopen')}>Reopen</GradientButton>}
            </Box>
            {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
            <Tabs value={tab} onChange={(_, v) => setParams({ tab: v }, { replace: true })} sx={{ mb: 2.5, borderBottom: '1px solid var(--line)' }}>
                <Tab value="questions" label="Questions" /><Tab value="settings" label="Settings" />{!draft && <Tab value="responses" label="Responses" />}
            </Tabs>
            {tab === 'settings' ? <Settings form={form} onChange={change} />
                : tab === 'responses' && !draft ? <AdminFormResponses form={form} quizKey={key} />
                    : <Stack spacing={2}>{!draft && <EditWarning />}<AdminFormQuestions form={form} quizKey={key} branching={branching} onBranching={setBranching} onChange={change} /></Stack>}

            {ask === 'preview' && <Preview form={form} onClose={() => setAsk(null)} />}
            {ask === 'share' && <ShareDialog form={form} open={state === 'OPEN'} uid={user!.userId} onClose={() => setAsk(null)} />}
            {(ask === 'publish' || ask === 'close' || ask === 'reopen') && (
                <StateDialog what={ask} form={form} problems={ask === 'close' ? [] : problems.filter((p) => ask !== 'reopen' || !p.text.startsWith('The end date has'))} uid={user!.userId} save={save} onClose={() => setAsk(null)}
                    onDone={(m) => { setAsk(ask === 'publish' ? 'share' : null); showToast(m, 'success'); }} />
            )}
        </Box>
    );
};

const Notify: React.FC<{ on: boolean; set: (v: boolean) => void }> = ({ on, set }) => (isWorkerConfigured()
    ? <FormControlLabel control={<Checkbox checked={on} onChange={(e) => set(e.target.checked)} />} label="Also send a phone notification to everyone who turned them on" /> : null);

const StateDialog: React.FC<{
    what: 'publish' | 'close' | 'reopen'; form: CampusForm; problems: { text: string }[]; uid: string; save: (p?: Partial<CampusForm>) => Promise<CampusForm>; onClose: () => void; onDone: (m: string) => void;
}> = ({ what, form, problems, uid, save, onClose, onDone }) => {
    const [message, setMessage] = useState(form.closedMessage);
    const [phones, setPhones] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const later = !!form.startAt && form.startAt.toMillis() > Date.now();
    const live = form.status !== 'DRAFT';
    const words = {
        publish: { title: live ? 'Fix this before saving' : 'Publish this form?', go: 'Publish', done: later ? 'Published. It opens at the start time.' : 'Published. Students and club managers can fill it in now.' },
        close: { title: 'Close this form?', go: 'Close form', done: 'The form is closed.' },
        reopen: { title: 'Reopen this form?', go: 'Reopen', done: 'The form is open again.' },
    }[what];
    const go = async () => {
        setBusy(true);
        setError('');
        try {
            const at = Timestamp.now();
            const patch: Partial<CampusForm> = what === 'close' ? { status: 'CLOSED', closedAt: at, closedMessage: message.trim() }
                : what === 'publish' ? { status: 'OPEN', publishedAt: at, closedAt: null }
                    : { status: 'OPEN', closedAt: null, ...(form.endAt && form.endAt.toMillis() <= at.toMillis() ? { endAt: null } : {}) };
            const saved = await save(patch);
            logForm(what === 'close' ? 'FORM_CLOSED' : what === 'publish' ? 'FORM_PUBLISHED' : 'FORM_REOPENED', saved, what === 'close' ? 'Closed the form' : what === 'publish' ? 'Published the form' : 'Reopened the form');
            let note = '';
            if (phones && !(later && what !== 'close')) await notifyPhones(saved, uid, what === 'close' ? 'closed' : 'open').catch((e) => { console.error(e); note = ' The phone notification could not be sent.'; });
            onDone(words.done + note);
        } catch (e: any) {
            setError(e?.name === 'FirebaseError' ? 'That did not work. Check your connection and try again.' : e?.message || 'That did not work. Please try again.');
            setBusy(false);
        }
    };
    return (
        <Dialog open onClose={() => !busy && onClose()} maxWidth="sm" fullWidth>
            <DialogTitle sx={{ fontWeight: 600 }}>{words.title}</DialogTitle>
            <DialogContent>
                {problems.length ? (
                    <Alert severity="warning"><Typography sx={{ fontWeight: 600 }}>A few things are missing:</Typography><Box component="ul" sx={{ m: 0, pl: 2.5 }}>{problems.map((p) => <li key={p.text}>{p.text}</li>)}</Box></Alert>
                ) : (
                    <Stack spacing={2}>
                        <Typography>{what === 'close'
                            ? 'Nobody can submit any more, also people who are filling it in right now. They see at once that it is closed. The responses you have stay.'
                            : what === 'publish' ? `Every student and club manager ${later ? 'will be able to fill it in from the start time' : 'can fill it in straight away'}. It appears in their Forms page and on their dashboard.`
                                : 'Students and club managers can submit again. If the end date has passed, it is removed.'}</Typography>
                        {what === 'close' && <TextField label="Message for students (optional)" placeholder={CLOSED_TEXT} value={message} onChange={(e) => setMessage(e.target.value)} multiline inputProps={{ maxLength: 500 }} InputLabelProps={{ shrink: true }} />}
                        {(what === 'close' || !later) && <Notify on={phones} set={setPhones} />}
                    </Stack>
                )}
                {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy}>{problems.length ? 'Back to the form' : 'Cancel'}</Button>
                {!problems.length && <Button variant="contained" color={what === 'close' ? 'error' : 'primary'} disabled={busy} onClick={go}>{busy ? 'One moment…' : words.go}</Button>}
            </DialogActions>
        </Dialog>
    );
};

const ShareDialog: React.FC<{ form: CampusForm; open: boolean; uid: string; onClose: () => void }> = ({ form, open, uid, onClose }) => {
    const link = formLink(form.id);
    const { showToast } = useToast();
    const [sending, setSending] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const saveQr = () => {
        const a = document.createElement('a');
        a.href = box.current!.querySelector('canvas')!.toDataURL('image/png');
        a.download = `${form.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'form'} QR.png`;
        a.click();
    };
    const copy = () => navigator.clipboard.writeText(link).then(() => showToast('Link copied.', 'success'), () => showToast('Copying was blocked. Select the link and copy it.', 'error'));
    const notify = async () => {
        setSending(true);
        try { await notifyPhones(form, uid, 'open'); showToast('Notification sent.', 'success'); } catch (e) { console.error(e); showToast('The notification could not be sent.', 'error'); setSending(false); }
    };
    return (
        <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
            <DialogTitle sx={{ fontWeight: 600 }}>Share this form</DialogTitle>
            <DialogContent>
                <Stack spacing={2} alignItems="center">
                    <Typography sx={{ color: 'var(--text-secondary)' }}>Every student and club manager already finds it under Forms. The link and the QR code open it directly, after signing in.</Typography>
                    <TextField fullWidth size="small" value={link} inputProps={{ readOnly: true, 'aria-label': 'Link to the form' }} onFocus={(e) => e.target.select()} />
                    <Box ref={box} sx={{ p: 1.5, background: '#fff', borderRadius: '12px', lineHeight: 0, '& canvas': { width: '180px !important', height: '180px !important' } }}><QRCodeCanvas value={link} size={720} /></Box>
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
                        <Button variant="outlined" startIcon={<ContentCopy />} onClick={copy}>Copy link</Button>
                        <Button variant="outlined" startIcon={<Download />} onClick={saveQr}>Save QR code</Button>
                        {open && isWorkerConfigured() && <Button variant="outlined" startIcon={<NotificationsActive />} disabled={sending} onClick={notify}>Notify phones</Button>}
                    </Box>
                </Stack>
            </DialogContent>
            <DialogActions><Button onClick={onClose}>Done</Button></DialogActions>
        </Dialog>
    );
};

const Preview: React.FC<{ form: CampusForm; onClose: () => void }> = ({ form, onClose }) => {
    const [size, setSize] = useState<'computer' | 'phone'>('computer');
    const [round, setRound] = useState(0);
    const [done, setDone] = useState(false);
    return (
        <Dialog open onClose={onClose} fullScreen>
            <DialogTitle sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap', fontWeight: 600 }}>
                Preview
                <ToggleButtonGroup size="small" exclusive value={size} onChange={(_, v) => v && setSize(v)}>
                    <ToggleButton value="computer"><Computer sx={{ mr: 0.5 }} /> Computer</ToggleButton><ToggleButton value="phone"><PhoneIphone sx={{ mr: 0.5 }} /> Phone</ToggleButton>
                </ToggleButtonGroup>
                <Box sx={{ flex: 1 }} /><Button onClick={onClose}>Close preview</Button>
            </DialogTitle>
            <DialogContent>
                <Box sx={{ maxWidth: size === 'phone' ? 390 : 760, mx: 'auto', py: 1 }}>
                    {done ? <Alert severity="success" action={<Button onClick={() => { setDone(false); setRound(round + 1); }}>Start again</Button>}>{form.thankYou || THANKS_TEXT} (Preview: nothing was saved.)</Alert>
                        : <FormFill key={round} form={{ ...form, title: form.title || 'Untitled' }} seed="preview" onSubmit={() => setDone(true)} />}
                </Box>
            </DialogContent>
        </Dialog>
    );
};

// ─────────────── settings ───────────────

const toLocal = (t: Timestamp | null) => { if (!t) return ''; const d = t.toDate(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const Settings: React.FC<{ form: CampusForm; onChange: (p: Partial<CampusForm>) => void }> = ({ form, onChange }) => {
    const quiz = form.kind === 'QUIZ';
    const timed = form.timeLimit > 0;
    const cantShuffle = usesSections(form.items) || usesBranching(form.items);
    const toggle = (label: string, on: boolean, set: (v: boolean) => void, note = '', disabled = false) => (
        <Box><FormControlLabel disabled={disabled} control={<Switch checked={on} onChange={(e) => set(e.target.checked)} />} label={label} />{note && <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', ml: 6 }}>{note}</Typography>}</Box>
    );
    const when = (label: string, value: Timestamp | null, set: (t: Timestamp | null) => void) => (
        <TextField type="datetime-local" label={label} value={toLocal(value)} InputLabelProps={{ shrink: true }} onChange={(e) => { const d = new Date(e.target.value); set(e.target.value && !Number.isNaN(d.getTime()) ? Timestamp.fromDate(d) : null); }} />
    );
    const group = (title: string, children: React.ReactNode) => (
        <Box sx={{ p: 2.5, background: 'var(--bg-card-solid)', border: '1px solid var(--line)', borderRadius: '16px' }}><Typography component="h2" sx={{ fontWeight: 600, mb: 1.5 }}>{title}</Typography><Stack spacing={1.75}>{children}</Stack></Box>
    );
    return (
        <Stack spacing={2}>
            {group('When people can answer', <>
                <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                    {when('Opens (empty = when published)', form.startAt, (startAt) => onChange({ startAt }))}
                    {when('Closes (empty = when you close it)', form.endAt, (endAt) => onChange({ endAt }))}
                </Box>
                <TextField type="number" label="Time limit in minutes (0 = none)" value={form.timeLimit} sx={{ maxWidth: 280 }} InputLabelProps={{ shrink: true }}
                    onChange={(e) => { const timeLimit = Math.min(1440, Math.max(0, Math.round(Number(e.target.value)) || 0)); onChange({ timeLimit, ...(timeLimit ? { onePerPerson: true, allowEdit: false } : {}) }); }} />
                <TextField label="Message when the form is closed" placeholder={CLOSED_TEXT} value={form.closedMessage} onChange={(e) => onChange({ closedMessage: e.target.value })} multiline inputProps={{ maxLength: 500 }} InputLabelProps={{ shrink: true }} />
            </>)}
            {group('Answers', <>
                {toggle('One response per person', form.onePerPerson, (onePerPerson) => onChange({ onePerPerson }), timed ? 'Always on with a time limit.' : 'Off: people can submit up to 20 times.', timed)}
                {toggle('People can change their answers while the form is open', form.allowEdit, (allowEdit) => onChange({ allowEdit }), quiz || timed ? 'Not possible for quizzes and forms with a time limit.' : '', quiz || timed)}
                {quiz && toggle('Show the score and the right answers after submitting', form.showMarks, (showMarks) => onChange({ showMarks }))}
                <TextField select label="What students and club managers see of everyone's responses" value={form.results} onChange={(e) => onChange({ results: e.target.value as SharedResults })}
                    helperText={`Names are never shown. ${quiz ? 'For a quiz, only after it is closed.' : 'They see it after submitting, or once the form is closed.'} Everyone can always see their own answers.`}>
                    <MenuItem value="SUMMARY">Totals and charts</MenuItem>
                    <MenuItem value="FULL">Totals, charts and written answers</MenuItem>
                    <MenuItem value="NONE">Nothing</MenuItem>
                </TextField>
            </>)}
            {group('How it looks', <>
                {toggle('Progress bar', form.showProgress, (showProgress) => onChange({ showProgress }), 'Shown when the form has more than one page.')}
                {toggle('Question numbers', !form.hideNumbers, (v) => onChange({ hideNumbers: !v }))}
                {toggle('Shuffle the questions', form.shuffle, (shuffle) => onChange({ shuffle }), cantShuffle ? 'Has no effect on forms with sections or branching.' : 'Each person gets their own order.')}
                <TextField label="Thank-you message" placeholder={THANKS_TEXT} value={form.thankYou} onChange={(e) => onChange({ thankYou: e.target.value })} multiline inputProps={{ maxLength: 500 }} InputLabelProps={{ shrink: true }} />
            </>)}
        </Stack>
    );
};
