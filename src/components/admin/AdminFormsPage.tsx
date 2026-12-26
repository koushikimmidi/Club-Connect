import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { AssignmentOutlined, ContentCopy, DeleteOutline, QuizOutlined } from '@mui/icons-material';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ADMIN_LIST_LIMIT, CampusForm, countResponses, createForm, deleteForm, fmtWhen, getKey, listForms, useNow } from '../../services/formsService';
import { formState, isQuestion } from '../../utils/formLogic';
import { GradientButton } from '../shared/DesignSystem';
import { PageLoader } from '../shared/PageLoader';
import { StateChip, themeColor, timingText } from '../forms/FormBits';
import { AdminPageHeader } from './AdminDashboard';

const COUNTED = 30;

/** Admin → Forms: every form and quiz, newest change first. */
export const AdminFormsPage: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const navigate = useNavigate();
    const now = useNow();
    const [forms, setForms] = useState<CampusForm[] | null>(null);
    const [counts, setCounts] = useState<Record<string, number>>({});
    const [failed, setFailed] = useState(false);
    const [search, setSearch] = useState('');
    const [busy, setBusy] = useState(false);
    const [target, setTarget] = useState<CampusForm | null>(null);

    const load = useCallback(async () => {
        setFailed(false);
        try {
            const list = await listForms();
            setForms(list);
            const some = list.filter((f) => f.status !== 'DRAFT').slice(0, COUNTED);
            const all = await Promise.all(some.map(async (f) => [f.id, await countResponses(f.id).catch(() => -1)] as const));
            setCounts(Object.fromEntries(all.filter(([, n]) => n >= 0)));
        } catch (e) {
            console.error(e);
            setFailed(true);
        }
    }, []);
    useEffect(() => { load(); }, [load]);

    const create = async (kind: CampusForm['kind'], from?: CampusForm) => {
        setBusy(true);
        try {
            const copy = from && { form: from, key: kind === 'QUIZ' ? await getKey(from.id) : {} };
            navigate(`/admin/forms/${await createForm(kind, user!.userId, copy)}`);
        } catch (e) {
            console.error(e);
            showToast('The form could not be created. Check your connection and try again.', 'error');
            setBusy(false);
        }
    };
    const remove = async () => {
        setBusy(true);
        try {
            await deleteForm(target!);
            setForms((l) => l && l.filter((f) => f.id !== target!.id));
            showToast('Form deleted.', 'success');
            setTarget(null);
        } catch (e) {
            console.error(e);
            showToast('The form could not be fully deleted. Please try again.', 'error');
        }
        setBusy(false);
    };

    const term = search.trim().toLowerCase();
    const list = (forms || []).filter((f) => f.title.toLowerCase().includes(term));
    return (
        <Box>
            <AdminPageHeader icon={<AssignmentOutlined />} title="Forms" subtitle="Surveys, sign-ups and quizzes for all students and club managers"
                actions={<Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    <Button variant="outlined" startIcon={<QuizOutlined />} disabled={busy} onClick={() => create('QUIZ')}>New quiz</Button>
                    <GradientButton startIcon={<AssignmentOutlined />} disabled={busy} onClick={() => create('FORM')}>New form</GradientButton>
                </Box>} />
            {failed && <Alert severity="error" action={<Button onClick={load}>Try again</Button>}>The forms could not be loaded.</Alert>}
            {!forms ? !failed && <PageLoader inline minHeight={200} /> : (
                <>
                    {forms.length > 0 && <TextField size="small" placeholder="Search forms" value={search} onChange={(e) => setSearch(e.target.value)} inputProps={{ 'aria-label': 'Search forms' }} sx={{ mb: 2, width: 320, maxWidth: '100%' }} />}
                    {!list.length && <Typography sx={{ textAlign: 'center', color: 'var(--text-muted)', py: 6 }}>{forms.length ? 'No form matches this search.' : 'No forms yet. Create the first one with “New form”.'}</Typography>}
                    <Stack spacing={1.25}>
                        {list.map((f) => {
                            const questions = f.items.filter(isQuestion).length;
                            const n = counts[f.id];
                            return (
                                <Box key={f.id} sx={{ display: 'flex', background: 'var(--bg-card)', border: '1px solid var(--line)', borderRadius: '14px', overflow: 'hidden', boxShadow: 'var(--shadow-card)' }}>
                                    <Box sx={{ width: 6, flexShrink: 0, background: themeColor(f.theme) }} />
                                    <Box sx={{ flex: 1, minWidth: 0, p: 1.75, display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                                        <Box component={Link} to={`/admin/forms/${f.id}`} sx={{ flex: '1 1 240px', minWidth: 0, textDecoration: 'none', color: 'inherit' }}>
                                            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                                                <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{f.title || 'Untitled'}</Typography>
                                                <StateChip state={formState(f, now)} />{f.kind === 'QUIZ' && <Chip size="small" label="Quiz" />}
                                            </Box>
                                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{[`${questions} question${questions === 1 ? '' : 's'}`, timingText(f, now), `changed ${fmtWhen(f.updatedAt)}`].filter(Boolean).join(' · ')}</Typography>
                                        </Box>
                                        {f.status !== 'DRAFT' && <Button size="small" variant="outlined" component={Link} to={`/admin/forms/${f.id}?tab=responses`}>{n === undefined ? 'Responses' : `${n.toLocaleString('en-IN')} response${n === 1 ? '' : 's'}`}</Button>}
                                        <Tooltip title="Duplicate"><span><IconButton aria-label={`Duplicate ${f.title}`} disabled={busy} onClick={() => create(f.kind, f)}><ContentCopy fontSize="small" /></IconButton></span></Tooltip>
                                        <Tooltip title="Delete"><span><IconButton aria-label={`Delete ${f.title}`} disabled={busy} onClick={() => setTarget(f)} sx={{ color: 'var(--danger)' }}><DeleteOutline fontSize="small" /></IconButton></span></Tooltip>
                                    </Box>
                                </Box>
                            );
                        })}
                    </Stack>
                    {forms.length >= ADMIN_LIST_LIMIT && <Typography sx={{ mt: 2, fontSize: '0.85rem', color: 'var(--text-muted)' }}>The {ADMIN_LIST_LIMIT} most recently changed forms are shown.</Typography>}
                </>
            )}
            <Dialog open={!!target} onClose={() => !busy && setTarget(null)} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ fontWeight: 600 }}>Delete this form?</DialogTitle>
                <DialogContent><Typography><strong>{target?.title}</strong> and all its responses{target && counts[target.id] ? ` (${counts[target.id]})` : ''} will be deleted. This can't be undone. To stop new answers but keep the responses, close the form instead.</Typography></DialogContent>
                <DialogActions><Button onClick={() => setTarget(null)} disabled={busy}>Cancel</Button><Button color="error" onClick={remove} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</Button></DialogActions>
            </Dialog>
        </Box>
    );
};
