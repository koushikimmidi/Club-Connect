/* The answer control of every question type: used to fill in a form, to preview it, and (read-only) to show someone's answers. */
import React, { useMemo, useRef, useState } from 'react';
import { Box, Button, Checkbox, IconButton, LinearProgress, MenuItem, Radio, Rating, Stack, TextField, Typography } from '@mui/material';
import {
    ArrowDownward, ArrowUpward, AttachFile, Check, Close, Favorite, FavoriteBorder, SentimentSatisfiedAlt, SentimentSatisfiedAltOutlined, Star, StarBorder,
    ThumbUp, ThumbUpOutlined, UploadFile,
} from '@mui/icons-material';
import { fileClick, uploadDocument, uploadImage } from '../../services/uploadService';
import { fmtSize } from '../admin/AdminDocItems';
import { Answer, ChoiceAnswer, FILE_KINDS, FileAnswer, FormItem, FormOption, MAX_TEXT, OTHER, RatingSymbol, ruleText, shuffled } from '../../utils/formLogic';

interface Props {
    item: FormItem;
    value?: Answer;
    onChange?: (value: Answer | undefined) => void;
    readOnly?: boolean;
    /** Keeps shuffled options in the same order for one person. */
    seed?: string;
    /** Where uploaded files go; without it (preview) nothing is uploaded. */
    uploadFolder?: string;
    /** Id of the element holding the question's text, for screen readers. */
    labelledBy?: string;
}

const row = (on: boolean, readOnly?: boolean) => ({
    display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, minHeight: 44, borderRadius: '12px', cursor: readOnly ? 'default' : 'pointer',
    border: '1px solid', borderColor: on ? 'var(--accent-text)' : 'var(--line-strong)', background: on ? 'var(--crimson-50)' : 'transparent',
    transition: 'background .12s ease, border-color .12s ease',
    ...(readOnly ? {} : { '&:hover': { background: 'var(--crimson-50)' } }),
});
const keepColour = { '&.Mui-disabled': { color: 'var(--text-muted)' }, '&.Mui-checked.Mui-disabled': { color: 'var(--accent-text)' } };

export const QuestionInput: React.FC<Props> = (p) => {
    switch (p.item.type) {
        case 'CHOICE': return p.item.dropdown && !p.readOnly ? <Dropdown {...p} /> : <Choice {...p} />;
        case 'TEXT': return <Text {...p} />;
        case 'RATING': return p.item.symbol === 'NUMBER' ? <Scale {...p} from={1} to={p.item.levels || 5} /> : <Symbols {...p} />;
        case 'NPS': return <Scale {...p} from={0} to={10} />;
        case 'DATE': return (
            <TextField type="date" size="small" value={(p.value as string) || ''} onChange={(e) => p.onChange?.(e.target.value || undefined)}
                disabled={p.readOnly} inputProps={{ 'aria-labelledby': p.labelledBy }} sx={{ width: 220, maxWidth: '100%', ...readable }} />
        );
        case 'RANKING': return <Ranking {...p} />;
        case 'LIKERT': return <Likert {...p} />;
        case 'FILE': return <Files {...p} />;
        default: return null;
    }
};

/** Disabled inputs are pale by default; someone's answer has to stay readable. */
const readable = { '& .MuiInputBase-root .MuiInputBase-input.Mui-disabled': { WebkitTextFillColor: 'var(--text-main)', color: 'var(--text-main)' } };

const useOptions = (item: FormItem, seed = '') => useMemo(
    () => (item.shuffleOptions ? shuffled(item.options || [], seed + item.id) : item.options || []), [item, seed]
);

const Choice: React.FC<Props> = ({ item, value, onChange, readOnly, seed, labelledBy }) => {
    const options = useOptions(item, seed);
    const { o, x } = (value as ChoiceAnswer) || { o: [] };
    const Mark = item.multiple ? Checkbox : Radio;
    const set = (ids: string[], text = x) => onChange?.(ids.length ? { o: ids, ...(ids.includes(OTHER) && text ? { x: text } : {}) } : undefined);
    const pick = (id: string) => {
        if (readOnly) return;
        if (!item.multiple) set([id]);
        else set(o.includes(id) ? o.filter((k) => k !== id) : [...o, id]);
    };
    const mark = (id: string, name: string) => (
        <Mark size="small" checked={o.includes(id)} onChange={() => pick(id)} disabled={readOnly} name={item.id} inputProps={{ 'aria-label': name }} sx={keepColour} />
    );
    return (
        <Stack spacing={1} role={item.multiple ? 'group' : 'radiogroup'} aria-labelledby={labelledBy}>
            {options.map((c) => (
                <Box component="label" key={c.id} sx={row(o.includes(c.id), readOnly)}>
                    {mark(c.id, c.text)}
                    <Typography component="span" sx={{ py: 0.75, minWidth: 0, overflowWrap: 'anywhere' }}>{c.text}</Typography>
                </Box>
            ))}
            {item.other && (
                <Box sx={row(o.includes(OTHER), readOnly)}>
                    {mark(OTHER, 'Other')}
                    <TextField variant="standard" fullWidth placeholder="Other" value={x || ''} disabled={readOnly}
                        inputProps={{ 'aria-label': 'Other: write your answer', maxLength: 500 }}
                        onChange={(e) => set(o.includes(OTHER) ? o : item.multiple ? [...o, OTHER] : [OTHER], e.target.value)}
                        sx={{ mr: 1, ...readable }} />
                </Box>
            )}
        </Stack>
    );
};

const Dropdown: React.FC<Props> = ({ item, value, onChange, seed, labelledBy }) => {
    const options = useOptions(item, seed);
    const { o, x } = (value as ChoiceAnswer) || { o: [] };
    const chosen: string | string[] = item.multiple ? o : o[0] || '';
    return (
        <Stack spacing={1}>
            <TextField select size="small" value={chosen} sx={{ maxWidth: 420 }}
                onChange={(e) => {
                    const v = e.target.value as unknown as string | string[];
                    const ids = (Array.isArray(v) ? v : [v]).filter(Boolean);
                    onChange?.(ids.length ? { o: ids, ...(ids.includes(OTHER) && x ? { x } : {}) } : undefined);
                }}
                SelectProps={{ multiple: !!item.multiple, displayEmpty: true, SelectDisplayProps: { 'aria-labelledby': labelledBy } as any,
                    renderValue: (v) => {
                        const ids = (Array.isArray(v) ? v : [v]).filter(Boolean) as string[];
                        if (!ids.length) return <span style={{ color: 'var(--text-muted)' }}>Select your answer</span>;
                        return ids.map((id) => (id === OTHER ? 'Other' : item.options?.find((c) => c.id === id)?.text)).join(', ');
                    } }}>
                {options.map((c) => (
                    <MenuItem key={c.id} value={c.id} sx={{ whiteSpace: 'normal' }}>{item.multiple && <Checkbox size="small" checked={o.includes(c.id)} />}{c.text}</MenuItem>
                ))}
                {item.other && <MenuItem value={OTHER}>{item.multiple && <Checkbox size="small" checked={o.includes(OTHER)} />}Other</MenuItem>}
            </TextField>
            {o.includes(OTHER) && (
                <TextField size="small" placeholder="Write your answer" value={x || ''} sx={{ maxWidth: 420 }} inputProps={{ 'aria-label': 'Other: write your answer', maxLength: 500 }}
                    onChange={(e) => onChange?.({ o, ...(e.target.value ? { x: e.target.value } : {}) })} />
            )}
        </Stack>
    );
};

const Text: React.FC<Props> = ({ item, value, onChange, readOnly, labelledBy }) => {
    const kind = item.rule?.kind;
    return (
        <TextField fullWidth size="small" multiline={!!item.long || (!!readOnly && String(value || '').length > 60)} minRows={item.long ? 3 : 1} maxRows={readOnly ? undefined : 14}
            value={(value as string) || ''} onChange={(e) => onChange?.(e.target.value || undefined)} disabled={readOnly}
            placeholder={readOnly ? 'No answer' : item.rule ? ruleText(item.rule) : 'Enter your answer'}
            inputProps={{ 'aria-labelledby': labelledBy, maxLength: MAX_TEXT, inputMode: kind === 'NUMBER' ? 'decimal' : kind === 'EMAIL' ? 'email' : kind === 'URL' ? 'url' : 'text' }}
            sx={readable} />
    );
};

const ICONS: Record<Exclude<RatingSymbol, 'NUMBER'>, [React.ElementType, React.ElementType]> = {
    STAR: [Star, StarBorder], HEART: [Favorite, FavoriteBorder], THUMB: [ThumbUp, ThumbUpOutlined], SMILE: [SentimentSatisfiedAlt, SentimentSatisfiedAltOutlined],
};

const Ends: React.FC<{ item: FormItem }> = ({ item }) => (item.low || item.high ? (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, mt: 0.75, fontSize: '0.8rem', color: 'var(--text-muted)' }}><span>{item.low}</span><span>{item.high}</span></Box>
) : null);

const Symbols: React.FC<Props> = ({ item, value, onChange, readOnly, labelledBy }) => {
    const [Full, Empty] = ICONS[(item.symbol as Exclude<RatingSymbol, 'NUMBER'>) || 'STAR'];
    return (
        <Box sx={{ display: 'inline-block', maxWidth: '100%' }}>
            <Rating name={`rate-${item.id}`} max={item.levels || 5} value={(value as number) ?? null} readOnly={readOnly} aria-labelledby={labelledBy}
                onChange={(_, v) => onChange?.(v ?? undefined)} icon={<Full fontSize="inherit" />} emptyIcon={<Empty fontSize="inherit" sx={{ color: 'var(--text-dim)' }} />}
                getLabelText={(n) => `${n} out of ${item.levels || 5}`}
                sx={{ width: 'auto', fontSize: '2.1rem', flexWrap: 'wrap', color: 'var(--accent-text)', '& .MuiRating-icon': { mx: 0.25 } }} />
            <Ends item={item} />
        </Box>
    );
};

/** Numbered buttons: 0 to 10 for a Net Promoter Score, 1 to N for a rating with numbers. */
const Scale: React.FC<Props & { from: number; to: number }> = ({ item, value, onChange, readOnly, labelledBy, from, to }) => {
    const all = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const move = (by: number) => {
        const next = Math.min(to, Math.max(from, value === undefined ? from : (value as number) + by));
        onChange?.(next);
        document.getElementById(`${item.id}-${next}`)?.focus();
    };
    return (
        <Box sx={{ display: 'inline-block', maxWidth: '100%' }}>
            <Box role="radiogroup" aria-labelledby={labelledBy} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}
                onKeyDown={(e) => {
                    if (readOnly) return;
                    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); move(1); }
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); move(-1); }
                }}>
                {all.map((n) => (
                    <Box component="button" type="button" role="radio" key={n} id={`${item.id}-${n}`} aria-checked={value === n} aria-label={`${n} out of ${to}`} disabled={readOnly}
                        tabIndex={value === n || (value === undefined && n === from) ? 0 : -1} onClick={() => onChange?.(value === n && !item.required ? undefined : n)}
                        sx={{
                            width: 42, height: 42, borderRadius: '10px', font: 'inherit', fontWeight: 600, cursor: readOnly ? 'default' : 'pointer',
                            border: '1px solid', borderColor: value === n ? 'var(--crimson)' : 'var(--line-strong)',
                            background: value === n ? 'var(--crimson)' : 'transparent', color: value === n ? '#fff' : 'var(--text-main)',
                            ...(readOnly || value === n ? {} : { '&:hover': { background: 'var(--crimson-50)' } }),
                        }}>{n}</Box>
                ))}
            </Box>
            <Ends item={item} />
        </Box>
    );
};

const Ranking: React.FC<Props> = ({ item, value, onChange, readOnly, seed, labelledBy }) => {
    const start = useOptions(item, seed);
    const [dragged, setDragged] = useState<string | null>(null);
    const order = value ? (value as string[]).map((id) => start.find((o) => o.id === id)).filter((o): o is FormOption => !!o) : start;
    const move = (from: number, to: number) => {
        if (to < 0 || to >= order.length || from === to) return;
        const next = [...order];
        next.splice(to, 0, ...next.splice(from, 1));
        onChange?.(next.map((o) => o.id));
    };
    if (readOnly && !value) return <Typography sx={{ color: 'var(--text-muted)' }}>No answer</Typography>;
    return (
        <Box>
            <Stack component="ol" spacing={0.75} aria-labelledby={labelledBy} sx={{ listStyle: 'none', p: 0, m: 0 }}>
                {order.map((o, i) => (
                    <Box component="li" key={o.id} draggable={!readOnly}
                        onDragStart={() => setDragged(o.id)} onDragEnd={() => setDragged(null)}
                        onDragOver={(e) => { if (dragged) e.preventDefault(); }}
                        onDrop={(e) => { e.preventDefault(); move(order.findIndex((x) => x.id === dragged), i); setDragged(null); }}
                        sx={{ ...row(!!value, readOnly), cursor: readOnly ? 'default' : 'grab', opacity: dragged === o.id ? 0.5 : 1 }}>
                        <Typography component="span" sx={{ width: 26, textAlign: 'center', fontWeight: 600, color: value ? 'var(--accent-text)' : 'var(--text-dim)' }}>{i + 1}</Typography>
                        <Typography component="span" sx={{ flex: 1, minWidth: 0, py: 0.75, overflowWrap: 'anywhere' }}>{o.text}</Typography>
                        {!readOnly && (
                            <>
                                <IconButton size="small" aria-label={`Move ${o.text} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUpward fontSize="small" /></IconButton>
                                <IconButton size="small" aria-label={`Move ${o.text} down`} disabled={i === order.length - 1} onClick={() => move(i, i + 1)}><ArrowDownward fontSize="small" /></IconButton>
                            </>
                        )}
                    </Box>
                ))}
            </Stack>
            {!value && !readOnly && (
                <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Drag, or use the arrows, to put them in order.</Typography>
                    <Button size="small" startIcon={<Check />} onClick={() => onChange?.(order.map((o) => o.id))}>This order is right</Button>
                </Box>
            )}
        </Box>
    );
};

/** A table on wide screens; on phones each statement gets its own list of answers. */
const Likert: React.FC<Props> = ({ item, value, onChange, readOnly, labelledBy }) => {
    const picked = (value as Record<string, string>) || {};
    const columns = item.columns || [];
    const narrow = '@container (max-width: 620px)';
    const hidden = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } as const;
    return (
        <Box role="group" aria-labelledby={labelledBy} sx={{ border: '1px solid var(--line-strong)', borderRadius: '12px', overflow: 'hidden' }}>
            <Box aria-hidden sx={{ display: 'grid', gridTemplateColumns: `minmax(130px, 1.6fr) repeat(${columns.length}, minmax(0, 1fr))`, background: 'var(--crimson-50)', [narrow]: { display: 'none' } }}>
                <span />
                {columns.map((c) => <Typography key={c.id} component="span" sx={{ p: 1, fontSize: '0.78rem', fontWeight: 600, textAlign: 'center', overflowWrap: 'anywhere' }}>{c.text}</Typography>)}
            </Box>
            {(item.statements || []).map((s) => (
                <Box key={s.id} role="radiogroup" aria-label={s.text}
                    sx={{ display: 'grid', gridTemplateColumns: `minmax(130px, 1.6fr) repeat(${columns.length}, minmax(0, 1fr))`, alignItems: 'center', borderTop: '1px solid var(--line)', [narrow]: { gridTemplateColumns: '1fr', py: 1 } }}>
                    <Typography component="span" sx={{ px: 1.5, py: 1, fontSize: '0.92rem', overflowWrap: 'anywhere', [narrow]: { fontWeight: 600 } }}>{s.text}</Typography>
                    {columns.map((c) => (
                        <Box component="label" key={c.id} sx={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: readOnly ? 'default' : 'pointer', [narrow]: { justifyContent: 'flex-start', px: 0.75, background: picked[s.id] === c.id ? 'var(--crimson-50)' : 'none' } }}>
                            <Radio size="small" checked={picked[s.id] === c.id} disabled={readOnly} name={`${item.id}-${s.id}`} onChange={() => onChange?.({ ...picked, [s.id]: c.id })} sx={keepColour} />
                            <Typography component="span" sx={{ fontSize: '0.9rem', ...hidden, [narrow]: { position: 'static', width: 'auto', height: 'auto', clip: 'auto', whiteSpace: 'normal' } }}>{c.text}</Typography>
                        </Box>
                    ))}
                </Box>
            ))}
        </Box>
    );
};

const Files: React.FC<Props> = ({ item, value, onChange, readOnly, uploadFolder }) => {
    const files = (value as FileAnswer[]) || [];
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const max = item.maxFiles || 1;
    const mb = item.maxMb || 10;
    const kinds = item.fileTypes || [];
    const allowed = kinds.flatMap((k) => FILE_KINDS[k].ext);

    const add = async (list: FileList | null) => {
        setError('');
        const chosen = Array.from(list || []);
        if (input.current) input.current.value = '';
        if (files.length + chosen.length > max) { setError(max === 1 ? 'Only one file can be added.' : `At most ${max} files can be added.`); return; }
        let all = files;
        for (const f of chosen) {
            const ext = (f.name.split('.').pop() || '').toLowerCase();
            if (allowed.length && !allowed.includes(ext)) { setError(`${f.name} is not one of the accepted types: ${kinds.map((k) => FILE_KINDS[k].label).join(', ')}.`); break; }
            if (f.size > mb * 1024 * 1024) { setError(`${f.name} is ${fmtSize(f.size)}. The limit is ${mb} MB.`); break; }
            if (!uploadFolder) { setError('Files are not uploaded in the preview.'); break; }
            setBusy(f.name);
            try {
                // Phone photos are huge; this keeps text in them readable at a tenth of the size.
                const photo = /^image\/(jpeg|png|webp)$/.test(f.type);
                const up = photo ? await uploadImage(f, uploadFolder, { maxDimension: 2000, quality: 0.8 }) : await uploadDocument(f, uploadFolder, { keepOriginal: true });
                all = [...all, { url: up.url, name: f.name, size: up.bytes || f.size }];
                onChange?.(all);
            } catch (e: any) {
                setError(e?.message || 'Upload failed. Please try again.');
                break;
            }
        }
        setBusy('');
    };

    return (
        <Stack spacing={1} alignItems="flex-start">
            {files.map((f, i) => (
                <Box key={f.url} sx={{ ...row(true, true), maxWidth: '100%', pr: 0.5 }}>
                    <AttachFile fontSize="small" sx={{ color: 'var(--accent-text)' }} />
                    <Typography component="a" href={f.url} target="_blank" rel="noopener noreferrer" onClick={fileClick(f.url, setError)} noWrap sx={{ minWidth: 0, mr: 1 }}>{f.name}</Typography>
                    <Typography component="span" sx={{ fontSize: '0.78rem', color: 'var(--text-muted)', flexShrink: 0, mr: 0.5 }}>{fmtSize(f.size)}</Typography>
                    {!readOnly && <IconButton size="small" aria-label={`Remove ${f.name}`} onClick={() => onChange?.(files.length > 1 ? files.filter((_, n) => n !== i) : undefined)}><Close fontSize="small" /></IconButton>}
                </Box>
            ))}
            {readOnly ? (!files.length && <Typography sx={{ color: 'var(--text-muted)' }}>No file</Typography>) : (
                <>
                    <input ref={input} hidden type="file" multiple={max > 1} accept={allowed.map((e) => `.${e}`).join(',') || undefined} onChange={(e) => add(e.target.files)} aria-label={`Upload a file: ${item.title}`} />
                    {files.length < max && <Button variant="outlined" startIcon={<UploadFile />} disabled={!!busy} onClick={() => input.current?.click()}>{busy ? `Uploading ${busy.slice(0, 28)}…` : 'Upload file'}</Button>}
                    {busy && <LinearProgress sx={{ width: 220 }} />}
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {max === 1 ? '1 file' : `Up to ${max} files`}, {mb} MB each{kinds.length ? `. Accepted: ${kinds.map((k) => FILE_KINDS[k].label).join(', ')}` : ''}
                    </Typography>
                </>
            )}
            {error && <Typography role="alert" sx={{ fontSize: '0.85rem', color: 'var(--danger)' }}>{error}</Typography>}
        </Stack>
    );
};
