/* Everyone's answers, question by question. Admins also see who said what; students and club managers see totals only. */
import React, { useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { CheckCircle, StarRounded } from '@mui/icons-material';
import { Counts, FormItem, FormKey, OTHER, TYPE_LABEL, answeredCount, averageRating, isQuestion, npsResult, rankingResult } from '../../utils/formLogic';
import { Linked } from './FormBits';

export interface WrittenAnswer {
    text: React.ReactNode;
    /** Admins only. */
    by?: string;
    responseId?: string;
}

interface Props {
    items: FormItem[];
    counts: Counts;
    total: number;
    written: Record<string, WrittenAnswer[]>;
    /** Shown instead of written answers that are not shared. */
    writtenNote?: string;
    quizKey?: FormKey;
    /** How many got each quiz question right. */
    rightCounts?: Record<string, number>;
    /** Admins: who gave this answer? `code` as in the counts. */
    onWho?: (item: FormItem, code: string, label: string) => void;
    onOpen?: (responseId: string) => void;
    /** Admins: extra line per question. */
    footer?: (item: FormItem) => React.ReactNode;
}

const people = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'response' : 'responses'}`;
const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

export const FormResults: React.FC<Props> = (p) => {
    let number = 0;
    return (
        <Stack spacing={2}>
            {p.items.map((item) => {
                if (!isQuestion(item)) return <Typography key={item.id} component="h2" sx={{ fontWeight: 600, fontSize: '1.1rem', pt: 1.5 }}>{item.title || 'Section'}</Typography>;
                const answered = answeredCount(item, p.counts);
                return (
                    <Box key={item.id} className="keep-together" sx={{ p: { xs: 2, sm: 2.5 }, border: '1px solid var(--line)', borderRadius: '16px', background: 'var(--bg-card-solid)' }}>
                        <Typography component="h3" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}><Box component="span" sx={{ color: 'var(--accent-text)' }}>{++number}.</Box> <Linked text={item.title} /></Typography>
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)', mb: 1.75 }}>
                            {TYPE_LABEL[item.type]} · {people(answered)}{item.multiple ? ' · more than one answer possible' : ''}
                            {p.rightCounts?.[item.id] !== undefined && answered > 0 ? ` · ${share(p.rightCounts[item.id], answered)}% got it right` : ''}
                        </Typography>
                        <Body {...p} item={item} answered={answered} />
                        {p.footer?.(item)}
                    </Box>
                );
            })}
        </Stack>
    );
};

const Body: React.FC<Props & { item: FormItem; answered: number }> = (p) => {
    const { item, counts, answered, onWho, quizKey } = p;
    const n = (code: string) => counts[`${item.id}.${code}`] || 0;
    const bar = (code: string, label: string, right = false) => (
        <Bar key={code} label={label} n={n(code)} of={answered} right={right} onClick={onWho && n(code) ? () => onWho(item, `${item.id}.${code}`, label) : undefined} />
    );
    switch (item.type) {
        case 'CHOICE': return (
            <>
                <Stack spacing={0.5}>
                    {(item.options || []).map((o) => bar(o.id, o.text, !!quizKey?.[item.id]?.includes(o.id)))}
                    {item.other && bar(OTHER, 'Other')}
                </Stack>
                {item.other && <Written {...p} title="Under “Other” people wrote" />}
            </>
        );
        case 'RATING': {
            const avg = averageRating(item, counts);
            const levels = item.levels || 5;
            return (
                <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Box sx={{ textAlign: 'center', minWidth: 96 }}>
                        <Typography sx={{ fontSize: '2.1rem', fontWeight: 600, lineHeight: 1.1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5 }}>
                            {avg === null ? '–' : avg.toFixed(1)}<StarRounded sx={{ color: 'var(--accent-text)' }} />
                        </Typography>
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>average, out of {levels}</Typography>
                    </Box>
                    <Stack spacing={0.25} sx={{ flex: '1 1 260px' }}>{Array.from({ length: levels }, (_, i) => levels - i).map((v) => bar(String(v), String(v)))}</Stack>
                </Box>
            );
        }
        case 'NPS': return <Nps item={item} counts={counts} />;
        case 'RANKING': return (
            <Stack component="ol" spacing={0.75} sx={{ listStyle: 'none', p: 0, m: 0 }}>
                {rankingResult(item, counts).map((o, i) => (
                    <Box component="li" key={o.id} sx={{ display: 'flex', gap: 1.5, alignItems: 'baseline', px: 1.5, py: 0.9, border: '1px solid var(--line)', borderRadius: '10px' }}>
                        <Typography component="span" sx={{ fontWeight: 600, color: 'var(--accent-text)', width: 20 }}>{o.place === null ? '–' : i + 1}</Typography>
                        <Typography component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{o.text}</Typography>
                        <Typography component="span" sx={{ fontSize: '0.82rem', color: 'var(--text-secondary)', textAlign: 'right' }}>
                            {o.place === null ? 'No answers' : `Average place ${o.place.toFixed(1)} · first for ${o.first}`}
                        </Typography>
                    </Box>
                ))}
            </Stack>
        );
        case 'LIKERT': return <LikertTable {...p} n={n} />;
        default: return <Written {...p} />;
    }
};

const Bar: React.FC<{ label: string; n: number; of: number; right?: boolean; onClick?: () => void }> = ({ label, n, of, right, onClick }) => (
    <Box component={onClick ? 'button' : 'div'} {...(onClick ? { type: 'button', onClick, title: `See who answered "${label}"` } : { title: `${label}: ${people(n)}, ${share(n, of)}%` })}
        sx={{
            all: 'unset', boxSizing: 'border-box', width: '100%', display: 'grid', gridTemplateColumns: 'minmax(0, 34%) minmax(0, 1fr) 88px', columnGap: 1.5, alignItems: 'center', px: 0.75, py: 0.6, borderRadius: '8px',
            '&:hover': { background: 'var(--crimson-50)' }, ...(onClick ? { cursor: 'pointer', '&:focus-visible': { outline: '2px solid var(--crimson)' } } : {}),
            '@container (max-width: 520px)': { gridTemplateColumns: 'minmax(0, 1fr) auto', '& > :nth-of-type(2)': { gridRow: 2, gridColumn: '1 / -1', mt: 0.5 } },
        }}>
        <Typography component="span" sx={{ fontSize: '0.92rem', overflowWrap: 'anywhere', display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {right && <CheckCircle titleAccess="Right answer" sx={{ fontSize: 17, color: 'var(--success)' }} />}<span>{label}</span>
        </Typography>
        <Box component="span" sx={{ display: 'block', height: 12, borderRadius: '0 4px 4px 0', background: 'var(--crimson-50)' }}>
            <Box component="span" sx={{ display: 'block', height: '100%', borderRadius: '0 4px 4px 0', background: 'var(--crimson)', width: `${of ? (n / of) * 100 : 0}%`, minWidth: n ? 3 : 0 }} />
        </Box>
        <Typography component="span" sx={{ fontSize: '0.86rem', fontVariantNumeric: 'tabular-nums', textAlign: 'right', color: 'var(--text-secondary)' }}><strong>{n.toLocaleString('en-IN')}</strong> · {share(n, of)}%</Typography>
    </Box>
);

const Nps: React.FC<{ item: FormItem; counts: Counts }> = ({ item, counts }) => {
    const r = npsResult(item, counts);
    const all = r.promoters + r.passives + r.detractors;
    const parts = [
        { label: 'Promoters (9–10)', n: r.promoters, color: '#2A78D6' },
        { label: 'Passives (7–8)', n: r.passives, color: '#B9B7B0' },
        { label: 'Detractors (0–6)', n: r.detractors, color: '#E34948' },
    ];
    return (
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'center' }}>
            <Box sx={{ textAlign: 'center', minWidth: 96 }}>
                <Typography sx={{ fontSize: '2.1rem', fontWeight: 600, lineHeight: 1.1 }}>{r.score === null ? '–' : r.score > 0 ? `+${r.score}` : r.score}</Typography>
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>score, −100 to 100</Typography>
            </Box>
            <Box sx={{ flex: '1 1 260px' }}>
                <Box sx={{ display: 'flex', gap: '2px', height: 16, borderRadius: '4px', overflow: 'hidden', background: all ? 'none' : 'var(--crimson-50)' }}>
                    {parts.filter((x) => x.n).map((x) => <Box key={x.label} title={`${x.label}: ${people(x.n)}, ${share(x.n, all)}%`} sx={{ flex: x.n, background: x.color }} />)}
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2.5, rowGap: 0.5, mt: 1 }}>
                    {parts.map((x) => (
                        <Typography key={x.label} component="span" sx={{ fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                            <Box component="span" sx={{ width: 10, height: 10, borderRadius: '3px', background: x.color }} />{x.label}: <strong>{x.n}</strong> · {share(x.n, all)}%
                        </Typography>
                    ))}
                </Box>
            </Box>
        </Box>
    );
};

/** Darker = chosen by more people. The number is always written in the cell. */
const LikertTable: React.FC<Props & { item: FormItem; n: (code: string) => number }> = ({ item, n, onWho }) => (
    <Box sx={{ overflowX: 'auto' }}>
        <Box component="table" sx={{ borderCollapse: 'separate', borderSpacing: '2px', width: '100%', minWidth: 90 * ((item.columns?.length || 0) + 1.6), '& th': { fontSize: '0.78rem', fontWeight: 600, p: 0.75, color: 'var(--text-secondary)' } }}>
            <thead><tr><th />{(item.columns || []).map((c) => <th key={c.id} scope="col">{c.text}</th>)}</tr></thead>
            <tbody>
                {(item.statements || []).map((s) => {
                    const row = (item.columns || []).map((c) => n(`${s.id}.${c.id}`));
                    const all = row.reduce((a, b) => a + b, 0);
                    return (
                        <tr key={s.id}>
                            <Box component="th" scope="row" sx={{ textAlign: 'left', fontSize: '0.88rem !important', fontWeight: '500 !important', color: 'var(--text-main) !important', overflowWrap: 'anywhere', minWidth: 130 }}>{s.text}</Box>
                            {(item.columns || []).map((c, i) => (
                                <Box component="td" key={c.id} sx={{ position: 'relative', p: 0, textAlign: 'center', borderRadius: '6px', overflow: 'hidden' }}>
                                    <Box aria-hidden sx={{ position: 'absolute', inset: 0, background: 'var(--crimson)', opacity: 0.05 + 0.4 * (all ? row[i] / all : 0) }} />
                                    <Box component={onWho && row[i] ? 'button' : 'div'} {...(onWho && row[i] ? { type: 'button', onClick: () => onWho(item, `${item.id}.${s.id}.${c.id}`, `${s.text}: ${c.text}`), title: 'See who' } : {})}
                                        sx={{ all: 'unset', position: 'relative', display: 'block', width: '100%', py: 1, fontSize: '0.86rem', fontVariantNumeric: 'tabular-nums', ...(onWho && row[i] ? { cursor: 'pointer', '&:hover': { textDecoration: 'underline' } } : {}) }}>
                                        <strong>{share(row[i], all)}%</strong> <Box component="span" sx={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>({row[i]})</Box>
                                    </Box>
                                </Box>
                            ))}
                        </tr>
                    );
                })}
            </tbody>
        </Box>
    </Box>
);

const FIRST = 5;
const Written: React.FC<Props & { item: FormItem; title?: string }> = ({ item, written, writtenNote, onOpen, title }) => {
    const [all, setAll] = useState(false);
    const list = written[item.id] || [];
    if (!list.length) {
        if (title) return null;
        return <Typography sx={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{writtenNote || 'No answers yet.'}</Typography>;
    }
    return (
        <Box sx={{ mt: title ? 2 : 0 }}>
            {title && <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', mb: 0.75 }}>{title}</Typography>}
            <Stack spacing={0.75}>
                {(all ? list : list.slice(0, FIRST)).map((w, i) => (
                    <Box key={w.responseId || i} sx={{ px: 1.5, py: 1, borderRadius: '10px', background: 'var(--crimson-50)' }}>
                        <Typography component="div" sx={{ fontSize: '0.92rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{w.text}</Typography>
                        {w.by && (onOpen && w.responseId
                            ? <Box component="button" type="button" onClick={() => onOpen(w.responseId!)} sx={{ all: 'unset', cursor: 'pointer', fontSize: '0.78rem', color: 'var(--accent-text)', '&:hover': { textDecoration: 'underline' }, '&:focus-visible': { outline: '2px solid var(--crimson)' } }}>{w.by}</Box>
                            : <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{w.by}</Typography>)}
                    </Box>
                ))}
            </Stack>
            {list.length > FIRST && <Button size="small" className="no-print" onClick={() => setAll(!all)} sx={{ mt: 0.75 }}>{all ? 'Show fewer' : `Show all ${list.length.toLocaleString('en-IN')}`}</Button>}
        </Box>
    );
};
