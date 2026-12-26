import React, { useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, LinearProgress, Stack, Typography } from '@mui/material';
import { CheckCircle, ErrorOutline, NavigateBefore, NavigateNext } from '@mui/icons-material';
import { GradientButton } from '../shared/DesignSystem';
import { CampusForm } from '../../services/formsService';
import {
    Answer, Answers, FormItem, FormKey, answerProblem, answerText, collectAnswers, isRight, pagesFor, pointsOf, shuffled, tidyAnswer, usesBranching, usesSections,
} from '../../utils/formLogic';
import { FormBanner, FormTheme, Linked } from './FormBits';
import { QuestionInput } from './QuestionInput';

const sheet = { background: 'var(--bg-card-solid)', border: '1px solid var(--line)', borderRadius: '18px', boxShadow: 'var(--shadow-card)' };

/** One question with its number, text, picture and answer control. */
export const Question: React.FC<{
    item: FormItem; number?: number; value?: Answer; onChange?: (v: Answer | undefined) => void; problem?: string; seed?: string; uploadFolder?: string; children?: React.ReactNode;
}> = ({ item, number, value, onChange, problem, seed, uploadFolder, children }) => {
    const label = `q-${item.id}`;
    return (
        <Box id={`item-${item.id}`} className="keep-together" sx={{ scrollMarginTop: 90 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'baseline', mb: item.subtitle ? 0.25 : 1.25 }}>
                {number !== undefined && <Typography component="span" sx={{ fontWeight: 600, color: 'var(--accent-text)', flexShrink: 0 }}>{number}.</Typography>}
                <Typography id={label} component="div" sx={{ fontWeight: 600, minWidth: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    <Linked text={item.title || 'Question'} />{item.required && <Box component="span" aria-label="required" title="Required" sx={{ color: 'var(--danger)', ml: 0.5 }}>*</Box>}
                </Typography>
            </Box>
            {item.subtitle && <Typography component="div" sx={{ fontSize: '0.88rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', mb: 1.25 }}><Linked text={item.subtitle} /></Typography>}
            {item.imageUrl && <Box component="img" src={item.imageUrl} alt="" loading="lazy" sx={{ display: 'block', maxWidth: '100%', maxHeight: 340, borderRadius: '12px', mb: 1.5 }} />}
            <QuestionInput item={item} value={value} onChange={onChange} readOnly={!onChange} seed={seed} uploadFolder={uploadFolder} labelledBy={label} />
            {onChange && !item.required && value !== undefined && ['CHOICE', 'RATING', 'NPS', 'LIKERT', 'RANKING'].includes(item.type) && !item.multiple && (
                <Button size="small" onClick={() => onChange(undefined)} sx={{ display: 'flex', mt: 0.5, color: 'var(--text-muted)' }}>Clear answer</Button>
            )}
            {problem && <Typography role="alert" sx={{ mt: 1, fontSize: '0.88rem', fontWeight: 500, color: 'var(--danger)', display: 'flex', gap: 0.6, alignItems: 'center' }}><ErrorOutline fontSize="small" /> {problem}</Typography>}
            {children}
        </Box>
    );
};

interface FillProps {
    form: CampusForm;
    /** Decides the shuffled order for this person. */
    seed: string;
    initial?: Answers;
    submitLabel?: string;
    uploadFolder?: string;
    /** Every change, e.g. to keep a draft. */
    onAnswers?: (a: Answers) => void;
    onSubmit: (a: Answers) => Promise<void> | void;
}

/** Filling in a form: one page per section, following the branches, checking answers page by page. */
export const FormFill: React.FC<FillProps> = ({ form, seed, initial, submitLabel = 'Submit', uploadFolder, onAnswers, onSubmit }) => {
    const [answers, setAnswers] = useState<Answers>(initial || {});
    const [page, setPage] = useState(0);
    const [problems, setProblems] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const top = useRef<HTMLDivElement>(null);

    const items = useMemo(() => (form.shuffle && !usesSections(form.items) && !usesBranching(form.items)
        ? shuffled(form.items, seed + form.id, (i) => !!i.locked) : form.items), [form, seed]);
    const { pages, waiting } = useMemo(() => pagesFor(items, answers), [items, answers]);
    const at = Math.min(page, Math.max(0, pages.length - 1));
    const shown = pages[at] || { questions: [] };
    const last = at === pages.length - 1 && !waiting;
    const before = pages.slice(0, at).reduce((n, p) => n + p.questions.length, 0);

    const set = (item: FormItem, v: Answer | undefined) => {
        const next = { ...answers };
        if (v === undefined) delete next[item.id]; else next[item.id] = v;
        setAnswers(next);
        onAnswers?.(next);
        // Once a mistake is pointed out, the message follows the answer as it is corrected.
        if (problems[item.id]) setProblems((p) => ({ ...p, [item.id]: answerProblem(item, v) || '' }));
    };

    const show = (found: Record<string, string>) => {
        setProblems(found);
        const first = Object.keys(found)[0];
        if (first) setTimeout(() => document.getElementById(`item-${first}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    };
    const go = (n: number) => {
        setPage(n);
        setProblems({});
        setError('');
        setTimeout(() => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 20);
    };
    const next = () => {
        const found: Record<string, string> = {};
        shown.questions.forEach((q) => { const p = answerProblem(q, answers[q.id]); if (p) found[q.id] = p; });
        if (Object.keys(found).length) show(found); else if (at < pages.length - 1) go(at + 1);
    };
    const submit = async () => {
        const { problems: found } = collectAnswers(items, answers);
        const first = Object.keys(found)[0];
        if (first) {
            setPage(pages.findIndex((p) => p.questions.some((q) => q.id === first)));
            show(found);
            return;
        }
        setBusy(true);
        setError('');
        try {
            await onSubmit(answers);
        } catch (e: any) {
            console.error('Submitting failed:', e);
            setError(e?.message || 'Your answers could not be sent. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    const required = items.some((i) => i.required);
    return (
        <FormTheme theme={form.theme}>
            <Box ref={top} sx={{ ...sheet, scrollMarginTop: 80 }}>
                {at === 0 ? <FormBanner form={form} /> : (
                    <Box sx={{ background: 'var(--crimson)', color: '#fff', px: { xs: 2.5, sm: 3.5 }, py: 1.5, borderRadius: '18px 18px 0 0', fontWeight: 600 }}>{form.title}</Box>
                )}
                {form.showProgress && pages.length > 1 && (
                    <Box sx={{ px: { xs: 2.5, sm: 3.5 }, pt: 2 }}>
                        <LinearProgress variant="determinate" value={(at / pages.length) * 100} aria-label="Progress" />
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', mt: 0.5 }}>Page {at + 1}{waiting ? '' : ` of ${pages.length}`}</Typography>
                    </Box>
                )}
                <Stack spacing={4} sx={{ p: { xs: 2.5, sm: 3.5 } }}>
                    {required && at === 0 && <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}><Box component="span" sx={{ color: 'var(--danger)' }}>*</Box> Required</Typography>}
                    {shown.section && <SectionTitle section={shown.section} />}
                    {shown.questions.map((q, i) => (
                        <Question key={q.id} item={q} number={form.hideNumbers ? undefined : before + i + 1} value={answers[q.id]} onChange={(v) => set(q, v)}
                            problem={problems[q.id]} seed={seed} uploadFolder={uploadFolder}>
                            {form.kind === 'QUIZ' && pointsOf(q) > 0 && <Typography sx={{ mt: 1, fontSize: '0.78rem', color: 'var(--text-muted)' }}>{pointsOf(q)} {pointsOf(q) === 1 ? 'point' : 'points'}</Typography>}
                        </Question>
                    ))}
                    {error && <Alert severity="error">{error}</Alert>}
                    <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                        {at > 0 && <Button variant="outlined" startIcon={<NavigateBefore />} onClick={() => go(at - 1)} disabled={busy}>Back</Button>}
                        {last
                            ? <GradientButton onClick={submit} disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>{busy ? 'Sending…' : submitLabel}</GradientButton>
                            : <GradientButton onClick={next} endIcon={<NavigateNext />}>Next</GradientButton>}
                    </Box>
                </Stack>
            </Box>
        </FormTheme>
    );
};

const SectionTitle: React.FC<{ section: FormItem }> = ({ section }) => (
    <Box sx={{ borderLeft: '4px solid var(--crimson)', pl: 1.5 }}>
        <Typography component="h2" sx={{ fontWeight: 600, fontSize: '1.15rem' }}>{section.title || 'Section'}</Typography>
        {section.subtitle && <Typography component="div" sx={{ color: 'var(--text-secondary)', fontSize: '0.92rem', whiteSpace: 'pre-wrap' }}><Linked text={section.subtitle} /></Typography>}
        {section.imageUrl && <Box component="img" src={section.imageUrl} alt="" loading="lazy" sx={{ display: 'block', maxWidth: '100%', maxHeight: 340, borderRadius: '12px', mt: 1 }} />}
    </Box>
);

/** Somebody's answers in place, exactly as they gave them. With `quizKey`, right and wrong answers are marked. */
export const AnswersSheet: React.FC<{ form: CampusForm; answers: Answers; quizKey?: FormKey; children?: React.ReactNode }> = ({ form, answers, quizKey, children }) => {
    const { pages } = pagesFor(form.items, answers);
    let n = 0;
    return (
        <FormTheme theme={form.theme}>
            <Box sx={sheet}>
                <FormBanner form={{ ...form, description: '' }}>{children}</FormBanner>
                <Stack spacing={3.5} sx={{ p: { xs: 2.5, sm: 3.5 } }}>
                    {pages.map((p, i) => (
                        <React.Fragment key={p.section?.id || i}>
                            {p.section && <SectionTitle section={p.section} />}
                            {p.questions.map((q) => {
                                const given = tidyAnswer(q, answers[q.id]);
                                const marked = !!quizKey && pointsOf(q) > 0;
                                const right = marked && isRight(q, quizKey![q.id], given);
                                const answer = marked ? (q.type === 'CHOICE' ? answerText(q, { o: quizKey![q.id] || [] }) : (quizKey![q.id] || []).join(' or ')) : '';
                                return (
                                    <Question key={q.id} item={{ ...q, required: false }} number={form.hideNumbers ? undefined : ++n} value={given}>
                                        {marked && (
                                            <Typography component="div" sx={{ mt: 1, fontSize: '0.88rem', fontWeight: 500, display: 'flex', gap: 0.6, alignItems: 'center', color: right ? 'var(--success)' : 'var(--danger)' }}>
                                                {right ? <CheckCircle fontSize="small" /> : <ErrorOutline fontSize="small" />}
                                                <span>{right ? `Right: ${pointsOf(q)}/${pointsOf(q)}` : `Wrong: 0/${pointsOf(q)}`}{!right && answer ? `. Right answer: ${answer}` : ''}</span>
                                            </Typography>
                                        )}
                                    </Question>
                                );
                            })}
                        </React.Fragment>
                    ))}
                </Stack>
            </Box>
        </FormTheme>
    );
};
