import React, { useState } from 'react';
import {
    Box, Typography, Tabs, Tab, Accordion, AccordionSummary, AccordionDetails, TextField, Button, Alert,
    ToggleButtonGroup, ToggleButton,
} from '@mui/material';
import { ExpandMore, HelpOutline, Send, BugReport, Lightbulb, QuestionAnswer } from '@mui/icons-material';
import { GlassCard } from '../shared/DesignSystem';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import { FeedbackKind, sendAppFeedback } from '../../services/appFeedbackService';
import { useSearchParams } from 'react-router-dom';
import { PageLoader } from '../shared/PageLoader';
const ModerationPanel = React.lazy(() => import('../admin/ModerationPanel').then((m) => ({ default: m.ModerationPanel })));
const AppFeedbackPanel = React.lazy(() => import('../admin/AppFeedbackPanel').then((m) => ({ default: m.AppFeedbackPanel })));

type Guide = { q: string; a: string[] };

const STUDENT: Guide[] = [
    { q: 'Fill in a form', a: ['Open Forms in the menu. New forms also show on your dashboard.', 'Answer the questions and tap Submit. Your answers are kept on your device until you send them.', 'After submitting you can see your own answers, and everyone’s totals if Student Affairs shares them. When a form is closed, it says so and no longer takes answers.'] },
    { q: 'Install ClubConnect on your phone', a: ['Android (Chrome): open the site → ⋮ menu → "Add to Home screen" / "Install app".', 'iPhone (Safari): tap Share → "Add to Home Screen".', 'It opens like an app. Turn on notifications from the banner on your dashboard to get event reminders.'] },
    { q: 'Join a club', a: ['Go to Clubs, open a club and tap Join. Joining is instant and free.', 'You can join as many clubs as you like and leave any time.'] },
    { q: 'Register (RSVP) for an event', a: ['Open the event and tap RSVP Now. You must be a member of the club that runs it.', 'If seats are full you join the waitlist automatically and see your position. When someone cancels, the first person on the waitlist gets the seat and a notification.', "Can't make it? Cancel your RSVP so someone else gets the seat."] },
    { q: 'Check in at an event', a: ['Your personal attendance QR is always on your dashboard ("My attendance QR").', 'At the event, show it to the club officer. They scan it and your attendance is marked.', 'After that, the event appears in Feedback so you can rate it. Keep your QR private: it belongs to your account.'] },
    { q: 'Certificates', a: ['If you were checked in, your certificate appears under Certificates the night after the event (and you get an email link).', 'Download it as a PDF. "Share" gives a verification link anyone can open to confirm it’s genuine.'] },
    { q: 'Badges, points and the leaderboard', a: ['Points: 10 per event attended, 50 per badge, 30 per completed challenge.', 'Badges and the leaderboard update every night. Hide yourself from the leaderboard in Settings → Privacy.'] },
    { q: 'Messages and discussions', a: ['Message people in your clubs from Messages. You can block anyone, and report messages that break the rules.', 'Each club has a Discussion tab for questions and planning.'] },
    { q: 'AI assistant', a: ['The assistant can suggest events and answer questions about ClubConnect.', 'There is a small daily limit per person; it resets around 1:30 pm IST.'] },
];

const OFFICER: Guide[] = [
    { q: 'Fill in a form', a: ['Open Forms in the menu, or tap Fill in on your dashboard. Club managers answer forms just like every student.'] },
    { q: 'Create an event (President / Vice President)', a: ['Create content → Event. Use "Write with AI" to draft the title, description and tags from a one-line idea.', 'Pick a venue and tap Check Availability. If it’s taken you get free alternative venues and times.', 'Creating the event sends the venue request to an admin. You’re notified when it’s approved or declined.'] },
    { q: 'Check students in', a: ['Event management → your event → Attendance → Launch Live Scanner.', 'Each student shows "My attendance QR" from their dashboard; point your phone camera at it. You see their name when they are checked in.', 'No phone or camera? Search by email or college ID and check them in manually.', 'Students only get the event in their Feedback list after they are checked in.'] },
    { q: 'Certificates', a: ['Certificates are issued automatically the night after the event for everyone checked in.', 'Need them sooner? Attendance screen → "Issue certificates".'] },
    { q: 'Announcements and members', a: ['Messages → Broadcast sends a message to your club members ("Draft with AI" helps write it).', 'Member management: change member roles, award badges, remove members if needed.'] },
    { q: 'Discussion, documents and sub-clubs', a: ['On your club page: pin or delete discussion topics, upload documents (PDF, Word, Excel, images up to 100 MB), and create sub-clubs.'] },
    { q: 'Challenges', a: ['Create content → Engagement → Challenge. Set a goal like "attend 3 workshops"; members see progress on their dashboard and completions are recorded nightly (+30 points).'] },
    { q: 'Reports and feedback', a: ['Reports shows attendance and real student feedback. "Summarise with AI" gives what students loved, what to improve and action items.'] },
];

const ADMIN: Guide[] = [
    { q: 'Forms', a: ['Forms → New form (or New quiz). Add questions, check it with Preview and tap Publish. Every student and club manager can then fill it in.', 'Settings: opening and closing time, time limit, one response per person, and what students see of everyone’s responses.', 'Close form stops new answers at once and tells students it is closed. Reopen it any time.', 'Responses: charts, each person’s answers, and a download for Excel.'] },
    { q: 'Daily routine (5 minutes)', a: ['Dashboard: check the numbers and pending requests.', 'Requests: approve or reject club officer applications (rejected ones are kept under Rejected).', 'Help → Reports & feedback: read bug reports from students and review reported messages.', 'Settings → System health: make sure Firestore reads stay under ~85% of the free limit and jobs ran overnight.'] },
    { q: 'Events monitoring', a: ['See every club’s events as a calendar or as Happening now / Upcoming / Completed lists. Edit or remove any event.'] },
    { q: 'Users and roles', a: ['Users: filter by role, branch, club or status, search by email, change roles, send password resets, disable accounts.'] },
    { q: 'Announcements', a: ['Messages → Announcements: send to everyone, a role or a branch, now or scheduled, optionally as a phone push.'] },
    { q: 'Settings', a: ['Settings → App settings: allowed college email domains, AI limits, and switches for AI, self check-in and emails. Settings → Activity log: who changed what.'] },
    { q: 'Certificates', a: ['Admin → Certificates: design the certificate once (with "Write with AI" for the wording) and preview it.'] },
];

const FAQ: Guide[] = [
    { q: 'I didn’t get the verification email', a: ['Check spam. On the verification screen tap "Resend". Use your college email address.'] },
    { q: 'I forgot my password', a: ['On the sign-in page enter your email and tap "Forgot Password?".'] },
    { q: 'The app looks out of date', a: ['Pull down to refresh or reload. If you see "ClubConnect was updated", tap Reload.'] },
    { q: 'Is my data private?', a: ['Only signed-in college users can use ClubConnect. Your phone number and college ID are not shown to other students. Messages are visible only to you and the other person (and admins if a message is reported).'] },
];

const GuideList: React.FC<{ items: Guide[] }> = ({ items }) => (
    <Box>
        {items.map((g) => (
            <Accordion key={g.q} disableGutters sx={{ mb: 1, borderRadius: '10px !important', '&:before': { display: 'none' }, boxShadow: 'none', border: '1px solid var(--border-light)' }}>
                <AccordionSummary expandIcon={<ExpandMore />}><Typography sx={{ fontWeight: 600 }}>{g.q}</Typography></AccordionSummary>
                <AccordionDetails>
                    <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                        {g.a.map((line) => <li key={line}><Typography sx={{ fontSize: '0.9rem', mb: 0.5 }}>{line}</Typography></li>)}
                    </Box>
                </AccordionDetails>
            </Accordion>
        ))}
    </Box>
);

export const HelpPage: React.FC = () => {
    const { user } = useAuth();
    const isOfficer = user?.role === UserRole.CLUB_OFFICER;
    const isAdmin = user?.role === UserRole.ADMINISTRATOR;
    const tabs = [
        { key: 'student', label: 'Students', items: STUDENT },
        ...(isOfficer || isAdmin ? [{ key: 'officer', label: 'Club officers', items: OFFICER }] : []),
        ...(isAdmin ? [{ key: 'admin', label: 'Admins', items: ADMIN }] : []),
        { key: 'faq', label: 'FAQ', items: FAQ },
    ];
    const [tab, setTab] = useState(isAdmin ? 2 : isOfficer ? 1 : 0);
    const [params, setParams] = useSearchParams();
    const adminSection = isAdmin && params.get('tab') !== 'guides' ? 'reports' : 'guides';
    const [kind, setKind] = useState<FeedbackKind>('BUG');
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const send = async () => {
        if (!user || message.trim().length < 5) return;
        setBusy(true);
        try {
            await sendAppFeedback(kind, message, user.role);
            setMessage('');
            setMsg({ ok: true, text: 'Thanks! The ClubConnect team will look at it.' });
        } catch (e: any) {
            setMsg({ ok: false, text: e?.message || 'Could not send. Please try again.' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box sx={{ maxWidth: isAdmin ? 1100 : 900, mx: 'auto' }}>
            <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
                <HelpOutline sx={{ color: 'var(--accent-text)', fontSize: '2rem' }} /> Help
            </Typography>
            <Typography sx={{ color: 'var(--text-muted)', mb: 3 }}>{isAdmin ? 'Problems students reported, reported messages, and guides.' : 'Quick guides for everything in ClubConnect.'}</Typography>

            {isAdmin && (
                <ToggleButtonGroup exclusive value={adminSection} onChange={(_, v) => v && setParams(v === 'reports' ? {} : { tab: 'guides' }, { replace: true })} sx={{ mb: 3, flexWrap: 'wrap' }}>
                    <ToggleButton value="reports" sx={{ textTransform: 'none', fontWeight: 600, gap: 0.8 }}><BugReport fontSize="small" /> Reports &amp; feedback</ToggleButton>
                    <ToggleButton value="guides" sx={{ textTransform: 'none', fontWeight: 600, gap: 0.8 }}><HelpOutline fontSize="small" /> Guides</ToggleButton>
                </ToggleButtonGroup>
            )}

            {adminSection === 'reports' ? (
                <React.Suspense fallback={<PageLoader inline minHeight={240} />}>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <AppFeedbackPanel />
                        <ModerationPanel />
                    </Box>
                </React.Suspense>
            ) : (<>
            <Tabs value={Math.min(tab, tabs.length - 1)} onChange={(_, v) => setTab(v)} variant="scrollable" sx={{ mb: 2 }}>
                {tabs.map((t) => <Tab key={t.key} label={t.label} sx={{ textTransform: 'none', fontWeight: 600 }} />)}
            </Tabs>
            <GuideList items={tabs[Math.min(tab, tabs.length - 1)].items} />
            </>)}

            {!isAdmin && <GlassCard sx={{ p: 3, mt: 4 }}>
                <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Report a problem or suggest an idea</Typography>
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--text-muted)', mb: 2 }}>
                    During the pilot every message is read. Mention the page and what you expected to happen.
                </Typography>
                {msg && <Alert severity={msg.ok ? 'success' : 'error'} sx={{ mb: 2 }} onClose={() => setMsg(null)}>{msg.text}</Alert>}
                <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, v) => v && setKind(v)} sx={{ mb: 1.5, flexWrap: 'wrap' }}>
                    <ToggleButton value="BUG" sx={{ textTransform: 'none' }}><BugReport fontSize="small" sx={{ mr: 0.5 }} /> Something’s broken</ToggleButton>
                    <ToggleButton value="IDEA" sx={{ textTransform: 'none' }}><Lightbulb fontSize="small" sx={{ mr: 0.5 }} /> Idea</ToggleButton>
                    <ToggleButton value="QUESTION" sx={{ textTransform: 'none' }}><QuestionAnswer fontSize="small" sx={{ mr: 0.5 }} /> Question</ToggleButton>
                </ToggleButtonGroup>
                <TextField fullWidth multiline minRows={3} placeholder="What happened?" value={message} onChange={(e) => setMessage(e.target.value)} inputProps={{ maxLength: 1500 }} />
                <Button variant="contained" startIcon={<Send />} disabled={busy || message.trim().length < 5} onClick={send} sx={{ mt: 1.5, textTransform: 'none' }}>
                    {busy ? 'Sending…' : 'Send'}
                </Button>
            </GlassCard>}
        </Box>
    );
};
