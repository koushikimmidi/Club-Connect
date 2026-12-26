/* Admin → Forms → Questions: building the form. */
import React, { useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, IconButton, MenuItem, Radio, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import {
    Add, AddPhotoAlternateOutlined, ArrowDownward, ArrowUpward, CalendarMonth, Close, ContentCopy, DeleteOutline, FormatListNumbered, LinearScale, RadioButtonChecked, ShortText,
    StarBorder, TableRows, UploadFile, ViewAgendaOutlined,
} from '@mui/icons-material';
import { uploadImage } from '../../services/uploadService';
import { CampusForm } from '../../services/formsService';
import {
    END, FILE_KINDS, FileKind, FormItem, FormKey, FormOption, MAX_OPTIONS, MAX_QUESTIONS, MAX_RANKED, TYPE_LABEL, TextRule, canBeMarked, cleanBranches, copyItem, isQuestion,
    newId, newItem, pointsOf, targetsAfter,
} from '../../utils/formLogic';
import { FORM_THEMES, FormBanner, FormTheme } from '../forms/FormBits';
import { Question } from '../forms/FormFill';

const TYPES: [FormItem['type'], React.ReactNode][] = [
    ['CHOICE', <RadioButtonChecked key="i" />], ['TEXT', <ShortText key="i" />], ['RATING', <StarBorder key="i" />], ['DATE', <CalendarMonth key="i" />],
    ['RANKING', <FormatListNumbered key="i" />], ['LIKERT', <TableRows key="i" />], ['FILE', <UploadFile key="i" />], ['NPS', <LinearScale key="i" />], ['SECTION', <ViewAgendaOutlined key="i" />],
];
const card = { background: 'var(--bg-card-solid)', border: '1px solid var(--line)', borderRadius: '16px', boxShadow: 'var(--shadow-card)' };
const small = { fontSize: '0.82rem', color: 'var(--text-secondary)' };

interface Props {
    form: CampusForm;
    quizKey: FormKey;
    branching: boolean;
    onBranching: (on: boolean) => void;
    onChange: (patch: Partial<CampusForm>, key?: FormKey) => void;
}

export const AdminFormQuestions: React.FC<Props> = ({ form, quizKey, branching, onBranching, onChange }) => {
    const [open, setOpen] = useState<string | null>(form.items.length === 1 ? form.items[0].id : null);
    const { items } = form;
    const count = items.filter(isQuestion).length;
    const setItems = (next: FormItem[], key?: FormKey) => onChange({ items: cleanBranches(next) }, key);
    const add = (type: FormItem['type']) => {
        const item = newItem(type);
        const at = items.findIndex((i) => i.id === open);
        const next = [...items];
        next.splice(at < 0 ? items.length : at + 1, 0, item);
        setItems(next);
        setOpen(item.id);
        setTimeout(() => document.getElementById(`edit-${item.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    };
    const move = (i: number, by: number) => {
        const next = [...items];
        next.splice(i + by, 0, ...next.splice(i, 1));
        setItems(next);
    };
    const duplicate = (i: number) => {
        const { item, ids } = copyItem(items[i]);
        const right = quizKey[items[i].id];
        setItems([...items.slice(0, i + 1), item, ...items.slice(i + 1)], right && { ...quizKey, [item.id]: right.map((r) => ids[r] || r) });
        setOpen(item.id);
    };
    const remove = (i: number) => {
        const { [items[i].id]: _gone, ...key } = quizKey;
        setItems(items.filter((_, n) => n !== i), key);
        setOpen(null);
    };

    let number = 0;
    return (
        <Stack spacing={2}>
            <Box sx={{ ...card, p: 2 }}>
                <Stack spacing={2}>
                    <TextField label="Title" value={form.title} onChange={(e) => onChange({ title: e.target.value })} inputProps={{ maxLength: 90 }} fullWidth />
                    <TextField label="Description (optional)" value={form.description} onChange={(e) => onChange({ description: e.target.value })} inputProps={{ maxLength: 1000 }} multiline maxRows={8} fullWidth />
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                        <Typography sx={small}>Colour</Typography>
                        {Object.entries(FORM_THEMES).map(([k, t]) => (
                            <Tooltip key={k} title={t.label}>
                                <Box component="button" type="button" aria-label={`${t.label} colour`} aria-pressed={form.theme === k} onClick={() => onChange({ theme: k })}
                                    sx={{ width: 30, height: 30, borderRadius: '50%', background: t.color, cursor: 'pointer', border: '3px solid var(--bg-card-solid)', outline: form.theme === k ? `2px solid ${t.color}` : 'none' }} />
                            </Tooltip>
                        ))}
                        <Box sx={{ flex: 1 }} />
                        <PictureButton formId={form.id} label="Cover picture" url={form.coverUrl} onUrl={(coverUrl) => onChange({ coverUrl: coverUrl || '' })} />
                    </Box>
                    <FormTheme theme={form.theme}><FormBanner form={{ ...form, title: form.title || 'Untitled' }} /></FormTheme>
                </Stack>
            </Box>

            <FormControlLabel sx={{ ml: 0 }} control={<Switch checked={branching} onChange={(e) => {
                if (!e.target.checked) onChange({ items: cleanBranches(items, false) });
                onBranching(e.target.checked);
            }} />} label={<span>Branching <Box component="span" sx={small}>– send people to a different question depending on their answer</Box></span>} />

            {items.map((item, i) => {
                const n = isQuestion(item) ? ++number : undefined;
                const active = open === item.id;
                return (
                    <Box key={item.id} id={`edit-${item.id}`} sx={{ ...card, p: 2, scrollMarginTop: 90, ...(active ? { borderColor: 'var(--accent-text)', borderLeftWidth: 5 } : {}) }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', mb: 1, gap: 0.25 }}>
                            <Chip size="small" label={`${n ? `${n}. ` : ''}${TYPE_LABEL[item.type]}`} />
                            <Box sx={{ flex: 1 }} />
                            <IconButton size="small" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUpward fontSize="small" /></IconButton>
                            <IconButton size="small" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDownward fontSize="small" /></IconButton>
                            <IconButton size="small" aria-label="Duplicate" disabled={isQuestion(item) && count >= MAX_QUESTIONS} onClick={() => duplicate(i)}><ContentCopy fontSize="small" /></IconButton>
                            <IconButton size="small" aria-label="Delete question" onClick={() => remove(i)} sx={{ color: 'var(--danger)' }}><DeleteOutline fontSize="small" /></IconButton>
                            <Button size="small" onClick={() => setOpen(active ? null : item.id)}>{active ? 'Done' : 'Edit'}</Button>
                        </Box>
                        {active ? (
                            <ItemEditor form={form} item={item} right={quizKey[item.id] || []} branching={branching}
                                onItem={(patch) => onChange({ items: items.map((x) => (x.id === item.id ? { ...x, ...patch } : x)) })}
                                onBoth={(patch, right) => onChange({ items: items.map((x) => (x.id === item.id ? { ...x, ...patch } : x)) }, { ...quizKey, [item.id]: right })} />
                        ) : (
                            <FormTheme theme={form.theme}>
                                {isQuestion(item)
                                    ? <Box onClick={() => setOpen(item.id)} sx={{ cursor: 'pointer', '& input, & textarea, & label, & button': { pointerEvents: 'none' } }}><Question item={item} onChange={() => { /* only shown here */ }} /></Box>
                                    : <Box><Typography sx={{ fontWeight: 600, fontSize: '1.1rem' }}>{item.title || 'Section without a title'}</Typography><Typography sx={small}>{item.subtitle || 'Starts a new page.'}</Typography></Box>}
                            </FormTheme>
                        )}
                    </Box>
                );
            })}

            <Box sx={{ ...card, p: 2 }}>
                <Typography sx={{ fontWeight: 600, mb: 1 }}>Add {open ? 'below the open question' : 'at the end'}</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    {TYPES.map(([t, icon]) => <Button key={t} variant="outlined" size="small" startIcon={icon} disabled={t !== 'SECTION' && count >= MAX_QUESTIONS} onClick={() => add(t)}>{TYPE_LABEL[t]}</Button>)}
                </Box>
                {count >= MAX_QUESTIONS && <Typography sx={{ ...small, mt: 1 }}>A form can have at most {MAX_QUESTIONS} questions.</Typography>}
            </Box>
        </Stack>
    );
};

const PictureButton: React.FC<{ formId: string; label: string; url?: string; onUrl: (url?: string) => void }> = ({ formId, label, url, onUrl }) => {
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pick = async (f?: File) => {
        if (input.current) input.current.value = '';
        if (!f) return;
        setBusy(true);
        setError('');
        try { onUrl((await uploadImage(f, `forms/${formId}/media`, { maxDimension: 1600, quality: 0.8 })).url); } catch (e: any) { setError(e?.message || 'Upload failed.'); }
        setBusy(false);
    };
    return (
        <Box>
            <input ref={input} hidden type="file" accept="image/*" aria-label={label} onChange={(e) => pick(e.target.files?.[0])} />
            <Button size="small" startIcon={<AddPhotoAlternateOutlined />} disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : url ? `Change ${label.toLowerCase()}` : label}</Button>
            {url && <Button size="small" onClick={() => onUrl(undefined)}>Remove</Button>}
            {error && <Typography role="alert" sx={{ fontSize: '0.8rem', color: 'var(--danger)' }}>{error}</Typography>}
        </Box>
    );
};

interface ItemProps {
    form: CampusForm; item: FormItem; right: string[]; branching: boolean;
    onItem: (patch: Partial<FormItem>) => void; onBoth: (patch: Partial<FormItem>, right: string[]) => void;
}

const ItemEditor: React.FC<ItemProps> = ({ form, item, right, branching, onItem, onBoth }) => {
    const quiz = form.kind === 'QUIZ';
    const later = targetsAfter(form.items, item.id);
    const goTo = (value: string | undefined, set: (v?: string) => void, label: string) => (
        <TextField select size="small" label={label} value={value || ''} onChange={(e) => set(e.target.value || undefined)} sx={{ width: 230, maxWidth: '100%' }} InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
            <MenuItem value="">Next</MenuItem>
            {later.map((x) => <MenuItem key={x.id} value={x.id}>{x.type === 'SECTION' ? 'Section: ' : ''}{(x.title || 'Untitled').slice(0, 50)}</MenuItem>)}
            <MenuItem value={END}>End of the form</MenuItem>
        </TextField>
    );
    const toggle = (label: string, on: boolean, set: (v: boolean) => void) => <FormControlLabel control={<Switch size="small" checked={on} onChange={(e) => set(e.target.checked)} />} label={label} />;
    const number = (label: string, value: number, min: number, max: number, set: (n: number) => void) => (
        <TextField select size="small" label={label} value={value} onChange={(e) => set(Number(e.target.value))} sx={{ minWidth: 110 }}>
            {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
        </TextField>
    );
    const row = { display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' };
    const options = item.options || [];

    return (
        <Stack spacing={2}>
            <TextField label={item.type === 'SECTION' ? 'Section title' : 'Question'} value={item.title} onChange={(e) => onItem({ title: e.target.value })} inputProps={{ maxLength: 1000 }} multiline fullWidth autoFocus={!item.title} />
            <TextField size="small" label={item.type === 'SECTION' ? 'Description (optional)' : 'Subtitle (optional)'} value={item.subtitle || ''} onChange={(e) => onItem({ subtitle: e.target.value || undefined })} inputProps={{ maxLength: 1000 }} multiline fullWidth />
            {item.imageUrl && <Box component="img" src={item.imageUrl} alt="" sx={{ maxWidth: 260, maxHeight: 180, borderRadius: '10px', alignSelf: 'flex-start' }} />}
            <PictureButton formId={form.id} label="Picture" url={item.imageUrl} onUrl={(imageUrl) => onItem({ imageUrl })} />

            {(item.type === 'CHOICE' || item.type === 'RANKING') && (
                <OptionList list={options} max={item.type === 'RANKING' ? MAX_RANKED : MAX_OPTIONS} what="Option"
                    onList={(list) => onBoth({ options: list }, right.filter((r) => list.some((o) => o.id === r)))}
                    before={quiz && item.type === 'CHOICE' ? (o) => {
                        const Mark = item.multiple ? Checkbox : Radio;
                        const on = right.includes(o.id);
                        return <Tooltip title="Right answer"><Mark size="small" color="success" checked={on} inputProps={{ 'aria-label': `Right answer: ${o.text}` }} onChange={() => onBoth({}, !item.multiple ? [o.id] : on ? right.filter((r) => r !== o.id) : [...right, o.id])} /></Tooltip>;
                    } : undefined}
                    after={branching && item.type === 'CHOICE' && !item.multiple ? (o) => goTo(o.goTo, (v) => onItem({ options: options.map((x) => (x.id === o.id ? { ...x, goTo: v } : x)) }), 'Go to') : undefined} />
            )}
            {item.type === 'CHOICE' && (
                <>
                    {quiz && <Typography sx={small}>Mark the right answer with the button in front of it.</Typography>}
                    <Box sx={row}>
                        {toggle('More than one answer', !!item.multiple, (multiple) => onBoth({ multiple, pick: undefined, ...(multiple ? { options: options.map(({ goTo: _g, ...o }) => o), otherGoTo: undefined } : {}) }, multiple ? right : right.slice(0, 1)))}
                        {toggle('Add “Other”', !!item.other, (other) => onItem({ other, otherGoTo: undefined }))}
                        {toggle('Drop-down', !!item.dropdown, (dropdown) => onItem({ dropdown }))}
                        {toggle('Shuffle options', !!item.shuffleOptions, (shuffleOptions) => onItem({ shuffleOptions }))}
                    </Box>
                    {branching && item.other && !item.multiple && goTo(item.otherGoTo, (otherGoTo) => onItem({ otherGoTo }), '“Other” goes to')}
                    {item.multiple && (
                        <Box sx={row}>
                            <TextField select size="small" label="How many" value={item.pick?.op || ''} onChange={(e) => onItem({ pick: e.target.value ? { op: e.target.value as 'EXACTLY', n: item.pick?.n || 2 } : undefined })} sx={{ minWidth: 150 }} InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
                                <MenuItem value="">Any number</MenuItem><MenuItem value="EXACTLY">Exactly</MenuItem><MenuItem value="AT_MOST">At most</MenuItem>
                            </TextField>
                            {item.pick && number('Answers', item.pick.n, 1, Math.max(item.pick.n, options.length + (item.other ? 1 : 0)), (n) => onItem({ pick: { ...item.pick!, n } }))}
                        </Box>
                    )}
                </>
            )}
            {item.type === 'RANKING' && toggle('Shuffle options', !!item.shuffleOptions, (shuffleOptions) => onItem({ shuffleOptions }))}
            {item.type === 'TEXT' && (
                <>
                    {toggle('Long answer', !!item.long, (long) => onItem({ long }))}
                    <RuleEditor rule={item.rule} onRule={(rule) => onItem({ rule })} />
                    {quiz && <TextField size="small" label="Accepted answers, one per line" multiline minRows={2} value={right.join('\n')} onChange={(e) => onBoth({}, e.target.value.split('\n'))} helperText="Capital letters don't matter. Set the points to 0 if it can't be marked automatically." />}
                </>
            )}
            {item.type === 'RATING' && (
                <Box sx={row}>
                    {number('Levels', item.levels || 5, 2, 10, (levels) => onItem({ levels }))}
                    <TextField select size="small" label="Symbol" value={item.symbol || 'STAR'} onChange={(e) => onItem({ symbol: e.target.value as FormItem['symbol'] })} sx={{ minWidth: 130 }}>
                        {[['STAR', 'Star'], ['NUMBER', 'Number'], ['HEART', 'Heart'], ['THUMB', 'Thumbs up'], ['SMILE', 'Smile']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
                    </TextField>
                </Box>
            )}
            {(item.type === 'RATING' || item.type === 'NPS') && (
                <Box sx={row}>
                    <TextField size="small" label="Label for the lowest" value={item.low || ''} onChange={(e) => onItem({ low: e.target.value || undefined })} inputProps={{ maxLength: 60 }} />
                    <TextField size="small" label="Label for the highest" value={item.high || ''} onChange={(e) => onItem({ high: e.target.value || undefined })} inputProps={{ maxLength: 60 }} />
                </Box>
            )}
            {item.type === 'LIKERT' && (
                <>
                    <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>Statements</Typography>
                    <OptionList list={item.statements || []} max={30} what="Statement" onList={(statements) => onItem({ statements })} />
                    <Typography sx={{ fontWeight: 600, fontSize: '0.9rem' }}>Answers</Typography>
                    <OptionList list={item.columns || []} max={7} what="Answer" onList={(columns) => onItem({ columns })} />
                </>
            )}
            {item.type === 'FILE' && (
                <Box sx={row}>
                    {number('Files', item.maxFiles || 1, 1, 5, (maxFiles) => onItem({ maxFiles }))}
                    {number('MB each', item.maxMb || 10, 1, 10, (maxMb) => onItem({ maxMb }))}
                    <TextField select size="small" label="File types" value={item.fileTypes || []} onChange={(e) => onItem({ fileTypes: e.target.value as unknown as FileKind[] })} sx={{ minWidth: 180 }} InputLabelProps={{ shrink: true }}
                        SelectProps={{ multiple: true, displayEmpty: true, renderValue: (v) => (v as FileKind[]).map((k) => FILE_KINDS[k].label).join(', ') || 'Any type' }}>
                        {(Object.keys(FILE_KINDS) as FileKind[]).map((k) => <MenuItem key={k} value={k}><Checkbox size="small" checked={!!item.fileTypes?.includes(k)} />{FILE_KINDS[k].label}</MenuItem>)}
                    </TextField>
                </Box>
            )}

            {branching && goTo(item.goTo, (v) => onItem({ goTo: v }), item.type === 'SECTION' ? 'After this section go to' : 'After this question go to')}
            {isQuestion(item) && (
                <Box sx={row}>
                    {toggle('Required', !!item.required, (required) => onItem({ required }))}
                    {form.shuffle && toggle('Keep in this place', !!item.locked, (locked) => onItem({ locked }))}
                    {quiz && canBeMarked(item) && <TextField size="small" type="number" label="Points" value={pointsOf(item)} onChange={(e) => onItem({ points: Math.min(100, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} sx={{ width: 100 }} />}
                </Box>
            )}
        </Stack>
    );
};

const OptionList: React.FC<{ list: FormOption[]; max: number; what: string; onList: (l: FormOption[]) => void; before?: (o: FormOption) => React.ReactNode; after?: (o: FormOption) => React.ReactNode }> = ({ list, max, what, onList, before, after }) => {
    const box = useRef<HTMLDivElement>(null);
    const focus = (i: number) => setTimeout(() => box.current?.querySelectorAll<HTMLInputElement>('input[data-option]')[i]?.focus(), 30);
    const insert = (i: number, texts: string[]) => onList([...list.slice(0, i), ...texts.map((text) => ({ id: newId(), text })), ...list.slice(i)].slice(0, max));
    return (
        <Stack spacing={1} ref={box}>
            {list.map((o, i) => (
                <Box key={o.id} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: after ? 'wrap' : 'nowrap' }}>
                    {before?.(o)}
                    <TextField size="small" value={o.text} placeholder={`${what} ${i + 1}`} sx={{ flex: '1 1 180px' }} inputProps={{ 'aria-label': `${what} ${i + 1}`, 'data-option': true, maxLength: 300 } as any}
                        onChange={(e) => onList(list.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)))}
                        onKeyDown={(e) => { if (e.key === 'Enter' && list.length < max) { e.preventDefault(); insert(i + 1, ['']); focus(i + 1); } }}
                        onPaste={(e) => {
                            // A pasted list becomes one option per line.
                            const lines = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.trim().slice(0, 300)).filter(Boolean);
                            if (lines.length < 2) return;
                            e.preventDefault();
                            const fresh = lines.map((text) => ({ id: newId(), text }));
                            onList((o.text.trim() ? [...list.slice(0, i + 1), ...fresh, ...list.slice(i + 1)] : [...list.slice(0, i), { ...o, text: lines[0] }, ...fresh.slice(1), ...list.slice(i + 1)]).slice(0, max));
                        }} />
                    {after?.(o)}
                    <IconButton size="small" aria-label={`Remove ${what.toLowerCase()} ${i + 1}`} disabled={list.length <= 1} onClick={() => onList(list.filter((x) => x.id !== o.id))}><Close fontSize="small" /></IconButton>
                </Box>
            ))}
            <Button size="small" startIcon={<Add />} disabled={list.length >= max} sx={{ alignSelf: 'flex-start' }} onClick={() => { insert(list.length, ['']); focus(list.length); }}>Add {what.toLowerCase()}</Button>
        </Stack>
    );
};

const OPS: Record<string, [string, string][]> = {
    NUMBER: [['ANY', 'Any number'], ['WHOLE', 'Whole number'], ['GT', 'Greater than'], ['GTE', 'At least'], ['LT', 'Less than'], ['LTE', 'At most'], ['EQ', 'Equal to'], ['NEQ', 'Not equal to'], ['BETWEEN', 'Between'], ['NOT_BETWEEN', 'Not between']],
    TEXT: [['CONTAINS', 'Contains'], ['NOT_CONTAINS', "Doesn't contain"]],
    LENGTH: [['MIN', 'At least (characters)'], ['MAX', 'At most (characters)']],
};
const RuleEditor: React.FC<{ rule?: TextRule; onRule: (r?: TextRule) => void }> = ({ rule, onRule }) => {
    const two = rule?.op === 'BETWEEN' || rule?.op === 'NOT_BETWEEN';
    const one = rule && (rule.kind === 'LENGTH' || (rule.kind === 'NUMBER' && !['ANY', 'WHOLE'].includes(rule.op || 'ANY')));
    const num = (k: 'a' | 'b', label: string) => <TextField size="small" type="number" label={label} value={rule?.[k] ?? 0} onChange={(e) => onRule({ ...rule!, [k]: Number(e.target.value) || 0 })} sx={{ width: 110 }} />;
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
            <TextField select size="small" label="Restriction" value={rule?.kind || ''} sx={{ minWidth: 150 }} InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}
                onChange={(e) => { const kind = e.target.value as TextRule['kind'] | ''; onRule(kind ? { kind, ...(OPS[kind] ? { op: OPS[kind][0][0] as TextRule['op'] } : {}), ...(kind === 'LENGTH' ? { a: 10 } : {}) } : undefined); }}>
                {[['', 'None'], ['NUMBER', 'Number'], ['TEXT', 'Text'], ['LENGTH', 'Length'], ['EMAIL', 'Email address'], ['URL', 'Web address']].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            {rule && OPS[rule.kind] && (
                <TextField select size="small" label="Rule" value={rule.op || OPS[rule.kind][0][0]} onChange={(e) => onRule({ ...rule, op: e.target.value as TextRule['op'], a: rule.a ?? 0, b: rule.b ?? 0 })} sx={{ minWidth: 170 }}>
                    {OPS[rule.kind].map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
                </TextField>
            )}
            {one && num('a', two ? 'From' : 'Value')}
            {two && num('b', 'To')}
            {rule?.kind === 'TEXT' && <TextField size="small" label="Word" value={rule.text || ''} onChange={(e) => onRule({ ...rule, text: e.target.value })} />}
        </Box>
    );
};

export const EditWarning: React.FC = () => (
    <Alert severity="info">This form is already published. If you remove a question or an option, answers already given to it no longer show in the results.</Alert>
);
