import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert, Autocomplete, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
    IconButton, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import { Add, CloudUpload, DeleteOutline, Edit, EmojiEvents, Palette, TaskAlt, Close } from '@mui/icons-material';
import { useToast } from '../../context/ToastContext';
import { Club, User } from '../../types';
import { userRepository } from '../../repositories/userRepository';
import { uploadImage } from '../../services/uploadService';
import {
    BadgeAward, BadgeDesign, BadgeShape, BadgeTaskType, ClubBadge, DEFAULT_DESIGN, SPECIAL_PRESETS, TASK_LABELS,
    awardBadge, currentPeriod, deleteClubBadge, findQualifiers, listAwards, listClubBadges, monthLabel, revokeAward, saveClubBadge,
} from '../../services/clubBadgeService';
import { BadgeArt } from '../badges/BadgeArt';

const SHAPES: BadgeShape[] = ['circle', 'shield', 'hexagon', 'star'];
const ICONS = '🏅 🏆 🥇 ⭐ 🌟 🔥 ⚡ 🚀 💡 🎯 🎓 📚 💻 🤖 🎨 🎤 🎸 🤝 💪 🧠 👑 💎 🛡️ 🌱'.split(' ');
const PALETTES: Array<[string, string]> = [['#A3133F', '#B07A12'], ['#9A6A0E', '#fde047'], ['#1d4ed8', '#67e8f9'], ['#2F7A52', '#6ee7b7'], ['#be123c', '#fda4af'], ['#111827', '#d1d5db']];
const TASK_PRESETS: Array<{ name: string; type: BadgeTaskType; count: number; icon: string }> = [
    { name: 'Event Explorer', type: 'ATTEND_EVENTS', count: 2, icon: '🎟️' },
    { name: 'Regular', type: 'ATTEND_EVENTS', count: 5, icon: '⭐' },
    { name: 'Club Champion', type: 'ATTEND_EVENTS', count: 10, icon: '👑' },
    { name: 'Feedback Hero', type: 'GIVE_FEEDBACK', count: 3, icon: '💬' },
];
const nameOf = (u?: User) => (u ? `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || u.email : 'Student');

type Draft = Omit<ClubBadge, 'badgeId' | 'clubId' | 'clubName' | 'createdBy'> & { badgeId?: string };
const blankDraft = (): Draft => ({ name: '', description: '', kind: 'TASK', task: { type: 'ATTEND_EVENTS', count: 2 }, design: { ...DEFAULT_DESIGN } });

/**
 * Club Manager Portal → Certificates & Badges → Badges. Design badges (draw one or upload an image), then
 * award them: task badges to everyone who completed the task, special badges (e.g. Top Performer of the
 * Month) to the students you pick. Nothing is awarded automatically.
 */
export const ClubBadgesManager: React.FC<{ club: Club; user: User }> = ({ club, user }) => {
    const { showToast } = useToast();
    const [badges, setBadges] = useState<ClubBadge[]>([]);
    const [awardCounts, setAwardCounts] = useState<Record<string, number>>({});
    const [loading, setLoading] = useState(true);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const [awardFor, setAwardFor] = useState<ClubBadge | null>(null);
    const myName = nameOf(user);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const list = await listClubBadges(club.clubId);
            setBadges(list);
            const counts = await Promise.all(list.map((b) => listAwards(b.badgeId).then((a) => [b.badgeId, a.length] as const).catch(() => [b.badgeId, 0] as const)));
            setAwardCounts(Object.fromEntries(counts));
        } catch (e) {
            console.error(e);
            showToast('Could not load badges.', 'error');
        } finally {
            setLoading(false);
        }
    }, [club.clubId, showToast]);
    useEffect(() => { load(); }, [load]);

    const setDesign = (patch: Partial<BadgeDesign>) => setDraft((d) => (d ? { ...d, design: { ...d.design, ...patch } } : d));

    const save = async () => {
        if (!draft) return;
        if (!draft.name.trim()) { showToast('Give the badge a name.', 'error'); return; }
        if (draft.design.mode === 'image' && !draft.design.imageUrl) { showToast('Upload the badge image, or switch to "Design it".', 'error'); return; }
        setSaving(true);
        try {
            await saveClubBadge({ ...draft, clubId: club.clubId, clubName: club.name, createdBy: user.userId });
            showToast(draft.badgeId ? 'Badge updated.' : 'Badge created. Award it whenever students earn it.', 'success');
            setDraft(null);
            load();
        } catch (e: any) {
            showToast(e?.code === 'permission-denied' ? 'Only this club\'s officers can manage its badges.' : e?.message || 'Could not save.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const onImage = async (f?: File) => {
        if (!f) return;
        setUploading(true);
        try {
            const up = await uploadImage(f, `clubs/${club.clubId}/badges`, { maxDimension: 512 });
            setDesign({ mode: 'image', imageUrl: up.url });
        } catch (e: any) {
            showToast(e?.message || 'Upload failed.', 'error');
        } finally {
            setUploading(false);
        }
    };

    const remove = async (b: ClubBadge) => {
        if (!window.confirm(`Delete the "${b.name}" badge? Students keep any copies they were already awarded.`)) return;
        try { await deleteClubBadge(b.badgeId); setBadges((x) => x.filter((y) => y.badgeId !== b.badgeId)); showToast('Badge deleted.', 'success'); }
        catch (e: any) { showToast(e?.message || 'Could not delete.', 'error'); }
    };

    const card = { background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '16px', boxShadow: 'var(--pop-shadow)', p: 2.5 };

    return (
        <Box>
            <Box sx={{ ...card, mb: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                <Box sx={{ flex: 1, minWidth: 240 }}>
                    <Typography sx={{ fontWeight: 600 }}>Club badges</Typography>
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        Task badges go to everyone who completes a task (e.g. attends 2 of your events). Special badges, like Top Performer of the Month, go to the students you choose.
                    </Typography>
                </Box>
                <Button variant="contained" startIcon={<Add />} onClick={() => setDraft(blankDraft())}>Create badge</Button>
            </Box>

            {loading ? <CircularProgress size={24} /> : badges.length === 0 ? (
                <Alert severity="info">No badges yet. Create your first one, for example "Event Explorer: attend 2 events".</Alert>
            ) : (
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 2 }}>
                    {badges.map((b) => (
                        <Box key={b.badgeId} sx={{ ...card, p: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 1 }}>
                            <BadgeArt design={b.design} size={92} title={b.name} />
                            <Typography sx={{ fontWeight: 600 }}>{b.name}</Typography>
                            <Chip size="small" icon={b.kind === 'TASK' ? <TaskAlt /> : <EmojiEvents />}
                                label={b.kind === 'TASK' && b.task ? TASK_LABELS[b.task.type](b.task.count) : 'Special award'} sx={{ maxWidth: '100%' }} />
                            {b.description && <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{b.description}</Typography>}
                            <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Awarded {awardCounts[b.badgeId] || 0} time(s)</Typography>
                            <Box sx={{ display: 'flex', gap: 0.5, mt: 'auto', pt: 1 }}>
                                <Button size="small" variant="contained" onClick={() => setAwardFor(b)}>Award</Button>
                                <Tooltip title="Edit"><IconButton aria-label={`Edit ${b.name}`} size="small" onClick={() => setDraft({ ...b })}><Edit fontSize="small" /></IconButton></Tooltip>
                                <Tooltip title="Delete"><IconButton aria-label={`Delete ${b.name}`} size="small" onClick={() => remove(b)}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}

            {/* Badge editor */}
            <Dialog open={!!draft} onClose={() => !saving && setDraft(null)} fullWidth maxWidth="md">
                <DialogTitle sx={{ fontWeight: 600, display: 'flex', alignItems: 'center' }}>
                    <Box sx={{ flex: 1 }}>{draft?.badgeId ? 'Edit badge' : 'Create a badge'}</Box>
                    <IconButton aria-label="Close" onClick={() => setDraft(null)}><Close /></IconButton>
                </DialogTitle>
                {draft && (
                    <DialogContent dividers>
                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 220px' }, gap: 3 }}>
                            <Stack spacing={2}>
                                <ToggleButtonGroup exclusive size="small" value={draft.kind} onChange={(_, v) => v && setDraft({ ...draft, kind: v, task: v === 'TASK' ? draft.task || { type: 'ATTEND_EVENTS', count: 2 } : undefined })}>
                                    <ToggleButton value="TASK"><TaskAlt fontSize="small" sx={{ mr: 0.7 }} /> Task badge</ToggleButton>
                                    <ToggleButton value="SPECIAL"><EmojiEvents fontSize="small" sx={{ mr: 0.7 }} /> Special award</ToggleButton>
                                </ToggleButtonGroup>

                                {draft.kind === 'TASK' ? (
                                    <>
                                        <Box sx={{ display: 'flex', gap: 0.7, flexWrap: 'wrap' }}>
                                            {TASK_PRESETS.map((p) => (
                                                <Chip key={p.name} label={`${p.icon} ${p.name}`} onClick={() => setDraft({ ...draft, name: p.name, task: { type: p.type, count: p.count }, description: TASK_LABELS[p.type](p.count) + '.', design: { ...draft.design, icon: p.icon } })} />
                                            ))}
                                        </Box>
                                        <Stack direction="row" spacing={1.5}>
                                            <TextField select size="small" label="Task" value={draft.task?.type || 'ATTEND_EVENTS'} onChange={(e) => setDraft({ ...draft, task: { type: e.target.value as BadgeTaskType, count: draft.task?.count || 2 } })} sx={{ flex: 2 }}>
                                                <MenuItem value="ATTEND_EVENTS">Attend the club's events</MenuItem>
                                                <MenuItem value="GIVE_FEEDBACK">Give feedback on events</MenuItem>
                                            </TextField>
                                            <TextField size="small" type="number" label="How many" value={draft.task?.count || 1} inputProps={{ min: 1, max: 100 }}
                                                onChange={(e) => setDraft({ ...draft, task: { type: draft.task?.type || 'ATTEND_EVENTS', count: Math.max(1, Number(e.target.value) || 1) } })} sx={{ flex: 1 }} />
                                        </Stack>
                                    </>
                                ) : (
                                    <Box sx={{ display: 'flex', gap: 0.7, flexWrap: 'wrap' }}>
                                        {SPECIAL_PRESETS.map((p) => (
                                            <Chip key={p.name} label={`${p.icon} ${p.name}`} onClick={() => setDraft({ ...draft, name: p.name, description: p.description, design: { ...draft.design, mode: 'designed', icon: p.icon, color: p.color, color2: p.color2, shape: p.shape } })} />
                                        ))}
                                    </Box>
                                )}

                                <TextField size="small" label="Badge name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} inputProps={{ maxLength: 60 }} />
                                <TextField size="small" label="Description (optional)" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} inputProps={{ maxLength: 200 }} />

                                <ToggleButtonGroup exclusive size="small" value={draft.design.mode} onChange={(_, v) => v && setDesign({ mode: v })}>
                                    <ToggleButton value="designed"><Palette fontSize="small" sx={{ mr: 0.7 }} /> Design it</ToggleButton>
                                    <ToggleButton value="image"><CloudUpload fontSize="small" sx={{ mr: 0.7 }} /> Upload image</ToggleButton>
                                </ToggleButtonGroup>

                                {draft.design.mode === 'designed' ? (
                                    <>
                                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, width: 60 }}>Shape</Typography>
                                            {SHAPES.map((sh) => (
                                                <Box key={sh} role="button" tabIndex={0} aria-label={`${sh} shape`} aria-pressed={draft.design.shape === sh} onClick={() => setDesign({ shape: sh })}
                                                    sx={{ p: 0.5, borderRadius: '10px', cursor: 'pointer', border: draft.design.shape === sh ? '2px solid var(--indigo)' : '2px solid transparent' }}>
                                                    <BadgeArt design={{ ...draft.design, mode: 'designed', shape: sh, label: '' }} size={40} />
                                                </Box>
                                            ))}
                                        </Box>
                                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, width: 60 }}>Colours</Typography>
                                            {PALETTES.map(([a, b]) => (
                                                <Box key={a} role="button" tabIndex={0} aria-label={`Colours ${a} and ${b}`} onClick={() => setDesign({ color: a, color2: b })}
                                                    sx={{ display: 'flex', width: 40, height: 24, borderRadius: '7px', overflow: 'hidden', cursor: 'pointer', border: draft.design.color === a ? '1px solid var(--line-strong)' : '2px solid var(--border-light)' }}>
                                                    <Box sx={{ flex: 1, background: b }} /><Box sx={{ flex: 1, background: a }} />
                                                </Box>
                                            ))}
                                            <input type="color" aria-label="Main colour" value={draft.design.color} onChange={(e) => setDesign({ color: e.target.value })} style={{ width: 34, height: 26, border: 'none', background: 'none' }} />
                                            <input type="color" aria-label="Light colour" value={draft.design.color2} onChange={(e) => setDesign({ color2: e.target.value })} style={{ width: 34, height: 26, border: 'none', background: 'none' }} />
                                        </Box>
                                        <Box sx={{ display: 'flex', gap: 0.3, flexWrap: 'wrap', alignItems: 'center' }}>
                                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, width: 60 }}>Icon</Typography>
                                            {ICONS.map((ic) => (
                                                <Box key={ic} component="button" type="button" aria-label={`Icon ${ic}`} onClick={() => setDesign({ icon: ic })}
                                                    sx={{ fontSize: '1.3rem', border: draft.design.icon === ic ? '2px solid var(--indigo)' : '2px solid transparent', borderRadius: '8px', background: 'transparent', cursor: 'pointer', p: 0.2, lineHeight: 1.2 }}>{ic}</Box>
                                            ))}
                                        </Box>
                                        <TextField size="small" label="Ribbon text (optional, e.g. NOV 2026)" value={draft.design.label} onChange={(e) => setDesign({ label: e.target.value })} inputProps={{ maxLength: 18 }} />
                                    </>
                                ) : (
                                    <Box>
                                        <input ref={fileRef} hidden type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { onImage(e.target.files?.[0]); e.target.value = ''; }} />
                                        <Button variant="outlined" startIcon={uploading ? <CircularProgress size={16} /> : <CloudUpload />} disabled={uploading} onClick={() => fileRef.current?.click()}>
                                            {draft.design.imageUrl ? 'Replace image' : 'Choose image from your computer'}
                                        </Button>
                                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', mt: 0.8 }}>PNG with a transparent background looks best. Square images, up to 40 MB.</Typography>
                                    </Box>
                                )}
                            </Stack>

                            <Box sx={{ textAlign: 'center' }}>
                                <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', color: 'var(--text-muted)', mb: 1 }}>Preview</Typography>
                                <Box sx={{ display: 'flex', justifyContent: 'center', p: 2, borderRadius: '14px', background: 'var(--paper)', border: '1.5px solid var(--border-light)' }}>
                                    <BadgeArt design={draft.design} size={150} title={draft.name || 'Badge'} />
                                </Box>
                                <Typography sx={{ fontWeight: 600, mt: 1 }}>{draft.name || 'Badge name'}</Typography>
                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{club.name}</Typography>
                            </Box>
                        </Box>
                    </DialogContent>
                )}
                <DialogActions>
                    <Button onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
                    <Button variant="contained" onClick={save} disabled={saving || uploading}>{saving ? 'Saving…' : 'Save badge'}</Button>
                </DialogActions>
            </Dialog>

            {awardFor && (
                <AwardDialog club={club} badge={awardFor} by={{ userId: user.userId, name: myName }}
                    onClose={(changed) => { setAwardFor(null); if (changed) load(); }} />
            )}
        </Box>
    );
};

/** Award a badge: task badges show who qualifies; special badges let you pick students for a month. */
const AwardDialog: React.FC<{ club: Club; badge: ClubBadge; by: { userId: string; name: string }; onClose: (changed: boolean) => void }> = ({ club, badge, by, onClose }) => {
    const { showToast } = useToast();
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [changed, setChanged] = useState(false);
    const [awards, setAwards] = useState<BadgeAward[]>([]);
    const [qualifiers, setQualifiers] = useState<Array<{ userId: string; name: string; count: number }>>([]);
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [members, setMembers] = useState<User[]>([]);
    const [chosen, setChosen] = useState<User[]>([]);
    const [period, setPeriod] = useState(currentPeriod());

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            const a = await listAwards(badge.badgeId);
            setAwards(a);
            if (badge.kind === 'TASK') {
                const q = await findQualifiers(club, badge);
                setQualifiers(q);
                setPicked(new Set(q.map((x) => x.userId)));
            } else if (members.length === 0) {
                const ids = Array.from(new Set(club.memberIds || []));
                setMembers((ids.length ? await userRepository.getUsersByIds(ids) : []).filter((u) => u.role === 'STUDENT' || !u.role));
            }
        } catch (e) {
            console.error(e);
            showToast('Could not check who qualifies.', 'error');
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [badge.badgeId]);
    useEffect(() => { refresh(); }, [refresh]);

    const alreadyThisMonth = useMemo(() => new Set(awards.filter((a) => a.period === period).map((a) => a.userId)), [awards, period]);

    const give = async () => {
        const list = badge.kind === 'TASK'
            ? qualifiers.filter((q) => picked.has(q.userId)).map((q) => ({ userId: q.userId, name: q.name }))
            : chosen.filter((u) => !alreadyThisMonth.has(u.userId)).map((u) => ({ userId: u.userId, name: nameOf(u) }));
        if (list.length === 0) { showToast('Pick at least one student.', 'error'); return; }
        setBusy(true);
        try {
            const n = await awardBadge(badge, list, by, badge.kind === 'SPECIAL' ? period : undefined);
            showToast(`Awarded "${badge.name}" to ${n} student(s). They've been notified.`, 'success');
            setChanged(true);
            setChosen([]);
            refresh();
        } catch (e: any) {
            showToast(e?.code === 'permission-denied' ? 'Could not award: someone may already have this badge.' : e?.message || 'Could not award.', 'error');
        } finally {
            setBusy(false);
        }
    };

    const revoke = async (a: BadgeAward) => {
        if (!window.confirm(`Take back "${badge.name}" from ${a.studentName || 'this student'}?`)) return;
        try { await revokeAward(a.id); setAwards((x) => x.filter((y) => y.id !== a.id)); setChanged(true); }
        catch (e: any) { showToast(e?.message || 'Could not remove.', 'error'); }
    };

    return (
        <Dialog open onClose={() => !busy && onClose(changed)} fullWidth maxWidth="sm">
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <BadgeArt design={badge.design} size={44} title={badge.name} />
                <Box sx={{ flex: 1 }}>
                    <Typography sx={{ fontWeight: 600 }}>Award "{badge.name}"</Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{badge.kind === 'TASK' && badge.task ? TASK_LABELS[badge.task.type](badge.task.count) : 'Special award: pick the winners'}</Typography>
                </Box>
                <IconButton aria-label="Close" onClick={() => onClose(changed)}><Close /></IconButton>
            </DialogTitle>
            <DialogContent dividers>
                {loading ? <Box sx={{ py: 3, textAlign: 'center' }}><CircularProgress size={26} /><Typography sx={{ mt: 1, fontSize: '0.85rem', color: 'var(--text-muted)' }}>Checking your club's events…</Typography></Box> : badge.kind === 'TASK' ? (
                    qualifiers.length === 0 ? (
                        <Alert severity="info">Nobody new has completed this task yet.</Alert>
                    ) : (
                        <>
                            <Typography sx={{ fontSize: '0.85rem', mb: 1 }}><b>{qualifiers.length}</b> student(s) completed the task and don't have this badge yet:</Typography>
                            <Box sx={{ maxHeight: 280, overflowY: 'auto', border: '1.5px solid var(--border-light)', borderRadius: '10px' }}>
                                {qualifiers.map((q) => (
                                    <Box key={q.userId} component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.3, cursor: 'pointer', '&:hover': { background: 'var(--paper)' } }}>
                                        <Checkbox size="small" checked={picked.has(q.userId)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(q.userId); else n.delete(q.userId); return n; })} />
                                        <Typography sx={{ flex: 1, fontSize: '0.88rem', fontWeight: 600 }}>{q.name}</Typography>
                                        <Chip size="small" label={`${q.count} ${badge.task?.type === 'GIVE_FEEDBACK' ? 'feedback' : 'events'}`} />
                                    </Box>
                                ))}
                            </Box>
                        </>
                    )
                ) : (
                    <Stack spacing={2}>
                        <TextField size="small" type="month" label="For month" value={period} onChange={(e) => setPeriod(e.target.value || currentPeriod())} InputLabelProps={{ shrink: true }} sx={{ maxWidth: 220 }} />
                        <Autocomplete multiple options={members} value={chosen} onChange={(_, v) => setChosen(v)}
                            getOptionLabel={(u) => `${nameOf(u)}${u.profile?.collegeId ? ` (${u.profile.collegeId})` : ''}`}
                            isOptionEqualToValue={(a, b) => a.userId === b.userId}
                            getOptionDisabled={(u) => alreadyThisMonth.has(u.userId)}
                            renderInput={(params) => <TextField {...params} size="small" label="Winner(s) from your club" placeholder="Type a name" />}
                            noOptionsText="No club members found" />
                        {alreadyThisMonth.size > 0 && <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Already awarded for {monthLabel(period)}: {awards.filter((a) => a.period === period).map((a) => a.studentName).join(', ')}</Typography>}
                    </Stack>
                )}

                {awards.length > 0 && (
                    <Box sx={{ mt: 2.5 }}>
                        <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', color: 'var(--text-muted)', mb: 0.8 }}>Already awarded ({awards.length})</Typography>
                        <Box sx={{ display: 'flex', gap: 0.7, flexWrap: 'wrap' }}>
                            {awards.slice(0, 60).map((a) => (
                                <Chip key={a.id} size="small" label={`${a.studentName || 'Student'}${a.period ? ` · ${monthLabel(a.period)}` : ''}`} onDelete={() => revoke(a)} />
                            ))}
                        </Box>
                    </Box>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={() => onClose(changed)} disabled={busy}>Close</Button>
                <Button variant="contained" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <EmojiEvents />} onClick={give}
                    disabled={busy || loading || (badge.kind === 'TASK' ? picked.size === 0 : chosen.length === 0)}>
                    {badge.kind === 'TASK' ? `Award to ${picked.size}` : `Award to ${chosen.length}`}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
