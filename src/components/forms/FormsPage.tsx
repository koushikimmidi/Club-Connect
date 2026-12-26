import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Alert, Box, Button, Chip, Stack, Tab, Tabs, Typography } from '@mui/material';
import { AssignmentOutlined, CheckCircle } from '@mui/icons-material';
import { useAuth } from '../../context/AuthContext';
import { FormMeta, haveAnswered, useFormList, useNow } from '../../services/formsService';
import { formState, isClosed } from '../../utils/formLogic';
import { GradientButton } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';
import { StateChip, themeColor, timingText } from './FormBits';

/** Which of these forms have I answered? undefined = still checking. */
export function useAnswered(forms: FormMeta[], uid?: string): Record<string, boolean> {
    const [done, setDone] = useState<Record<string, boolean>>({});
    const ids = forms.map((f) => f.id).join(' ');
    useEffect(() => {
        if (!uid || !ids) return undefined;
        let live = true;
        Promise.all(ids.split(' ').map(async (id) => [id, await haveAnswered(id, uid).catch(() => false)] as const))
            .then((all) => { if (live) setDone((d) => ({ ...d, ...Object.fromEntries(all) })); });
        return () => { live = false; };
    }, [ids, uid]);
    return done;
}

type View = 'todo' | 'done' | 'closed';
const SHOWN = 40;

/** Forms for students and club managers: what to fill in, what they answered, and what has closed. */
export const FormsPage: React.FC = () => {
    const { user, isAdmin } = useAuth();
    const { forms, failed } = useFormList();
    const now = useNow();
    const [view, setView] = useState<View>('todo');
    const all = (forms || []).slice(0, SHOWN);
    const running = all.filter((f) => !isClosed(formState(f, now)));
    const closed = all.filter((f) => isClosed(formState(f, now)));
    // Older forms are only checked when their tab is opened, to keep this page cheap.
    const started = running.filter((f) => formState(f, now) === 'OPEN');
    const answered = useAnswered(isAdmin ? [] : view === 'todo' ? started : [...started, ...closed], user?.userId);

    if (isAdmin) return <Navigate to="/admin/forms" replace />;
    const todo = running.filter((f) => !answered[f.id]);
    const done = all.filter((f) => answered[f.id]);
    const checking = forms === null || (view === 'todo' ? started : view === 'done' ? [...started, ...closed] : []).some((f) => answered[f.id] === undefined);
    const list = { todo, done, closed }[view];
    const empty = {
        todo: 'Nothing to fill in right now. New forms appear here as soon as they are published.',
        done: "You haven't answered any forms yet.",
        closed: 'No closed forms.',
    }[view];

    return (
        <Box>
            <Box sx={{ mb: 3 }}>
                <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <AssignmentOutlined sx={{ color: 'var(--accent-text)', fontSize: '2.3rem' }} /> Forms
                </Typography>
                <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>Surveys, sign-ups and quizzes from Student Affairs.</Typography>
            </Box>
            {failed && <Alert severity="error" sx={{ mb: 2 }}>Forms could not be loaded. Check your connection and reload the page.</Alert>}
            <Tabs value={view} onChange={(_, v) => setView(v)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 2.5, borderBottom: '1px solid var(--line)' }}>
                <Tab value="todo" label={checking || !todo.length ? 'To fill in' : `To fill in (${todo.length})`} />
                <Tab value="done" label="Answered" />
                <Tab value="closed" label={closed.length ? `Closed (${closed.length})` : 'Closed'} />
            </Tabs>
            {checking ? <PageLoader inline minHeight={180} /> : !list.length ? (
                <Typography sx={{ color: 'var(--text-muted)', py: 4, textAlign: 'center' }}>{empty}</Typography>
            ) : (
                <Stack spacing={1.5}>{list.map((f) => <FormCard key={f.id} form={f} now={now} answered={answered[f.id]} />)}</Stack>
            )}
        </Box>
    );
};

const FormCard: React.FC<{ form: FormMeta; now: number; answered?: boolean }> = ({ form, now, answered }) => {
    const state = formState(form, now);
    const open = state === 'OPEN';
    const shared = form.results !== 'NONE' && isClosed(state);
    const to = `/forms/${form.id}`;
    return (
        <Box sx={{ display: 'flex', background: 'var(--bg-card)', border: '1px solid var(--line)', borderRadius: '16px', overflow: 'hidden', boxShadow: 'var(--shadow-card)' }}>
            <Box sx={{ width: 6, flexShrink: 0, background: themeColor(form.theme) }} />
            <Box sx={{ flex: 1, minWidth: 0, p: 2, display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.25 }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '1.05rem', overflowWrap: 'anywhere' }}>{form.title}</Typography>
                        {!open && <StateChip state={state} />}
                        {form.kind === 'QUIZ' && <Chip size="small" label="Quiz" />}
                        {answered && <Chip size="small" icon={<CheckCircle />} label="Answered" sx={{ color: 'var(--mint-ink)', background: 'var(--mint-soft)', '& .MuiChip-icon': { color: 'inherit' } }} />}
                    </Box>
                    {form.description && <Typography sx={{ fontSize: '0.88rem', color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>{form.description}</Typography>}
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', mt: 0.5 }}>
                        {[`${form.questions} question${form.questions === 1 ? '' : 's'}`, form.timeLimit ? `${form.timeLimit} minute${form.timeLimit === 1 ? '' : 's'}` : '', timingText(form, now)].filter(Boolean).join(' · ')}
                    </Typography>
                    {isClosed(state) && form.closedMessage && <Typography sx={{ fontSize: '0.86rem', mt: 0.5 }}>{form.closedMessage}</Typography>}
                </Box>
                {open && !answered && <GradientButton {...({ component: Link, to } as any)}>Fill in</GradientButton>}
                {(answered || shared) && <Button variant="outlined" component={Link} to={to}>{answered ? 'See my answers' : 'See responses'}</Button>}
            </Box>
        </Box>
    );
};
