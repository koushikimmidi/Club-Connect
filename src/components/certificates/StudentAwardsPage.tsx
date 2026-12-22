import React, { useEffect, useMemo, useState } from 'react';
import { Avatar, Box, Button, Chip, Dialog, DialogContent, IconButton, LinearProgress, MenuItem, Tab, Tabs, TextField, Typography } from '@mui/material';
import { keyframes } from '@mui/system';
import { AutoAwesome, CardMembership, Close, Download, EmojiEvents, Groups, Lock, MilitaryTech, QrCode2, Share, TipsAndUpdates, VerifiedUser } from '@mui/icons-material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Certificate, Club } from '../../types';
import { certificateRepository } from '../../repositories/certificateRepository';
import { downloadCertificate } from '../../services/certificateTemplateService';
import { BadgeAward, ClubBadge, listClubBadges, listStudentBadges, monthLabel, TASK_LABELS } from '../../services/clubBadgeService';
import { clubService } from '../../services/clubService';
import { InteractiveBadge } from '../badges/InteractiveBadge';
import { PageLoader } from '../shared/PageLoader';

const ms = (t: any) => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() : 0);
const dateStr = (t: any) => (ms(t) ? new Date(ms(t)).toLocaleDateString([], { dateStyle: 'medium' }) : '');
/** Club names copied onto awards can differ in spacing/case, so compare a cleaned-up version. */
const norm = (s?: string) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
const rise = keyframes`from{transform:translateY(14px);opacity:0}to{transform:none;opacity:1}`;
const CLUB_COLORS = ['#A3133F', '#B42318', '#0ea5e9', '#2F7A52', '#B07A12', '#BC2A52', '#D5587A'];
const colorFor = (key: string) => CLUB_COLORS[Array.from(key).reduce((a, c) => a + c.charCodeAt(0), 0) % CLUB_COLORS.length];

type ClubGroup = { key: string; name: string; logo?: string };

/**
 * Student → Badges & Certificates. Summary tiles, then two tabs. Everything is grouped under one heading per club
 * (by club ID for badges, by cleaned-up club name for certificates). A side column shows the latest award,
 * badges still to earn in your clubs, and tips.
 */
export const StudentAwardsPage: React.FC = () => {
    const { user } = useAuth();
    const { showToast } = useToast();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const tab = params.get('tab') === 'certificates' ? 'certificates' : 'badges';
    const [badges, setBadges] = useState<BadgeAward[]>([]);
    const [certs, setCerts] = useState<Certificate[]>([]);
    const [myClubs, setMyClubs] = useState<Club[]>([]);
    const [toEarn, setToEarn] = useState<ClubBadge[]>([]);
    const [loading, setLoading] = useState(true);
    const [club, setClub] = useState('all');
    const [open, setOpen] = useState<BadgeAward | null>(null);

    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const [b, c, mine] = await Promise.all([
                    listStudentBadges(user.userId).catch(() => [] as BadgeAward[]),
                    certificateRepository.getCertificatesByStudent(user.userId).catch(() => [] as Certificate[]),
                    clubService.getClubsByMember(user.userId).catch(() => [] as Club[]),
                ]);
                if (cancelled) return;
                setBadges(b);
                setCerts((c || []).sort((x, y) => ms(y.generatedAt) - ms(x.generatedAt)));
                setMyClubs(mine || []);
                // Badges still to earn in your clubs (quiz badges are one-offs, so they're left out).
                const have = new Set(b.map((x) => x.badgeId));
                const lists = await Promise.all((mine || []).slice(0, 8).map((cl) => listClubBadges(cl.clubId).catch(() => [] as ClubBadge[])));
                if (!cancelled) setToEarn(lists.flat().filter((x) => !have.has(x.badgeId) && !x.badgeId.startsWith('quiz_')));
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [user]);

    // One entry per club, whether it appears in badges, certificates or your memberships.
    const groups = useMemo(() => {
        const byKey = new Map<string, ClubGroup>();
        const nameToKey = new Map<string, string>();
        const add = (key: string, name: string, logo?: string) => {
            const g = byKey.get(key);
            if (g) { if (!g.logo && logo) g.logo = logo; return; }
            byKey.set(key, { key, name: name.trim() || 'Other', logo });
            if (norm(name)) nameToKey.set(norm(name), key);
        };
        myClubs.forEach((c) => add(c.clubId, c.name, c.logo));
        badges.forEach((b) => add(b.clubId || `name:${norm(b.clubName)}`, b.clubName || 'Other'));
        certs.forEach((c) => {
            const n = c.clubName || c.organizerSignature || 'Other';
            if (!nameToKey.has(norm(n))) add(`name:${norm(n)}`, n);
        });
        return { byKey, nameToKey };
    }, [myClubs, badges, certs]);

    const badgeKey = (b: BadgeAward) => b.clubId || `name:${norm(b.clubName)}`;
    const certKey = (c: Certificate) => { const n = c.clubName || c.organizerSignature || 'Other'; return groups.nameToKey.get(norm(n)) || `name:${norm(n)}`; };
    const clubInfo = (key: string): ClubGroup => groups.byKey.get(key) || { key, name: 'Other' };

    const shownBadges = club === 'all' ? badges : badges.filter((b) => badgeKey(b) === club);
    const shownCerts = club === 'all' ? certs : certs.filter((c) => certKey(c) === club);
    const shownToEarn = club === 'all' ? toEarn : toEarn.filter((b) => b.clubId === club);
    const dropdownClubs = useMemo(() => {
        const used = new Set([...badges.map(badgeKey), ...certs.map(certKey)]);
        return Array.from(used).map(clubInfo).sort((a, b) => a.name.localeCompare(b.name));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [badges, certs, groups]);

    const groupBy = <T,>(items: T[], key: (x: T) => string) => {
        const m = new Map<string, T[]>();
        items.forEach((x) => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k)!.push(x); });
        return Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length || clubInfo(a[0]).name.localeCompare(clubInfo(b[0]).name));
    };

    const download = async (c: Certificate) => {
        try { await downloadCertificate(c); showToast('Certificate downloaded.', 'success'); }
        catch (e) { console.error(e); showToast('Could not create the certificate PDF.', 'error'); }
    };
    const share = (c: Certificate) => {
        const url = `${window.location.origin}/verify/${c.certificateId}`;
        if (navigator.share) navigator.share({ title: c.eventName, url }).catch(() => undefined);
        else navigator.clipboard.writeText(url).then(() => showToast('Verification link copied.', 'success')).catch(() => showToast('Could not copy the link.', 'error'));
    };

    const card = { background: 'var(--bg-card)', border: '1px solid var(--line-strong)', borderRadius: '18px', boxShadow: 'var(--pop-shadow-sm)' };
    const panelTitle = (icon: React.ReactNode, text: string) => (
        <Typography sx={{ fontWeight: 600, fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: 0.8, mb: 1.4 }}>{icon}{text}</Typography>
    );

    const clubHeader = (key: string, n: number, noun: string) => {
        const info = clubInfo(key);
        const color = colorFor(key);
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.4, px: 2, py: 1.4, borderBottom: '1px solid var(--line-strong)', background: `linear-gradient(90deg, ${color}22, transparent 70%)` }}>
                <Avatar src={info.logo} alt={info.name} sx={{ width: 38, height: 38, bgcolor: color, fontWeight: 600, border: '1px solid var(--line-strong)' }}>{info.name[0]?.toUpperCase()}</Avatar>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontWeight: 600, fontSize: '1.05rem', lineHeight: 1.2 }}>{info.name}</Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{n} {noun}{n === 1 ? '' : 's'}</Typography>
                </Box>
                {club === 'all' && <Button size="small" onClick={() => setClub(key)} sx={{ textTransform: 'none', fontWeight: 600 }}>Only this club</Button>}
            </Box>
        );
    };

    const badgeTile = (b: BadgeAward, i: number) => (
        <Box key={b.id} role="button" tabIndex={0} onClick={() => setOpen(b)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(b); }}
            sx={{
                p: 2, borderRadius: '14px', border: '1px solid var(--line-strong)', background: 'var(--bg-card)', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 0.8,
                cursor: 'pointer', animation: `${rise} .35s ease ${Math.min(i, 8) * 0.05}s both`, transition: 'transform .18s, box-shadow .18s',
                '&:hover': { transform: 'translateY(-4px) rotate(-1deg)', boxShadow: 'var(--pop-shadow-sm)' },
            }}>
            <InteractiveBadge design={b.design} size={80} title={b.badgeName} spinOnClick={false} />
            <Typography sx={{ fontWeight: 600, fontSize: '0.88rem', lineHeight: 1.2 }}>{b.badgeName}</Typography>
            <Chip size="small" label={b.kind === 'TASK' ? 'Task' : 'Special'} sx={{ height: 20, fontSize: '0.65rem', fontWeight: 600, background: b.kind === 'TASK' ? 'rgba(16,185,129,.15)' : 'rgba(168,85,247,.15)' }} />
            <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{b.period ? monthLabel(b.period) : dateStr(b.earnedAt)}</Typography>
        </Box>
    );

    const badgeSection = (key: string, list: BadgeAward[], gi: number) => (
        <Box key={key} sx={{ ...card, overflow: 'hidden', mb: 2.5, animation: `${rise} .35s ease ${gi * 0.06}s both` }}>
            {clubHeader(key, list.length, 'badge')}
            <Box sx={{ p: { xs: 1.4, sm: 2 }, display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(auto-fill, minmax(150px, 1fr))' }, gap: { xs: 1.2, sm: 1.6 } }}>
                {list.map(badgeTile)}
            </Box>
        </Box>
    );

    const certRow = (c: Certificate, i: number) => (
        <Box key={c.certificateId} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.6, flexWrap: 'wrap', borderTop: i ? '1.5px dashed var(--border-light, #e2e8f0)' : 'none', animation: `${rise} .35s ease ${Math.min(i, 8) * 0.05}s both` }}>
            <Box sx={{ width: 52, height: 40, borderRadius: '8px', display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, var(--sun-soft), #fff)', border: '1px solid var(--line-strong)', flexShrink: 0, position: 'relative' }}>
                <CardMembership fontSize="small" />
            </Box>
            <Box sx={{ minWidth: 180, flex: 1 }}>
                <Typography sx={{ fontWeight: 600, lineHeight: 1.25 }}>{c.eventName || 'Certificate of Participation'}</Typography>
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 0.6, flexWrap: 'wrap' }}>
                    {dateStr(c.eventDate || c.generatedAt)}
                    {c.verificationCode && <><span>·</span><VerifiedUser sx={{ fontSize: 13 }} /> {c.verificationCode}</>}
                </Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" variant="contained" startIcon={<Download />} onClick={() => download(c)}>Download</Button>
                <Button size="small" variant="outlined" startIcon={<Share />} onClick={() => share(c)}>Share</Button>
            </Box>
        </Box>
    );

    const certSection = (key: string, list: Certificate[], gi: number) => (
        <Box key={key} sx={{ ...card, overflow: 'hidden', mb: 2.5, animation: `${rise} .35s ease ${gi * 0.06}s both` }}>
            {clubHeader(key, list.length, 'certificate')}
            <Box sx={{ px: 0.5 }}>{list.map(certRow)}</Box>
        </Box>
    );

    const empty = (icon: React.ReactNode, title: string, text: string, action?: React.ReactNode) => (
        <Box sx={{ ...card, p: { xs: 3, md: 5 }, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 64, height: 64, borderRadius: '18px', display: 'grid', placeItems: 'center', background: 'var(--sun-soft)', border: '1px solid var(--line-strong)', mb: 1, '& svg': { fontSize: 32 } }}>{icon}</Box>
            <Typography sx={{ fontWeight: 600, fontSize: '1.1rem' }}>{title}</Typography>
            <Typography sx={{ color: 'var(--text-secondary)', maxWidth: 420 }}>{text}</Typography>
            {action}
        </Box>
    );

    // ── side column ──
    const latestBadge = shownBadges[0];
    const latestCert = shownCerts[0];
    const perClub = (tab === 'badges' ? groupBy(shownBadges, badgeKey) : groupBy(shownCerts, certKey)).slice(0, 5);
    const maxPer = Math.max(1, ...perClub.map(([, l]) => l.length));

    const side = (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            {tab === 'badges' && latestBadge && (
                <Box role="button" tabIndex={0} onClick={() => setOpen(latestBadge)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(latestBadge); }}
                    sx={{ ...card, p: 2.2, cursor: 'pointer', textAlign: 'center', background: 'linear-gradient(160deg, var(--sun-soft), var(--bg-card) 65%)', position: 'relative', overflow: 'hidden' }}>
                    <Chip size="small" icon={<AutoAwesome sx={{ fontSize: 14 }} />} label="Latest badge" sx={{ fontWeight: 600, mb: 1.5, background: 'var(--bg-card)', border: '1px solid var(--line-strong)' }} />
                    <Box sx={{ display: 'flex', justifyContent: 'center', mb: 1 }}><InteractiveBadge design={latestBadge.design} size={110} title={latestBadge.badgeName} spinOnClick={false} /></Box>
                    <Typography sx={{ fontWeight: 600, fontSize: '1.05rem' }}>{latestBadge.badgeName}</Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{clubInfo(badgeKey(latestBadge)).name} · {dateStr(latestBadge.earnedAt)}</Typography>
                </Box>
            )}
            {tab === 'certificates' && latestCert && (
                <Box sx={{ ...card, p: 2.2, background: 'linear-gradient(160deg, var(--sun-soft), var(--bg-card) 65%)' }}>
                    <Chip size="small" icon={<AutoAwesome sx={{ fontSize: 14 }} />} label="Latest certificate" sx={{ fontWeight: 600, mb: 1.5, background: 'var(--bg-card)', border: '1px solid var(--line-strong)' }} />
                    <Box sx={{ border: '1px solid var(--line-strong)', borderRadius: '10px', p: 2, textAlign: 'center', background: 'var(--bg-card)', backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 10px, rgba(245,158,11,.06) 10px 20px)' }}>
                        <Typography sx={{ fontSize: '0.65rem', letterSpacing: '0.15em', fontWeight: 600, color: 'var(--text-muted)' }}>CERTIFICATE OF PARTICIPATION</Typography>
                        <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.05rem', my: 0.6 }}>{latestCert.eventName}</Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{clubInfo(certKey(latestCert)).name} · {dateStr(latestCert.eventDate || latestCert.generatedAt)}</Typography>
                    </Box>
                    <Button fullWidth size="small" variant="contained" startIcon={<Download />} onClick={() => download(latestCert)} sx={{ mt: 1.5 }}>Download</Button>
                </Box>
            )}

            {perClub.length > 0 && (
                <Box sx={{ ...card, p: 2.2 }}>
                    {panelTitle(<Groups fontSize="small" />, tab === 'badges' ? 'Badges by club' : 'Certificates by club')}
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.3 }}>
                        {perClub.map(([key, list]) => (
                            <Box key={key}>
                                <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 600, mb: 0.4 }}>
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{clubInfo(key).name}</span><span>{list.length}</span>
                                </Box>
                                <LinearProgress variant="determinate" value={(list.length / maxPer) * 100}
                                    sx={{ height: 8, borderRadius: 99, background: 'var(--paper-deep, rgba(148,163,184,.25))', '& .MuiLinearProgress-bar': { borderRadius: 99, background: colorFor(key) } }} />
                            </Box>
                        ))}
                    </Box>
                </Box>
            )}

            {tab === 'badges' && (
                <Box sx={{ ...card, p: 2.2 }}>
                    {panelTitle(<Lock fontSize="small" />, 'Badges you can still earn')}
                    {shownToEarn.length === 0 ? (
                        <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            {myClubs.length ? 'You have every badge your clubs offer right now. Nice!' : 'Join a club to see the badges it offers.'}
                        </Typography>
                    ) : (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.2 }}>
                            {shownToEarn.slice(0, 5).map((b) => (
                                <Box key={b.badgeId} sx={{ display: 'flex', alignItems: 'center', gap: 1.3 }}>
                                    <Box sx={{ flexShrink: 0 }}><InteractiveBadge design={b.design} size={44} title={b.name} locked idle={false} tilt={30} /></Box>
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography noWrap sx={{ fontWeight: 600, fontSize: '0.85rem' }}>{b.name}</Typography>
                                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                                            {b.kind === 'TASK' && b.task ? TASK_LABELS[b.task.type](b.task.count) : 'Special award from the club managers'} · {clubInfo(b.clubId).name}
                                        </Typography>
                                    </Box>
                                </Box>
                            ))}
                            {shownToEarn.length > 5 && <Typography sx={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>+{shownToEarn.length - 5} more</Typography>}
                        </Box>
                    )}
                </Box>
            )}

            <Box sx={{ ...card, p: 2.2, background: 'rgba(59,130,246,0.08)' }}>
                {panelTitle(<TipsAndUpdates fontSize="small" />, tab === 'badges' ? 'How to earn more' : 'Using your certificates')}
                <Box component="ul" sx={{ m: 0, pl: 2.2, display: 'flex', flexDirection: 'column', gap: 0.7, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {tab === 'badges' ? (<>
                        <li>Attend club events and show your attendance QR so it gets marked.</li>
                        <li>Give feedback after events. Some badges need it.</li>
                        <li>Win or come second in a live quiz for a quiz badge.</li>
                    </>) : (<>
                        <li>Each certificate has a code anyone can check at the verification link.</li>
                        <li>Use Share to send the link or add it to LinkedIn.</li>
                        <li>Certificates arrive after the club marks your attendance.</li>
                    </>)}
                </Box>
                <Button size="small" startIcon={tab === 'badges' ? <EmojiEvents /> : <QrCode2 />} onClick={() => navigate(tab === 'badges' ? '/leaderboard' : '/events')} sx={{ mt: 1.2, textTransform: 'none', fontWeight: 600 }}>
                    {tab === 'badges' ? 'See the leaderboard' : 'Find events to attend'}
                </Button>
            </Box>
        </Box>
    );

    const tile = (icon: React.ReactNode, value: number | string, label: string, bg: string, onClick?: () => void) => (
        <Box role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onClick={onClick} onKeyDown={(e) => { if (onClick && e.key === 'Enter') onClick(); }}
            sx={{ ...card, p: 1.8, display: 'flex', alignItems: 'center', gap: 1.4, background: bg, cursor: onClick ? 'pointer' : 'default', transition: 'transform .15s', '&:hover': onClick ? { transform: 'translateY(-3px)' } : undefined }}>
            <Box sx={{ width: 44, height: 44, borderRadius: '12px', display: 'grid', placeItems: 'center', background: 'var(--bg-card)', border: '1px solid var(--line-strong)', flexShrink: 0 }}>{icon}</Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.5rem', lineHeight: 1 }}>{value}</Typography>
                <Typography noWrap sx={{ fontSize: '0.75rem', color: 'var(--text-secondary)', mt: 0.3 }}>{label}</Typography>
            </Box>
        </Box>
    );
    const clubsWithAwards = new Set([...badges.map(badgeKey), ...certs.map(certKey)]).size;
    const specials = badges.filter((b) => b.kind !== 'TASK').length;

    return (
        <Box sx={{ maxWidth: 1240, mx: 'auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 2, flexWrap: 'wrap', mb: 2.5 }}>
                <Box sx={{ flex: 1, minWidth: 240 }}>
                    <Typography variant="h4" sx={{ fontWeight: 600 }}>Badges & Certificates</Typography>
                    <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Badges your clubs awarded you and your event certificates.</Typography>
                </Box>
                <TextField select size="small" label="Club" value={club} onChange={(e) => setClub(e.target.value)} sx={{ minWidth: 220 }}>
                    <MenuItem value="all">All clubs (overall)</MenuItem>
                    {dropdownClubs.map((c) => <MenuItem key={c.key} value={c.key}>{c.name}</MenuItem>)}
                </TextField>
            </Box>

            {!loading && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: 'repeat(4, minmax(0,1fr))' }, gap: 1.6, mb: 2.5 }}>
                    {tile(<MilitaryTech />, badges.length, badges.length === 1 ? 'badge earned' : 'badges earned', 'rgba(168,85,247,0.12)', () => setParams({}, { replace: true }))}
                    {tile(<CardMembership />, certs.length, certs.length === 1 ? 'certificate' : 'certificates', 'var(--sun-soft)', () => setParams({ tab: 'certificates' }, { replace: true }))}
                    {tile(<AutoAwesome />, specials, specials === 1 ? 'special award' : 'special awards', 'rgba(236,72,153,0.12)')}
                    {tile(<Groups />, clubsWithAwards, clubsWithAwards === 1 ? 'club' : 'clubs', 'rgba(16,185,129,0.12)')}
                </Box>
            )}

            <Tabs value={tab} onChange={(_, v) => setParams(v === 'certificates' ? { tab: 'certificates' } : {}, { replace: true })} sx={{ mb: 2 }}>
                <Tab value="badges" icon={<MilitaryTech />} iconPosition="start" label={`Badges (${shownBadges.length})`} />
                <Tab value="certificates" icon={<CardMembership />} iconPosition="start" label={`Certificates (${shownCerts.length})`} />
            </Tabs>

            {loading ? <PageLoader inline minHeight={200} /> : (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0,1fr) 340px' }, gap: 2.5, alignItems: 'start' }}>
                    <Box>
                        {tab === 'badges' ? (
                            shownBadges.length === 0
                                ? empty(<MilitaryTech />, club === 'all' ? 'No badges yet' : `No badges from ${clubInfo(club).name} yet`, 'Club managers award badges for completing tasks, like attending events, and for special achievements such as winning a live quiz.')
                                : groupBy(shownBadges, badgeKey).map(([key, list], gi) => badgeSection(key, list, gi))
                        ) : (
                            shownCerts.length === 0
                                ? empty(<CardMembership />, club === 'all' ? 'No certificates yet' : `No certificates from ${clubInfo(club).name} yet`, 'You get a certificate after attending an event when the club issues them.',
                                    <Button variant="contained" onClick={() => navigate('/events')} sx={{ mt: 1 }}>Browse events</Button>)
                                : groupBy(shownCerts, certKey).map(([key, list], gi) => certSection(key, list, gi))
                        )}
                    </Box>
                    {side}
                </Box>
            )}

            <Dialog open={!!open} onClose={() => setOpen(null)} maxWidth="xs" fullWidth>
                {open && (
                    <DialogContent sx={{ textAlign: 'center', position: 'relative', pt: 4 }}>
                        <IconButton aria-label="Close" onClick={() => setOpen(null)} sx={{ position: 'absolute', top: 8, right: 8 }}><Close /></IconButton>
                        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 1, mb: 0.5 }}><InteractiveBadge design={open.design} size={170} title={open.badgeName} tilt={28} /></Box>
                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--text-muted)', mb: 1.5 }}>Move over the badge to tilt it · tap to spin</Typography>
                        <Typography sx={{ fontWeight: 600, fontSize: '1.3rem' }}>{open.badgeName}</Typography>
                        <Typography sx={{ color: 'var(--text-secondary)', mb: 1 }}>{clubInfo(badgeKey(open)).name}{open.period ? ` · ${monthLabel(open.period)}` : ''}</Typography>
                        {open.description && <Typography sx={{ fontSize: '0.9rem', mb: 1 }}>{open.description}</Typography>}
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Awarded {dateStr(open.earnedAt)}{open.awardedByName ? ` by ${open.awardedByName}` : ''}</Typography>
                    </DialogContent>
                )}
            </Dialog>
        </Box>
    );
};
