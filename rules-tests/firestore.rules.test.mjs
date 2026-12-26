// Security rules tests. Run with:
//   npx firebase emulators:exec --only firestore,storage,database --project demo-clubconnect "node --test rules-tests/"
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, collection, getDocs, query, where, runTransaction, writeBatch, serverTimestamp } from 'firebase/firestore';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-clubconnect',
    // host/port come from FIRESTORE_EMULATOR_HOST, which `firebase emulators:exec` sets.
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/admin'), { userId: 'admin', role: 'ADMINISTRATOR' });
    await setDoc(doc(db, 'users/officer'), { userId: 'officer', role: 'CLUB_OFFICER' });
    await setDoc(doc(db, 'users/student'), { userId: 'student', role: 'STUDENT', profile: { firstName: 'S' } });
    await setDoc(doc(db, 'users/other'), { userId: 'other', role: 'STUDENT' });
    await setDoc(doc(db, 'clubs/c1'), {
      name: 'Chess', officerIds: ['officer'], managerId: 'officer',
      memberIds: ['officer'], memberRoles: { officer: 'PRESIDENT' }, membersCount: 1,
    });
    await setDoc(doc(db, 'events/e1'), { clubId: 'c1', name: 'Open', registeredCount: 0, capacity: 10 });
    await setDoc(doc(db, 'clubOfficerRequests/r1'), { studentId: 'other', status: 'PENDING', clubName: 'Chess' });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

// ── privilege escalation ──
test('unauthenticated users cannot read or write users', async () => {
  await assertFails(getDoc(doc(anon(), 'users/student')));
  await assertFails(updateDoc(doc(anon(), 'users/student'), { role: 'ADMINISTRATOR' }));
});

test('student cannot promote themselves', async () => {
  await assertFails(updateDoc(doc(as('student'), 'users/student'), { role: 'ADMINISTRATOR' }));
  await assertFails(updateDoc(doc(as('student'), 'users/student'), { role: 'CLUB_OFFICER' }));
});

test('student can edit own profile but not others', async () => {
  await assertSucceeds(updateDoc(doc(as('student'), 'users/student'), { 'profile.bio': 'New', lastLogin: 1 }));
  await assertFails(updateDoc(doc(as('student'), 'users/other'), { 'profile.firstName': 'Hacked' }));
});

test('new profile must be own uid and STUDENT', async () => {
  await assertSucceeds(setDoc(doc(as('newbie'), 'users/newbie'), { userId: 'newbie', role: 'STUDENT' }));
  await assertFails(setDoc(doc(as('newbie2'), 'users/newbie2'), { userId: 'newbie2', role: 'ADMINISTRATOR' }));
  await assertFails(setDoc(doc(as('newbie3'), 'users/someoneElse'), { userId: 'someoneElse', role: 'STUDENT' }));
});

test('admin can change roles', async () => {
  await assertSucceeds(updateDoc(doc(as('admin'), 'users/student'), { role: 'CLUB_OFFICER' }));
});

test('officer requests: create own PENDING only; cannot self-approve', async () => {
  const s = as('student');
  await assertSucceeds(addDoc(collection(s, 'clubOfficerRequests'), { studentId: 'student', status: 'PENDING' }));
  await assertFails(addDoc(collection(s, 'clubOfficerRequests'), { studentId: 'student', status: 'APPROVED' }));
  await assertFails(addDoc(collection(s, 'clubOfficerRequests'), { studentId: 'other', status: 'PENDING' }));
  await assertFails(updateDoc(doc(as('other'), 'clubOfficerRequests/r1'), { status: 'APPROVED' }));
  await assertFails(getDocs(collection(s, 'clubOfficerRequests')));
  await assertSucceeds(getDocs(collection(as('admin'), 'clubOfficerRequests')));
  await assertSucceeds(updateDoc(doc(as('admin'), 'clubOfficerRequests/r1'), { status: 'APPROVED' }));
});

// ── clubs ──
test('student can join a club as MEMBER only', async () => {
  const s = as('student');
  await assertSucceeds(updateDoc(doc(s, 'clubs/c1'), {
    memberIds: ['officer', 'student'], memberRoles: { officer: 'PRESIDENT', student: 'MEMBER' }, membersCount: 2,
  }));
});

test('student cannot join as officer, hijack club, or alter others', async () => {
  const s = as('student');
  await assertFails(updateDoc(doc(s, 'clubs/c1'), { memberRoles: { officer: 'PRESIDENT', student: 'PRESIDENT' } }));
  await assertFails(updateDoc(doc(s, 'clubs/c1'), { officerIds: ['officer', 'student'] }));
  await assertFails(updateDoc(doc(s, 'clubs/c1'), { managerId: 'student' }));
  await assertFails(updateDoc(doc(s, 'clubs/c1'), { memberRoles: {} }));
  await assertFails(updateDoc(doc(s, 'clubs/c1'), { name: 'Pwned' }));
});

test('club officer can manage own club; officer of another club cannot', async () => {
  await assertSucceeds(updateDoc(doc(as('officer'), 'clubs/c1'), { name: 'Chess Club' }));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/officer2'), { role: 'CLUB_OFFICER' }));
  await assertFails(updateDoc(doc(as('officer2'), 'clubs/c1'), { name: 'Mine' }));
});

// ── events ──
test('events: only club officers create/edit; students cannot edit events at all', async () => {
  await assertSucceeds(addDoc(collection(as('officer'), 'events'), { clubId: 'c1', name: 'New' }));
  await assertFails(addDoc(collection(as('student'), 'events'), { clubId: 'c1', name: 'Fake' }));
  await assertFails(updateDoc(doc(as('student'), 'events/e1'), { registeredCount: 1 }));
  await assertFails(updateDoc(doc(as('student'), 'events/e1'), { capacity: 9999 }));
});

const claim = (uid, seatNo, ref = uid) => {
  const db = as(uid);
  const batch = writeBatch(db);
  batch.set(doc(db, `eventRegistrations/e1_${ref}`), { eventId: 'e1', studentId: ref, status: 'CONFIRMED', seatNo, registeredAt: new Date() });
  batch.set(doc(db, `eventSeats/e1_${seatNo}`), { eventId: 'e1', seatNo, studentId: ref, claimedAt: new Date() });
  return batch.commit();
};

test('seats: confirmed RSVP only with its own seat; a seat cannot be taken twice', async () => {
  const s = as('student');
  // confirmed without a seat -> denied
  await assertFails(setDoc(doc(s, 'eventRegistrations/e1_student'), { eventId: 'e1', studentId: 'student', status: 'CONFIRMED', seatNo: 3 }));
  // for someone else -> denied
  await assertFails(claim('student', 0, 'other'));
  // proper claim -> allowed
  await assertSucceeds(claim('student', 0));
  // another student tries the same seat -> denied
  await assertFails(claim('other', 0));
  await assertSucceeds(claim('other', 1));
});

test('seats: seat numbers must be within capacity; waitlist needs no seat', async () => {
  await assertFails(claim('student', 10)); // capacity is 10 -> seats 0..9
  await assertFails(claim('student', -1));
  await assertSucceeds(setDoc(doc(as('other'), 'eventRegistrations/e1_other'), { eventId: 'e1', studentId: 'other', status: 'WAITLISTED', seatNo: null, registeredAt: new Date() }));
  // random document ids are not allowed for self-registration
  await assertFails(setDoc(doc(as('student'), 'eventRegistrations/random123'), { eventId: 'e1', studentId: 'student', status: 'WAITLISTED' }));
});

test('seats: cancelling must release the seat; promotion hands the seat to the waitlisted student', async () => {
  await assertSucceeds(claim('student', 2));
  await assertSucceeds(setDoc(doc(as('other'), 'eventRegistrations/e1_other'), { eventId: 'e1', studentId: 'other', status: 'WAITLISTED', seatNo: null, registeredAt: new Date() }));
  // cancel while keeping the seat -> denied
  await assertFails(updateDoc(doc(as('student'), 'eventRegistrations/e1_student'), { status: 'CANCELLED', seatNo: null }));
  // "other" can't promote themselves
  await assertFails(updateDoc(doc(as('other'), 'eventRegistrations/e1_other'), { status: 'CONFIRMED', seatNo: 2 }));
  // student cancels and hands the seat to other in one transaction -> allowed
  const s = as('student');
  await assertSucceeds(runTransaction(s, async (tx) => {
    tx.update(doc(s, 'eventRegistrations/e1_student'), { status: 'CANCELLED', seatNo: null });
    tx.update(doc(s, 'eventSeats/e1_2'), { studentId: 'other', claimedAt: new Date() });
    tx.update(doc(s, 'eventRegistrations/e1_other'), { status: 'CONFIRMED', seatNo: 2 });
  }));
});

test('seats: cancel and free the seat when nobody is waiting', async () => {
  await assertSucceeds(claim('student', 4));
  const s = as('student');
  const batch = writeBatch(s);
  batch.update(doc(s, 'eventRegistrations/e1_student'), { status: 'CANCELLED', seatNo: null });
  batch.delete(doc(s, 'eventSeats/e1_4'));
  await assertSucceeds(batch.commit());
  await assertFails(deleteDoc(doc(as('other'), 'eventSeats/e1_4')));
});

// ── messaging & notifications ──
test('direct messages (officers/admins): cannot spoof sender or read others', async () => {
  const s = as('officer');
  const ref = await assertSucceeds(addDoc(collection(s, 'directMessages'), { senderId: 'officer', recipientId: 'admin', content: 'hi' }));
  await assertFails(addDoc(collection(s, 'directMessages'), { senderId: 'admin', recipientId: 'officer', content: 'fake' }));
  await assertSucceeds(getDoc(doc(as('admin'), `directMessages/${ref.id}`)));
  await assertFails(getDoc(doc(as('student'), `directMessages/${ref.id}`)));
  await assertSucceeds(getDocs(query(collection(s, 'directMessages'), where('senderId', '==', 'officer'), where('recipientId', '==', 'admin'))));
});

test('notifications are private to the recipient', async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'notifications/n1'), { userId: 'other', message: 'x' }));
  await assertFails(getDoc(doc(as('student'), 'notifications/n1')));
  await assertSucceeds(getDoc(doc(as('other'), 'notifications/n1')));
  await assertSucceeds(getDocs(query(collection(as('other'), 'notifications'), where('userId', '==', 'other'))));
});

// ── venues / audit ──
test('only admins manage venues; audit logs are admin-read, append-only', async () => {
  await assertFails(setDoc(doc(as('officer'), 'venues/v1'), { name: 'Hall' }));
  await assertSucceeds(setDoc(doc(as('admin'), 'venues/v1'), { name: 'Hall' }));
  const log = await assertSucceeds(addDoc(collection(as('officer'), 'auditLogs'), { userId: 'officer', action: 'X' }));
  await assertFails(addDoc(collection(as('student'), 'auditLogs'), { userId: 'admin', action: 'forged' }));
  await assertFails(getDocs(collection(as('officer'), 'auditLogs')));
  await assertFails(updateDoc(doc(as('admin'), `auditLogs/${log.id}`), { action: 'edited' }));
});

// ── free-tier additions ──
test('leaderboard (publicStats): any signed-in user reads, only admins write', async () => {
  await assertSucceeds(setDoc(doc(as('admin'), 'publicStats/leaderboard'), { shardCount: 1 }));
  await assertSucceeds(getDoc(doc(as('student'), 'publicStats/leaderboard')));
  await assertFails(getDoc(doc(anon(), 'publicStats/leaderboard')));
  await assertFails(setDoc(doc(as('student'), 'publicStats/leaderboard'), { shardCount: 99 }));
  await assertFails(setDoc(doc(as('officer'), 'publicStats/leaderboard_0'), { rows: [] }));
});

test('config is admin-managed', async () => {
  await assertFails(setDoc(doc(as('officer'), 'config/app'), { allowedEmailDomains: [] }));
  await assertSucceeds(setDoc(doc(as('admin'), 'config/app'), { allowedEmailDomains: ['campus.edu'] }));
  await assertSucceeds(getDoc(doc(as('student'), 'config/app')));
});

test('campus domain: new profiles must use an allowed email when configured', async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'config/app'), { allowedEmailDomains: ['campus.edu'] }));
  const good = env.authenticatedContext('g1', { email: 'Asha@Campus.edu' }).firestore();
  const bad = env.authenticatedContext('b1', { email: 'someone@gmail.com' }).firestore();
  await assertSucceeds(setDoc(doc(good, 'users/g1'), { userId: 'g1', role: 'STUDENT' }));
  await assertFails(setDoc(doc(bad, 'users/b1'), { userId: 'b1', role: 'STUDENT' }));
});

test('attendance: students cannot mark themselves present; officers can', async () => {
  await assertFails(setDoc(doc(as('student'), 'attendance/e1_student'), { eventId: 'e1', studentId: 'student', method: 'QR_CODE' }));
  await assertSucceeds(setDoc(doc(as('officer'), 'attendance/e1_student'), { eventId: 'e1', studentId: 'student', method: 'QR_CODE', recordedBy: 'officer' }));
});

test('event check-in secrets are only visible to the club officers', async () => {
  await assertSucceeds(setDoc(doc(as('officer'), 'eventSecrets/e1'), { secret: 'x' }));
  await assertFails(getDoc(doc(as('student'), 'eventSecrets/e1')));
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/officer2'), { role: 'CLUB_OFFICER' }));
  await assertFails(getDoc(doc(as('officer2'), 'eventSecrets/e1')));
});

test('venue bookings: officers request as PENDING, only admins approve', async () => {
  const o = as('officer');
  await assertFails(setDoc(doc(o, 'bookings/b1'), { venueId: 'v1', clubId: 'c1', requestedBy: 'officer', status: 'CONFIRMED' }));
  await assertFails(setDoc(doc(as('student'), 'bookings/b1'), { venueId: 'v1', clubId: 'c1', requestedBy: 'student', status: 'PENDING' }));
  await assertFails(setDoc(doc(o, 'bookings/b1'), { venueId: 'v1', requestedBy: 'officer', status: 'PENDING' })); // no club: not allowed
  await assertSucceeds(setDoc(doc(o, 'bookings/b1'), { venueId: 'v1', clubId: 'c1', requestedBy: 'officer', status: 'PENDING' }));
  await assertFails(updateDoc(doc(o, 'bookings/b1'), { status: 'CONFIRMED' }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'bookings/b1'), { status: 'CONFIRMED', reviewedBy: 'admin' }));
  await assertSucceeds(updateDoc(doc(o, 'bookings/b1'), { status: 'CANCELLED' }));
});

test('events: only the President creates; other officers can edit', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/sec'), { role: 'CLUB_OFFICER' });
    await setDoc(doc(db, 'clubs/c1'), {
      name: 'Chess', officerIds: ['officer', 'sec'], managerId: null,
      memberIds: ['officer', 'sec'], memberRoles: { officer: 'PRESIDENT', sec: 'SECRETARY' },
    });
  });
  await assertSucceeds(addDoc(collection(as('officer'), 'events'), { clubId: 'c1', name: 'By president' }));
  await assertFails(addDoc(collection(as('sec'), 'events'), { clubId: 'c1', name: 'By secretary' }));
  await assertSucceeds(updateDoc(doc(as('sec'), 'events/e1'), { name: 'Renamed by secretary' }));
});

test('blocking: blocked users cannot message the blocker', async () => {
  await assertSucceeds(setDoc(doc(as('student'), 'blockedUsers/student_other'), { blockerId: 'student', blockedUserId: 'other' }));
  await assertFails(setDoc(doc(as('student'), 'blockedUsers/student_someone'), { blockerId: 'student', blockedUserId: 'other' }));
  // blocking between officers/admins (the only people who can message privately)
  await assertSucceeds(setDoc(doc(as('admin'), 'blockedUsers/admin_officer'), { blockerId: 'admin', blockedUserId: 'officer' }));
  await assertFails(addDoc(collection(as('officer'), 'directMessages'), { senderId: 'officer', recipientId: 'admin', content: 'hi' }));
  await assertSucceeds(addDoc(collection(as('admin'), 'directMessages'), { senderId: 'admin', recipientId: 'officer', content: 'bye' }));
  await assertSucceeds(getDoc(doc(as('other'), 'blockedUsers/student_other')));
  await assertSucceeds(getDoc(doc(as('other'), 'blockedUsers/admin_other')));
});

test('reports: anyone files, only admins see the queue and resolve', async () => {
  await assertSucceeds(setDoc(doc(as('student'), 'reports/r1'), { reporterId: 'student', targetUserId: 'other', status: 'OPEN', reason: 'Spam' }));
  await assertFails(setDoc(doc(as('student'), 'reports/r2'), { reporterId: 'other', status: 'OPEN' }));
  await assertFails(getDoc(doc(as('other'), 'reports/r1')));
  await assertSucceeds(getDocs(collection(as('admin'), 'reports')));
  await assertFails(updateDoc(doc(as('student'), 'reports/r1'), { status: 'DISMISSED' }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'reports/r1'), { status: 'RESOLVED' }));
});

test('certificates: public single-certificate verification, no self-issuing', async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'certificates/e1_student'), { studentId: 'student', eventId: 'e1', studentName: 'S' }));
  await assertSucceeds(getDoc(doc(anon(), 'certificates/e1_student')));
  await assertFails(getDocs(collection(anon(), 'certificates')));
  await assertFails(getDocs(collection(as('other'), 'certificates')));
  await assertSucceeds(getDocs(query(collection(as('student'), 'certificates'), where('studentId', '==', 'student'))));
  await assertFails(setDoc(doc(as('student'), 'certificates/e2_student'), { studentId: 'student', eventId: 'e2' }));
  await assertSucceeds(setDoc(doc(as('officer'), 'certificates/e2_student'), { studentId: 'student', eventId: 'e2' }));
  await assertFails(setDoc(doc(as('officer'), 'certificateTemplates/default'), { title: 'x' }));
  await assertSucceeds(setDoc(doc(as('admin'), 'certificateTemplates/default'), { title: 'x' }));
});

test('badges, challenges and push tokens', async () => {
  await assertFails(setDoc(doc(as('student'), 'userBadges/student_b1'), { userId: 'student', badgeId: 'b1' }));
  await assertFails(setDoc(doc(as('student'), 'challengeCompletions/c_student'), { userId: 'student' }));
  await assertSucceeds(setDoc(doc(as('student'), 'pushTokens/student'), { tokens: ['t'] }));
  await assertFails(getDoc(doc(as('other'), 'pushTokens/student')));
  await assertFails(getDoc(doc(as('student'), 'aiUsage/2026-01-01')));
});

test('admin console data: analytics admin-only, announcements visible once sent', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'analytics/summary'), { users: {} });
    await setDoc(doc(db, 'announcements/a1'), { title: 'Hi', status: 'SENT' });
    await setDoc(doc(db, 'announcements/a2'), { title: 'Later', status: 'SCHEDULED' });
  });
  await assertSucceeds(getDoc(doc(as('admin'), 'analytics/summary')));
  await assertFails(getDoc(doc(as('officer'), 'analytics/summary')));
  await assertSucceeds(getDoc(doc(as('student'), 'announcements/a1')));
  await assertFails(getDoc(doc(as('student'), 'announcements/a2')));
  await assertSucceeds(getDocs(query(collection(as('student'), 'announcements'), where('status', '==', 'SENT'))));
  await assertFails(setDoc(doc(as('officer'), 'announcements/a3'), { title: 'x', status: 'SENT' }));
  await assertSucceeds(setDoc(doc(as('admin'), 'announcements/a3'), { title: 'x', status: 'SCHEDULED' }));
  await assertFails(updateDoc(doc(as('student'), 'users/student'), { disabled: false }));
});

test('client error reports: small anonymous reports allowed, no impersonation, admin-only reading', async () => {
  await assertSucceeds(addDoc(collection(anon(), 'clientErrors'), { message: 'boom', stack: 'x', context: 'c', url: '/', userAgent: 'ua', uid: null, createdAt: new Date() }));
  await assertFails(addDoc(collection(anon(), 'clientErrors'), { message: 'x'.repeat(600) }));
  await assertFails(addDoc(collection(as('student'), 'clientErrors'), { message: 'boom', uid: 'other' }));
  await assertFails(addDoc(collection(as('student'), 'clientErrors'), { message: 'boom', extra: 'field' }));
  await assertFails(getDocs(collection(as('student'), 'clientErrors')));
  await assertSucceeds(getDocs(collection(as('admin'), 'clientErrors')));
});

test('pilot feedback: users file their own, admins review', async () => {
  await assertSucceeds(addDoc(collection(as('student'), 'appFeedback'), { userId: 'student', kind: 'BUG', message: 'RSVP button stuck', status: 'NEW' }));
  await assertFails(addDoc(collection(as('student'), 'appFeedback'), { userId: 'other', kind: 'BUG', message: 'x', status: 'NEW' }));
  await assertFails(addDoc(collection(anon(), 'appFeedback'), { userId: null, kind: 'BUG', message: 'x', status: 'NEW' }));
  await assertFails(getDocs(collection(as('student'), 'appFeedback')));
  await assertSucceeds(getDocs(collection(as('admin'), 'appFeedback')));
});

test('feedback forms: attendees may create only the default form for a real event', async () => {
  const q = [{ questionId: 'q_comments', questionText: 'Comments', questionType: 'text', required: true }];
  // default form: doc ID = event ID, only the expected fields
  await assertSucceeds(setDoc(doc(as('student'), 'feedbackForms/e1'), { eventId: 'e1', questions: q, createdAt: new Date() }));
  // cannot then change it
  await assertFails(updateDoc(doc(as('student'), 'feedbackForms/e1'), { questions: [] }));
  // not for a made-up event, not under another ID, no extra fields
  await assertFails(setDoc(doc(as('student'), 'feedbackForms/nope'), { eventId: 'nope', questions: q, createdAt: new Date() }));
  await assertFails(setDoc(doc(as('student'), 'feedbackForms/x1'), { eventId: 'e1', questions: q, createdAt: new Date() }));
  await assertFails(setDoc(doc(as('other'), 'feedbackForms/e1b'), { eventId: 'e1b', questions: q, createdAt: new Date(), ownerId: 'other' }));
  await assertFails(setDoc(doc(anon(), 'feedbackForms/e1'), { eventId: 'e1', questions: q, createdAt: new Date() }));
  // officers keep full control
  await assertSucceeds(addDoc(collection(as('officer'), 'feedbackForms'), { eventId: 'e1', questions: q }));
});

test('attendance QR: students own one token; only officers can resolve it; nobody can list them', async () => {
  const tok = 'abcdefghijklmnopqrstuv1234';
  // student creates their own private token and the lookup doc
  await assertSucceeds(setDoc(doc(as('student'), 'users/student/private/qr'), { token: tok, createdAt: new Date() }));
  await assertSucceeds(setDoc(doc(as('student'), `qrTokens/${tok}`), { uid: 'student', createdAt: new Date() }));
  // cannot replace it, cannot create one for someone else, cannot read others' private doc
  await assertFails(setDoc(doc(as('student'), 'users/student/private/qr'), { token: 'zzzzzzzzzzzzzzzzzzzzzz', createdAt: new Date() }));
  await assertFails(setDoc(doc(as('other'), 'qrTokens/forgedforgedforged123'), { uid: 'student', createdAt: new Date() }));
  await assertFails(getDoc(doc(as('other'), 'users/student/private/qr')));
  // resolving: officer yes, other students no, owner yes; listing never
  await assertSucceeds(getDoc(doc(as('officer'), `qrTokens/${tok}`)));
  await assertSucceeds(getDoc(doc(as('student'), `qrTokens/${tok}`)));
  await assertFails(getDoc(doc(as('other'), `qrTokens/${tok}`)));
  await assertFails(getDocs(collection(as('officer'), 'qrTokens')));
});

test('club community chat: members only; officers announce and moderate; no fake roles', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'clubs/c1'), { memberIds: ['officer', 'student'] });
  });
  const { serverTimestamp } = await import('firebase/firestore');
  const msg = (uid, role, extra = {}) => ({ senderId: uid, senderName: 'X', senderRole: role, text: 'hello', kind: 'message', createdAt: serverTimestamp(), ...extra });
  await assertSucceeds(addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('student', 'STUDENT')));
  await assertSucceeds(getDocs(collection(as('student'), 'clubChats/c1/messages')));
  // non-member cannot read or post
  await assertFails(getDocs(collection(as('other'), 'clubChats/c1/messages')));
  await assertFails(addDoc(collection(as('other'), 'clubChats/c1/messages'), msg('other', 'STUDENT')));
  // no impersonation, no fake officer role, students can't post announcements
  await assertFails(addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('officer', 'STUDENT')));
  await assertFails(addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('student', 'CLUB_OFFICER')));
  await assertFails(addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('student', 'STUDENT', { kind: 'announcement' })));
  await assertSucceeds(addDoc(collection(as('officer'), 'clubChats/c1/messages'), msg('officer', 'CLUB_OFFICER', { kind: 'announcement' })));
  // officer can delete a student's message; another student cannot
  const ref = await addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('student', 'STUDENT'));
  await assertFails(deleteDoc(doc(as('other'), `clubChats/c1/messages/${ref.id}`)));
  await assertSucceeds(deleteDoc(doc(as('officer'), `clubChats/c1/messages/${ref.id}`)));
});

test('club community chat: officers share files and pin; everyone replies and reacts', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'clubs/c1'), { memberIds: ['officer', 'student', 'other2'] });
  });
  const { serverTimestamp, deleteField } = await import('firebase/firestore');
  const msg = (uid, role, extra = {}) => ({ senderId: uid, senderName: 'X', senderRole: role, text: 'hello', kind: 'message', createdAt: serverTimestamp(), ...extra });
  const att = { url: 'https://res.cloudinary.com/demo/image/upload/a.jpg', name: 'a.jpg', type: 'image', size: 10 };
  // attachments: officers yes (caption optional), students no, non-cloudinary urls no
  const ref = await assertSucceeds(addDoc(collection(as('officer'), 'clubChats/c1/messages'), msg('officer', 'CLUB_OFFICER', { text: '', attachment: att })));
  await assertFails(addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('student', 'STUDENT', { attachment: att })));
  await assertFails(addDoc(collection(as('officer'), 'clubChats/c1/messages'), msg('officer', 'CLUB_OFFICER', { attachment: { ...att, url: 'https://evil.example/x.jpg' } })));
  await assertFails(addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('student', 'STUDENT', { text: '' })));
  // replies: anyone
  await assertSucceeds(addDoc(collection(as('student'), 'clubChats/c1/messages'), msg('student', 'STUDENT', { replyTo: { id: ref.id, senderName: 'X', text: 'Photo' } })));
  // reactions: only your own key
  const m = doc(as('student'), `clubChats/c1/messages/${ref.id}`);
  await assertSucceeds(updateDoc(m, { 'reactions.student': '👍' }));
  await assertFails(updateDoc(m, { 'reactions.other2': '👍' }));
  await assertSucceeds(updateDoc(doc(as('other2'), `clubChats/c1/messages/${ref.id}`), { 'reactions.other2': '❤️' }));
  await assertSucceeds(updateDoc(m, { 'reactions.student': deleteField() }));
  await assertFails(updateDoc(m, { text: 'edited' }));
  // pins: officers only
  await assertFails(updateDoc(m, { pinned: true, pinnedBy: 'student', pinnedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('officer'), `clubChats/c1/messages/${ref.id}`), { pinned: true, pinnedBy: 'officer', pinnedAt: serverTimestamp() }));
  // non-members can't react
  await assertFails(updateDoc(doc(as('other'), `clubChats/c1/messages/${ref.id}`), { 'reactions.other': '👍' }));
});

test('certificate templates: admins edit the campus one; club officers edit only their club design', async () => {
  const t = { title: 'Cert', style: 'modern', accentColor: '#000000' };
  await assertSucceeds(setDoc(doc(as('officer'), 'certificateTemplates/club_c1'), { ...t, clubId: 'c1' }));
  await assertFails(setDoc(doc(as('officer'), 'certificateTemplates/club_c1'), { ...t, clubId: 'c2' }));
  await assertFails(setDoc(doc(as('officer'), 'certificateTemplates/default'), { ...t, clubId: 'c1' }));
  await assertFails(setDoc(doc(as('student'), 'certificateTemplates/club_c1'), { ...t, clubId: 'c1' }));
  await assertSucceeds(setDoc(doc(as('admin'), 'certificateTemplates/default'), t));
  await assertSucceeds(getDoc(doc(as('student'), 'certificateTemplates/club_c1')));
});

test('live quiz: answers only while a question is open; keys stay with officers', async () => {
  const { serverTimestamp } = await import('firebase/firestore');
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'clubs/c1'), { memberIds: ['officer', 'student'] });
  });
  const quiz = { clubId: 'c1', clubName: 'Chess', eventId: 'e1', eventName: 'Open', title: 'Openings', questions: [{ text: 'Q1', options: [{ text: 'a' }, { text: 'b' }, { text: 'c' }, { text: 'd' }], points: 10 }], secondsPerQuestion: 30, status: 'DRAFT', phase: 'lobby', currentIndex: 0, createdBy: 'officer' };
  await assertSucceeds(setDoc(doc(as('officer'), 'quizzes/qz'), quiz));
  await assertFails(setDoc(doc(as('student'), 'quizzes/qz2'), quiz));
  await assertSucceeds(setDoc(doc(as('officer'), 'quizKeys/qz'), { clubId: 'c1', answers: [2] }));
  await assertFails(getDoc(doc(as('student'), 'quizKeys/qz')));
  // not live yet: can't join
  await assertFails(setDoc(doc(as('student'), 'quizzes/qz/participants/student'), { name: 'S', joinedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(as('officer'), 'quizzes/qz'), { status: 'LIVE', phase: 'question', currentIndex: 0, phaseStartedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(as('student'), 'quizzes/qz/participants/student'), { name: 'S', joinedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(as('other'), 'quizzes/qz/participants/other'), { name: 'O', joinedAt: serverTimestamp() }), 'not a member or registrant');
  const ans = { uid: 'student', name: 'S', qIndex: 0, choice: 2, answeredAt: serverTimestamp() };
  await assertFails(setDoc(doc(as('student'), 'quizzes/qz/answers/student_1'), { ...ans, qIndex: 1 }), 'not the current question');
  await assertSucceeds(setDoc(doc(as('student'), 'quizzes/qz/answers/student_0'), ans));
  await assertFails(setDoc(doc(as('student'), 'quizzes/qz/answers/student_0'), { ...ans, choice: 1 }), 'one answer only');
  await assertFails(setDoc(doc(as('student'), 'quizzes/qz/scores/student'), { points: 999 }));
  await assertSucceeds(setDoc(doc(as('officer'), 'quizzes/qz/scores/student'), { name: 'S', points: 10 }));
  await assertSucceeds(updateDoc(doc(as('officer'), 'quizzes/qz'), { phase: 'reveal' }));
  await env.withSecurityRulesDisabled(async (ctx) => { await updateDoc(doc(ctx.firestore(), 'clubs/c1'), { memberIds: ['officer', 'student', 'other'] }); });
  await assertSucceeds(setDoc(doc(as('other'), 'quizzes/qz/participants/other'), { name: 'O', joinedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(as('other'), 'quizzes/qz/answers/other_0'), { ...ans, uid: 'other' }), 'question closed');
});

test('approved venues: officers cannot swap the venue while it stays approved', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'events/ev-approved'), { clubId: 'c1', name: 'Talk', venueStatus: 'APPROVED', venueId: 'v1', location: 'Hall A', capacity: 10 });
  });
  const ref = doc(as('officer'), 'events/ev-approved');
  await assertSucceeds(updateDoc(ref, { name: 'Talk 2', capacity: 20 }));
  await assertFails(updateDoc(ref, { location: 'Hall B' }));
  await assertFails(updateDoc(ref, { venueId: 'v2' }));
  await assertFails(updateDoc(ref, { venueStatus: 'APPROVED', location: 'Hall B' }));
  await assertSucceeds(updateDoc(ref, { venueStatus: 'PENDING', location: '', requestedVenueName: 'Hall B' }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'events/ev-approved'), { venueStatus: 'APPROVED', location: 'Hall B' }));
});

test('admin club documents: admins only', async () => {
  const d = { clubId: 'c1', name: 'MoU.pdf', title: 'MoU', url: 'https://res.cloudinary.com/x/raw/upload/v1/clubs/c1/admin/a.pdf', uploadedBy: 'admin', size: 1 };
  await assertSucceeds(setDoc(doc(as('admin'), 'adminClubDocs/a1'), d));
  await assertFails(setDoc(doc(as('admin'), 'adminClubDocs/a2'), { ...d, uploadedBy: 'officer' }));
  await assertFails(setDoc(doc(as('officer'), 'adminClubDocs/a3'), { ...d, uploadedBy: 'officer' }));
  await assertFails(getDoc(doc(as('officer'), 'adminClubDocs/a1')));
  await assertFails(getDoc(doc(as('student'), 'adminClubDocs/a1')));
  await assertSucceeds(getDoc(doc(as('admin'), 'adminClubDocs/a1')));
  await assertFails(deleteDoc(doc(as('officer'), 'adminClubDocs/a1')));
  await assertSucceeds(deleteDoc(doc(as('admin'), 'adminClubDocs/a1')));
});

test('club roles: committee members count as officers; joined students can reply in chat', async () => {
  const { serverTimestamp } = await import('firebase/firestore');
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    // A president recorded only in memberRoles (account role not updated) and a student who joined via their profile.
    await setDoc(doc(db, 'users/pres'), { userId: 'pres', role: 'STUDENT' });
    await setDoc(doc(db, 'users/joiner'), { userId: 'joiner', role: 'STUDENT', joinedClubs: ['c1'] });
    await updateDoc(doc(db, 'clubs/c1'), { memberRoles: { officer: 'PRESIDENT', pres: 'PRESIDENT' } });
  });
  const design = { mode: 'designed', shape: 'circle', color: '#000000', color2: '#ffffff', icon: 'x', label: '' };
  await assertSucceeds(setDoc(doc(as('pres'), 'clubBadges/p1'), { clubId: 'c1', name: 'Explorer', kind: 'TASK', design }));
  await assertFails(setDoc(doc(as('other'), 'clubBadges/p2'), { clubId: 'c1', name: 'Nope', kind: 'TASK', design }));
  const msg = { senderId: 'joiner', senderName: 'J', senderRole: 'STUDENT', text: 'hi everyone', kind: 'message', createdAt: serverTimestamp(),
    replyTo: { id: 'x', senderName: 'Officer', text: 'Hello members' } };
  await assertSucceeds(addDoc(collection(as('joiner'), 'clubChats/c1/messages'), msg));
  await assertFails(addDoc(collection(as('other'), 'clubChats/c1/messages'), { ...msg, senderId: 'other' }));
  await assertFails(addDoc(collection(as('joiner'), 'clubChats/c1/messages'), { ...msg, senderRole: 'ADMINISTRATOR' }));
});

test('club badges: officers design and award their own club badges; students cannot', async () => {
  const design = { mode: 'designed', shape: 'circle', color: '#000000', color2: '#ffffff', icon: 'x', label: '' };
  await assertSucceeds(setDoc(doc(as('officer'), 'clubBadges/bd1'), { clubId: 'c1', clubName: 'C', name: 'Explorer', kind: 'TASK', design }));
  await assertFails(setDoc(doc(as('student'), 'clubBadges/bd2'), { clubId: 'c1', name: 'Fake', kind: 'TASK', design }));
  await assertFails(setDoc(doc(as('officer'), 'clubBadges/bd3'), { clubId: 'c2', name: 'Other club', kind: 'TASK', design }));
  const award = { userId: 'student', badgeId: 'bd1', clubId: 'c1', badgeName: 'Explorer', design };
  await assertSucceeds(setDoc(doc(as('officer'), 'userBadges/bd1_student'), award));
  await assertSucceeds(setDoc(doc(as('officer'), 'userBadges/bd1_student_2026-11'), award));
  await assertFails(setDoc(doc(as('officer'), 'userBadges/bd1_student'), award), 'no re-writes');
  await assertFails(setDoc(doc(as('officer'), 'userBadges/whatever'), award), 'id must match');
  await assertFails(setDoc(doc(as('officer'), 'userBadges/bd1_other'), { ...award, userId: 'other', clubId: 'c2' }));
  await assertFails(setDoc(doc(as('student'), 'userBadges/bd1_student_2026-10'), award));
  await assertSucceeds(getDoc(doc(as('other'), 'userBadges/bd1_student')));
  await assertFails(deleteDoc(doc(as('student'), 'userBadges/bd1_student')));
  await assertSucceeds(deleteDoc(doc(as('officer'), 'userBadges/bd1_student')));
});

test('private messages: officers/admins with anyone, students only with officers', async () => {
  const dm = (from, to) => ({ senderId: from, recipientId: to, content: 'hi', isRead: false, sentAt: new Date() });
  await assertFails(addDoc(collection(as('student'), 'directMessages'), dm('student', 'other')));
  await assertSucceeds(addDoc(collection(as('student'), 'directMessages'), dm('student', 'officer')));
  await assertSucceeds(addDoc(collection(as('officer'), 'directMessages'), dm('officer', 'student')));
  await assertSucceeds(addDoc(collection(as('officer'), 'directMessages'), dm('officer', 'admin')));
});

test('profile: students cannot change their name or college ID, but can edit the rest', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users/student'), { userId: 'student', role: 'STUDENT', profile: { firstName: 'S', lastName: 'T', collegeId: 'C1', bio: '' } });
  });
  await assertFails(updateDoc(doc(as('student'), 'users/student'), { 'profile.firstName': 'Hacked' }));
  await assertFails(updateDoc(doc(as('student'), 'users/student'), { 'profile.collegeId': 'C2' }));
  await assertSucceeds(updateDoc(doc(as('student'), 'users/student'), { 'profile.bio': 'Hi', 'privacySettings.showBadgesPublicly': false, 'preferences.badgeEarned': false }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'users/student'), { 'profile.collegeId': 'C2' }));
});

// ───────────── Club Manager Portal ─────────────
const seedInviteWorld = () => env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/student'), { userId: 'student', role: 'STUDENT', profile: { firstName: 'S', collegeId: 'S1' } });
  await setDoc(doc(db, 'users/other'), { userId: 'other', role: 'STUDENT', profile: { firstName: 'O', collegeId: 'O1' } });
  await setDoc(doc(db, 'users/vp'), { userId: 'vp', role: 'CLUB_OFFICER', profile: { collegeId: 'V1' } });
  await setDoc(doc(db, 'clubs/c1'), {
    name: 'Chess', officerIds: ['officer', 'vp'], managerId: 'officer',
    memberIds: ['officer', 'vp'], memberRoles: { officer: 'PRESIDENT', vp: 'VICE_PRESIDENT' }, membersCount: 2,
  });
});
const inv = (studentId, role, by = 'officer', collegeId = studentId === 'student' ? 'S1' : 'O1') => ({
  clubId: 'c1', clubName: 'Chess', studentId, studentEmail: studentId + '@x.edu', studentName: studentId, collegeId,
  role, status: 'PENDING', invitedBy: by, invitedByName: by, createdAt: new Date(), respondedAt: null, emailSentAt: null,
});

test('invites: who can invite which role, ID must match, no duplicates', async () => {
  await seedInviteWorld();
  await assertSucceeds(setDoc(doc(as('officer'), 'clubInvites/c1_student'), inv('student', 'VICE_PRESIDENT')));
  await assertFails(setDoc(doc(as('vp'), 'clubInvites/c1_other'), inv('other', 'VICE_PRESIDENT', 'vp')));
  await assertSucceeds(setDoc(doc(as('vp'), 'clubInvites/c1_other'), inv('other', 'SECRETARY', 'vp')));
  await assertFails(setDoc(doc(as('officer'), 'clubInvites/c1_student'), inv('student', 'TREASURER')));
  await assertFails(setDoc(doc(as('other'), 'clubInvites/c1_student'), inv('student', 'MEMBER', 'other')));
  await env.withSecurityRulesDisabled(async (ctx) => { await deleteDoc(doc(ctx.firestore(), 'clubInvites/c1_other')); });
  await assertFails(setDoc(doc(as('officer'), 'clubInvites/c1_other'), inv('other', 'MEMBER', 'officer', 'WRONG')));
  await assertFails(setDoc(doc(as('officer'), 'clubInvites/zz_other'), inv('other', 'MEMBER')));
  await assertFails(setDoc(doc(as('officer'), 'clubInvites/c1_other'), inv('other', 'PRESIDENT')));
  await assertSucceeds(getDoc(doc(as('student'), 'clubInvites/c1_student')));
  await assertFails(getDoc(doc(as('other'), 'clubInvites/c1_student')));
});

test('invites: accepting an officer role switches the account and adds exactly that role', async () => {
  await seedInviteWorld();
  await assertSucceeds(setDoc(doc(as('officer'), 'clubInvites/c1_student'), inv('student', 'SECRETARY')));
  const s = as('student');
  const bad = writeBatch(s);
  bad.update(doc(s, 'clubInvites/c1_student'), { status: 'ACCEPTED', respondedAt: new Date() });
  bad.update(doc(s, 'clubs/c1'), { memberIds: ['officer', 'vp', 'student'], 'memberRoles.student': 'PRESIDENT', officerIds: ['officer', 'vp', 'student'], membersCount: 3 });
  await assertFails(bad.commit());
  const ok = writeBatch(s);
  ok.update(doc(s, 'clubInvites/c1_student'), { status: 'ACCEPTED', respondedAt: new Date() });
  ok.update(doc(s, 'clubs/c1'), { memberIds: ['officer', 'vp', 'student'], 'memberRoles.student': 'SECRETARY', officerIds: ['officer', 'vp', 'student'], membersCount: 3 });
  ok.update(doc(s, 'users/student'), { role: 'CLUB_OFFICER', acceptedInviteClubId: 'c1', joinedClubs: ['c1'] });
  await assertSucceeds(ok.commit());
  await assertFails(updateDoc(doc(as('other'), 'users/other'), { role: 'CLUB_OFFICER', acceptedInviteClubId: 'c1' }));
});

test('invites: declining assigns nothing; a MEMBER invite cannot make someone an officer', async () => {
  await seedInviteWorld();
  await assertSucceeds(setDoc(doc(as('officer'), 'clubInvites/c1_other'), inv('other', 'MEMBER')));
  const o = as('other');
  await assertSucceeds(updateDoc(doc(o, 'clubInvites/c1_other'), { status: 'DECLINED', respondedAt: new Date() }));
  await assertFails(updateDoc(doc(o, 'clubInvites/c1_other'), { status: 'ACCEPTED', respondedAt: new Date() }));
  await assertSucceeds(setDoc(doc(as('officer'), 'clubInvites/c1_other'), inv('other', 'MEMBER')));
  const sneaky = writeBatch(o);
  sneaky.update(doc(o, 'clubInvites/c1_other'), { status: 'ACCEPTED', respondedAt: new Date() });
  sneaky.update(doc(o, 'clubs/c1'), { memberIds: ['officer', 'vp', 'other'], 'memberRoles.other': 'MEMBER', officerIds: ['officer', 'vp', 'other'], membersCount: 3 });
  await assertFails(sneaky.commit());
  const ok = writeBatch(o);
  ok.update(doc(o, 'clubInvites/c1_other'), { status: 'ACCEPTED', respondedAt: new Date() });
  ok.update(doc(o, 'clubs/c1'), { memberIds: ['officer', 'vp', 'other'], 'memberRoles.other': 'MEMBER', membersCount: 3 });
  await assertSucceeds(ok.commit());
});

test('club roles: non-president officers cannot change officer roles or promote anyone', async () => {
  await seedInviteWorld();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'clubs/c1'), { memberIds: ['officer', 'vp', 'student'], 'memberRoles.student': 'MEMBER' });
  });
  await assertFails(updateDoc(doc(as('vp'), 'clubs/c1'), { 'memberRoles.vp': 'PRESIDENT' }));
  await assertFails(updateDoc(doc(as('vp'), 'clubs/c1'), { 'memberRoles.student': 'SECRETARY' }));
  await assertFails(updateDoc(doc(as('vp'), 'clubs/c1'), { officerIds: ['officer', 'vp', 'student'] }));
  await assertSucceeds(updateDoc(doc(as('vp'), 'clubs/c1'), { description: 'Updated by VP' }));
  await assertSucceeds(updateDoc(doc(as('officer'), 'clubs/c1'), { 'memberRoles.student': 'TREASURER' }));
});

test('venue slot locks: a taken slot cannot be booked again, even in a race', async () => {
  await seedInviteWorld();
  const book = async (who, bookingId, slots) => {
    const db = as(who);
    const batch = writeBatch(db);
    batch.set(doc(db, 'bookings/' + bookingId), { venueId: 'v1', clubId: 'c1', requestedBy: who, status: 'PENDING', title: 't' });
    slots.forEach((sl) => batch.set(doc(db, 'venueLocks/v1_' + sl), { venueId: 'v1', slot: sl, bookingId, createdAt: new Date() }));
    return batch.commit();
  };
  await assertSucceeds(book('officer', 'b1', [100, 101, 102]));
  await assertFails(book('admin', 'b2', [102, 103]));      // overlaps slot 102, even for an admin
  await assertSucceeds(book('admin', 'b3', [103, 104]));
  await assertFails(book('vp', 'b5', [400]));              // VP must go through the President
  await assertFails(book('student', 'b4', [200]));
  const db = as('officer');
  await assertFails(setDoc(doc(db, 'venueLocks/v1_300'), { venueId: 'v1', slot: 300, bookingId: 'nope', createdAt: new Date() }));
  await assertFails(deleteDoc(doc(as('vp'), 'venueLocks/v1_100')));
  await assertSucceeds(deleteDoc(doc(as('officer'), 'venueLocks/v1_100')));
});

test('events: officers cannot approve their own venue; only admins can', async () => {
  await seedInviteWorld();
  await assertSucceeds(setDoc(doc(as('officer'), 'events/e2'), { clubId: 'c1', name: 'X', venueStatus: 'PENDING' }));
  await assertFails(setDoc(doc(as('officer'), 'events/e3'), { clubId: 'c1', name: 'Y', venueStatus: 'APPROVED' }));
  await assertFails(updateDoc(doc(as('officer'), 'events/e2'), { venueStatus: 'APPROVED' }));
  await assertSucceeds(updateDoc(doc(as('officer'), 'events/e2'), { description: 'edit' }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'events/e2'), { venueStatus: 'APPROVED', location: 'Hall A' }));
});

test('attendance: only officers of the event club, one record per student per event', async () => {
  await seedInviteWorld();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'clubs/c2'), { name: 'Other', officerIds: ['officer2'], memberIds: ['officer2'], memberRoles: { officer2: 'PRESIDENT' } });
    await setDoc(doc(db, 'users/officer2'), { userId: 'officer2', role: 'CLUB_OFFICER' });
  });
  const rec = (by) => ({ eventId: 'e1', studentId: 'student', recordedBy: by, method: 'QR_CODE', timestamp: new Date() });
  await assertFails(setDoc(doc(as('officer2'), 'attendance/e1_student'), rec('officer2')));
  await assertFails(setDoc(doc(as('officer'), 'attendance/random'), rec('officer')));
  await assertSucceeds(setDoc(doc(as('officer'), 'attendance/e1_student'), rec('officer')));
  await assertFails(setDoc(doc(as('student'), 'attendance/e1_other'), { ...rec('student'), studentId: 'other' }));
});

test('approvals: VP/Secretary/Treasurer submit, only the President decides', async () => {
  await seedInviteWorld();
  const req = (by, extra = {}) => ({ clubId: 'c1', clubName: 'Chess', type: 'EVENT', title: 'Robot day', details: ['When: Friday'], payload: { event: { name: 'Robot day' } },
    requestedBy: by, requestedByName: by, requestedByRole: 'VICE_PRESIDENT', status: 'PENDING', createdAt: new Date(), ...extra });
  // VP can't publish an event or engagement directly...
  await assertFails(addDoc(collection(as('vp'), 'events'), { clubId: 'c1', name: 'Sneaky' }));
  await assertFails(addDoc(collection(as('vp'), 'engagements'), { clubId: 'c1', title: 'Sneaky poll' }));
  // ...but can ask the President
  const ref = await assertSucceeds(addDoc(collection(as('vp'), 'clubApprovals'), req('vp')));
  await assertFails(addDoc(collection(as('student'), 'clubApprovals'), req('student')));          // not an officer
  await assertFails(addDoc(collection(as('vp'), 'clubApprovals'), req('vp', { status: 'APPROVED' })));
  // the VP can't approve their own request; the President can; decisions are final
  const decision = { status: 'APPROVED', decidedAt: new Date(), note: '', resultId: 'x' };
  await assertFails(updateDoc(doc(as('vp'), 'clubApprovals/' + ref.id), { ...decision, decidedBy: 'vp' }));
  await assertSucceeds(updateDoc(doc(as('officer'), 'clubApprovals/' + ref.id), { ...decision, decidedBy: 'officer' }));
  await assertFails(updateDoc(doc(as('officer'), 'clubApprovals/' + ref.id), { status: 'REJECTED', decidedBy: 'officer' }));
  // the President publishes engagements directly
  await assertSucceeds(addDoc(collection(as('officer'), 'engagements'), { clubId: 'c1', title: 'Poll' }));
  // only the requester and the President can read requests
  await assertSucceeds(getDoc(doc(as('vp'), 'clubApprovals/' + ref.id)));
  await assertFails(getDoc(doc(as('student'), 'clubApprovals/' + ref.id)));
});

test('private club documents: only that club\'s officers, not admins or students', async () => {
  await seedInviteWorld();
  const d = (by) => ({ clubId: 'c1', name: 'minutes.pdf', note: '', url: 'https://x', size: 10, type: 'application/pdf', uploadedBy: by, uploadedByName: by, createdAt: new Date() });
  const ref = await assertSucceeds(addDoc(collection(as('vp'), 'clubPrivateDocs'), d('vp')));
  await assertSucceeds(getDoc(doc(as('officer'), 'clubPrivateDocs/' + ref.id)));
  await assertFails(getDoc(doc(as('admin'), 'clubPrivateDocs/' + ref.id)));
  await assertFails(getDoc(doc(as('student'), 'clubPrivateDocs/' + ref.id)));
  await assertFails(addDoc(collection(as('student'), 'clubPrivateDocs'), d('student')));
  await assertFails(addDoc(collection(as('admin'), 'clubPrivateDocs'), d('admin')));
  await assertSucceeds(getDocs(query(collection(as('officer'), 'clubPrivateDocs'), where('clubId', '==', 'c1'))));
  await assertFails(getDocs(query(collection(as('admin'), 'clubPrivateDocs'), where('clubId', '==', 'c1'))));
  // the President can delete anyone's; the uploader their own
  await assertSucceeds(deleteDoc(doc(as('officer'), 'clubPrivateDocs/' + ref.id)));
});

// ── club managers and admins don't register themselves ──
test('officers and admins cannot register themselves for an event', async () => {
  for (const uid of ['officer', 'admin']) {
    await assertFails(setDoc(doc(as(uid), `eventRegistrations/e1_${uid}`), { eventId: 'e1', studentId: uid, status: 'WAITLISTED', seatNo: null, registeredAt: new Date() }));
  }
});

test('officers can still add a student registration (attendance)', async () => {
  await assertSucceeds(setDoc(doc(as('officer'), 'eventRegistrations/e1_other'), { eventId: 'e1', studentId: 'other', status: 'CONFIRMED', registeredAt: new Date() }));
});

test('students can still register themselves', async () => {
  await assertSucceeds(setDoc(doc(as('other'), 'eventRegistrations/e1_other'), { eventId: 'e1', studentId: 'other', status: 'WAITLISTED', seatNo: null, registeredAt: new Date() }));
});

test('an officer can cancel an old registration of their own but not revive it', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'eventRegistrations/e1_officer'), { eventId: 'e1', studentId: 'officer', status: 'WAITLISTED', seatNo: null });
  });
  await assertSucceeds(updateDoc(doc(as('officer'), 'eventRegistrations/e1_officer'), { status: 'CANCELLED' }));
  await assertFails(updateDoc(doc(as('officer'), 'eventRegistrations/e1_officer'), { status: 'WAITLISTED' }));
});

test('admin files (no club): only admins can add, read, list or delete them', async () => {
  const d = { clubId: '_admin', category: 'Student achievements', title: 'SIH winners', name: 'sih.pdf', url: 'https://res.cloudinary.com/x/raw/upload/v1/clubs/_admin/admin/a.pdf', size: 1, uploadedBy: 'admin' };
  const list = (uid) => getDocs(query(collection(as(uid), 'adminClubDocs'), where('clubId', '==', '_admin')));
  await assertSucceeds(setDoc(doc(as('admin'), 'adminClubDocs/f1'), d));
  await assertSucceeds(list('admin'));
  for (const uid of ['officer', 'student']) {
    await assertFails(setDoc(doc(as(uid), 'adminClubDocs/f2'), { ...d, uploadedBy: uid }));
    await assertFails(getDoc(doc(as(uid), 'adminClubDocs/f1')));
    await assertFails(list(uid));
    await assertFails(deleteDoc(doc(as(uid), 'adminClubDocs/f1')));
  }
  await assertSucceeds(deleteDoc(doc(as('admin'), 'adminClubDocs/f1')));
});

// ── Student Affairs (campus) events: no club, admin only ──
test('campus events: only admins create and manage them, any student can register', async () => {
  const ev = { clubId: 'campus', clubName: 'Student Affairs', name: 'Yoga Day', capacity: 5, venueStatus: 'NONE', startTime: new Date(Date.now() + 864e5) };
  await assertSucceeds(setDoc(doc(as('admin'), 'events/yoga'), ev));
  for (const uid of ['officer', 'student']) {
    await assertFails(setDoc(doc(as(uid), 'events/yoga2'), ev));
    await assertFails(updateDoc(doc(as(uid), 'events/yoga'), { name: 'Hijacked' }));
    await assertFails(deleteDoc(doc(as(uid), 'events/yoga')));
  }
  // a student in no club takes a seat
  const db = as('student');
  const batch = writeBatch(db);
  batch.set(doc(db, 'eventRegistrations/yoga_student'), { eventId: 'yoga', studentId: 'student', status: 'CONFIRMED', seatNo: 0, registeredAt: new Date() });
  batch.set(doc(db, 'eventSeats/yoga_0'), { eventId: 'yoga', seatNo: 0, studentId: 'student', claimedAt: new Date() });
  await assertSucceeds(batch.commit());
  // attendance is taken by the admin only
  const att = (by) => ({ eventId: 'yoga', studentId: 'student', recordedBy: by, method: 'MANUAL', timestamp: new Date() });
  await assertFails(setDoc(doc(as('officer'), 'attendance/yoga_student'), att('officer')));
  await assertFails(setDoc(doc(as('student'), 'attendance/yoga_student'), att('student')));
  await assertSucceeds(setDoc(doc(as('admin'), 'attendance/yoga_student'), att('admin')));
});

test('nobody can create a club with the reserved Student Affairs ID', async () => {
  const club = (uid) => ({ name: 'Fake', managerId: uid, officerIds: [uid], memberIds: [uid], memberRoles: { [uid]: 'PRESIDENT' } });
  await assertFails(setDoc(doc(as('officer'), 'clubs/campus'), club('officer')));
  await assertFails(setDoc(doc(as('admin'), 'clubs/campus'), club('admin')));
  await assertSucceeds(setDoc(doc(as('officer'), 'clubs/another'), club('officer')));
});

// ── Forms ──
const HOUR = 3600_000;
const person = {
  student: { uid: 'student', name: 'Kiran Rao', email: 'kiran@campus.test', collegeId: 'STU1', role: 'STUDENT' },
  officer: { uid: 'officer', name: 'Ravi', email: 'ravi@campus.test', collegeId: '', role: 'CLUB_OFFICER' },
  other: { uid: 'other', name: 'Meera S', email: 'meera@campus.test', collegeId: 'STU2', role: 'STUDENT' },
  admin: { uid: 'admin', name: 'Asha', email: 'asha@campus.test', collegeId: '', role: 'ADMINISTRATOR' },
};
const me = (uid) => env.authenticatedContext(uid, { email: person[uid].email }).firestore();
const response = (uid, more = {}) => ({
  ...person[uid], branch: 'CSE', answers: { q1: { o: ['a'] } }, tally: ['q1.a'], seconds: 40, submittedAt: serverTimestamp(), updatedAt: serverTimestamp(), ...more,
});
const seedForm = (more = {}, id = 'f1') => env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/student'), { role: 'STUDENT', profile: { firstName: 'Kiran', lastName: 'Rao', collegeId: 'STU1' } });
  await setDoc(doc(db, 'users/officer'), { role: 'CLUB_OFFICER', profile: { firstName: 'Ravi', lastName: '' } });
  await setDoc(doc(db, 'users/other'), { role: 'STUDENT', profile: { firstName: 'Meera', lastName: 'S', collegeId: 'STU2' } });
  await setDoc(doc(db, 'users/admin'), { role: 'ADMINISTRATOR', profile: { firstName: 'Asha', lastName: '' } });
  await setDoc(doc(db, `forms/${id}`), {
    title: 'Canteen', status: 'OPEN', startAt: null, endAt: null, timeLimit: 0, onePerPerson: true, allowEdit: false, showMarks: true, items: [], ...more,
  });
});
const at = (msFromNow) => new Date(Date.now() + msFromNow);

test('forms: only admins create, change, list and delete them', async () => {
  await seedForm();
  await assertSucceeds(setDoc(doc(me('admin'), 'forms/f2'), { title: 'New', status: 'DRAFT' }));
  await assertSucceeds(getDocs(collection(me('admin'), 'forms')));
  await assertSucceeds(setDoc(doc(me('admin'), 'publicStats/forms'), { forms: { f1: { title: 'Canteen', status: 'OPEN' } } }, { merge: true }));
  for (const uid of ['student', 'officer']) {
    await assertFails(setDoc(doc(me(uid), 'forms/f3'), { title: 'Mine', status: 'OPEN' }));
    await assertFails(updateDoc(doc(me(uid), 'forms/f1'), { status: 'CLOSED' }));
    await assertFails(deleteDoc(doc(me(uid), 'forms/f1')));
    await assertFails(getDocs(collection(me(uid), 'forms')));
    await assertFails(setDoc(doc(me(uid), 'publicStats/forms'), { forms: {} }));
    await assertSucceeds(getDoc(doc(me(uid), 'publicStats/forms')));
  }
});

test('forms: drafts and forms that have not started stay hidden; closed ones can still be opened', async () => {
  await seedForm({ status: 'DRAFT' }, 'draft');
  await seedForm({ startAt: at(HOUR) }, 'later');
  await seedForm({ status: 'CLOSED' }, 'closed');
  await seedForm({}, 'open');
  for (const uid of ['student', 'officer']) {
    await assertFails(getDoc(doc(me(uid), 'forms/draft')));
    await assertFails(getDoc(doc(me(uid), 'forms/later')));
    await assertSucceeds(getDoc(doc(me(uid), 'forms/closed')));
    await assertSucceeds(getDoc(doc(me(uid), 'forms/open')));
  }
  await assertFails(getDoc(doc(anon(), 'forms/open')));
});

test('forms: students and club managers each answer once, as themselves', async () => {
  await seedForm();
  await assertSucceeds(setDoc(doc(me('student'), 'forms/f1/responses/student'), response('student')));
  await assertSucceeds(setDoc(doc(me('officer'), 'forms/f1/responses/officer'), response('officer')));
  // no second answer, neither over the first nor beside it
  await assertFails(setDoc(doc(me('student'), 'forms/f1/responses/student'), response('student', { answers: {} })));
  await assertFails(setDoc(doc(me('student'), 'forms/f1/responses/student_2'), response('student')));
  // not as someone else, and not with a made-up name, college ID, email or role
  await assertFails(setDoc(doc(me('other'), 'forms/f1/responses/student_3'), response('student')));
  await assertFails(setDoc(doc(me('other'), 'forms/f1/responses/x'), response('other')));
  for (const fake of [{ name: 'Kiran Rao' }, { collegeId: 'STU1' }, { email: 'kiran@campus.test' }, { role: 'CLUB_OFFICER' }, { uid: 'student' }, { note: 'extra' }, { submittedAt: at(-HOUR) }]) {
    await assertFails(setDoc(doc(me('other'), 'forms/f1/responses/other'), response('other', fake)));
  }
  await assertSucceeds(setDoc(doc(me('other'), 'forms/f1/responses/other'), response('other')));
  // admins manage forms, they don't answer them
  await assertFails(setDoc(doc(me('admin'), 'forms/f1/responses/admin'), response('admin')));
});

test('forms: people read only their own answers; admins read and delete all', async () => {
  await seedForm();
  await assertSucceeds(setDoc(doc(me('student'), 'forms/f1/responses/student'), response('student')));
  await assertSucceeds(getDoc(doc(me('student'), 'forms/f1/responses/student')));
  await assertSucceeds(getDoc(doc(me('other'), 'forms/f1/responses/other'))); // asking "did I answer?" is allowed
  await assertSucceeds(getDocs(query(collection(me('student'), 'forms/f1/responses'), where('uid', '==', 'student'))));
  for (const uid of ['other', 'officer']) {
    await assertFails(getDoc(doc(me(uid), 'forms/f1/responses/student')));
    await assertFails(getDocs(collection(me(uid), 'forms/f1/responses')));
    await assertFails(getDocs(query(collection(me(uid), 'forms/f1/responses'), where('tally', 'array-contains', 'q1.a'))));
    await assertFails(deleteDoc(doc(me(uid), 'forms/f1/responses/student')));
  }
  await assertFails(deleteDoc(doc(me('student'), 'forms/f1/responses/student')));
  await assertSucceeds(getDocs(collection(me('admin'), 'forms/f1/responses')));
  await assertSucceeds(deleteDoc(doc(me('admin'), 'forms/f1/responses/student')));
});

test('forms: closing stops answers at once; dates are kept too', async () => {
  const answer = (id) => setDoc(doc(me('student'), `forms/${id}/responses/student`), response('student'));
  await seedForm({ status: 'CLOSED' }, 'closed');
  await seedForm({ status: 'DRAFT' }, 'draft');
  await seedForm({ startAt: at(HOUR) }, 'later');
  await seedForm({ endAt: at(-HOUR) }, 'ended');
  for (const id of ['closed', 'draft', 'later', 'ended']) await assertFails(answer(id));
  await seedForm({ endAt: at(-20_000) }, 'justEnded'); // one minute of grace for slow connections
  await seedForm({ startAt: at(-HOUR), endAt: at(HOUR) }, 'running');
  for (const id of ['justEnded', 'running']) await assertSucceeds(answer(id));
});

test('forms: answers can be edited only if the admin allows it, and only while open', async () => {
  const edit = { answers: { q1: { o: ['b'] } }, tally: ['q1.b'], updatedAt: serverTimestamp() };
  await seedForm();
  const mine = doc(me('student'), 'forms/f1/responses/student');
  await assertSucceeds(setDoc(mine, response('student')));
  await assertFails(updateDoc(mine, edit));
  await seedForm({ allowEdit: true });
  await assertSucceeds(updateDoc(mine, edit));
  await assertFails(updateDoc(mine, { ...edit, name: 'Someone' }));
  await assertFails(updateDoc(mine, { ...edit, seconds: 1 }));
  await assertFails(updateDoc(doc(me('other'), 'forms/f1/responses/student'), edit));
  await seedForm({ allowEdit: true, status: 'CLOSED' });
  await assertFails(updateDoc(mine, edit));
});

test('forms: several responses only when the admin allows them', async () => {
  await seedForm({ onePerPerson: false });
  await assertSucceeds(setDoc(doc(me('student'), 'forms/f1/responses/student'), response('student')));
  await assertSucceeds(setDoc(doc(me('student'), 'forms/f1/responses/student_2'), response('student')));
  await assertFails(setDoc(doc(me('student'), 'forms/f1/responses/student_21'), response('student')));
  await assertFails(setDoc(doc(me('student'), 'forms/f1/responses/student_02'), response('student')));
  await assertFails(setDoc(doc(me('student'), 'forms/f1/responses/other_2'), response('student')));
});

test('forms with a time limit: the clock is the server’s and cannot be restarted', async () => {
  await seedForm({ timeLimit: 10 });
  const mine = (id) => doc(me('student'), `forms/${id}/responses/student`);
  await assertFails(setDoc(mine('f1'), response('student'))); // never pressed Start
  const start = doc(me('student'), 'forms/f1/starts/student');
  await assertFails(setDoc(start, { at: at(HOUR) }));
  await assertSucceeds(setDoc(start, { at: serverTimestamp() }));
  await assertFails(setDoc(start, { at: serverTimestamp() }));
  await assertFails(deleteDoc(start));
  await assertFails(getDoc(doc(me('other'), 'forms/f1/starts/student')));
  await assertSucceeds(setDoc(mine('f1'), response('student')));
  await seedForm({ timeLimit: 10 }, 'late');
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'forms/late/starts/student'), { at: at(-15 * 60_000) }));
  await assertFails(setDoc(mine('late'), response('student')));
});

test('quizzes: the right answers stay secret until you submit, and only if marks are shown', async () => {
  await seedForm({ kind: 'QUIZ' });
  await assertSucceeds(setDoc(doc(me('admin'), 'forms/f1/private/key'), { q1: ['a'] }));
  const key = () => getDoc(doc(me('student'), 'forms/f1/private/key'));
  await assertFails(key());
  await assertSucceeds(setDoc(doc(me('student'), 'forms/f1/responses/student'), response('student')));
  await assertSucceeds(key());
  await assertFails(getDoc(doc(me('other'), 'forms/f1/private/key')));
  await assertFails(setDoc(doc(me('student'), 'forms/f1/private/key'), { q1: ['b'] }));
  await seedForm({ kind: 'QUIZ', showMarks: false });
  await assertFails(key());
});
