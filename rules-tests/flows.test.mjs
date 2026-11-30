// End-to-end flow across roles, against the emulator with the real security rules:
// sign-up → join club → officer creates event + venue request → admin approves →
// students RSVP (seats + waitlist) → cancel promotes the waitlist → officer checks in →
// certificates issued → student downloads; plus the things that must be refused.
//   npx firebase emulators:exec --only firestore --project demo-clubconnect "node --test rules-tests/flows.test.mjs"
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, query, where, writeBatch, runTransaction, arrayUnion } from 'firebase/firestore';

let env;
const as = (uid, email) => env.authenticatedContext(uid, email ? { email } : undefined).firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-clubconnect-flows',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'config/app'), { allowedEmailDomains: ['campus.edu'] });
    await setDoc(doc(db, 'users/admin'), { userId: 'admin', role: 'ADMINISTRATOR' });
    await setDoc(doc(db, 'users/pres'), { userId: 'pres', role: 'CLUB_OFFICER' });
    await setDoc(doc(db, 'clubs/robotics'), { name: 'Robotics', officerIds: ['pres'], managerId: 'pres', memberIds: ['pres'], memberRoles: { pres: 'PRESIDENT' } });
    await setDoc(doc(db, 'venues/hall'), { name: 'Hall', capacity: 100, isAvailable: true });
  });
});

after(async () => env?.cleanup());

test('full event lifecycle', async () => {
  // 1. Three students sign up with campus emails (an outside email is refused)
  for (const uid of ['ana', 'ben', 'cy']) {
    await assertSucceeds(setDoc(doc(as(uid, `${uid}@campus.edu`), `users/${uid}`), { userId: uid, role: 'STUDENT', email: `${uid}@campus.edu` }));
  }
  await assertFails(setDoc(doc(as('mal', 'mal@gmail.com'), 'users/mal'), { userId: 'mal', role: 'STUDENT' }));

  // 2. Students join the club (open join, as MEMBER)
  for (const uid of ['ana', 'ben', 'cy']) {
    const db = as(uid);
    const club = (await getDoc(doc(db, 'clubs/robotics'))).data();
    await assertSucceeds(updateDoc(doc(db, 'clubs/robotics'), {
      memberIds: [...club.memberIds, uid],
      memberRoles: { ...club.memberRoles, [uid]: 'MEMBER' },
    }));
  }

  // 3. President creates an event (capacity 2) and requests the venue
  const pres = as('pres');
  await assertSucceeds(setDoc(doc(pres, 'events/demo'), {
    clubId: 'robotics', name: 'Robot Demo', capacity: 2, registeredCount: 0, status: 'ACTIVE',
    startTime: new Date(Date.now() + 86400000), endTime: new Date(Date.now() + 90000000),
  }));
  await assertSucceeds(setDoc(doc(pres, 'bookings/b1'), { venueId: 'hall', eventId: 'demo', clubId: 'robotics', requestedBy: 'pres', status: 'PENDING' }));
  await assertFails(updateDoc(doc(pres, 'bookings/b1'), { status: 'CONFIRMED' }));

  // 4. Admin approves the venue
  await assertSucceeds(updateDoc(doc(as('admin'), 'bookings/b1'), { status: 'CONFIRMED', reviewedBy: 'admin' }));

  // 5. Ana and Ben take the 2 seats; Cy joins the waitlist
  const claim = (uid, n) => {
    const db = as(uid);
    const b = writeBatch(db);
    b.set(doc(db, `eventRegistrations/demo_${uid}`), { eventId: 'demo', studentId: uid, status: 'CONFIRMED', seatNo: n, registeredAt: new Date() });
    b.set(doc(db, `eventSeats/demo_${n}`), { eventId: 'demo', seatNo: n, studentId: uid, claimedAt: new Date() });
    return b.commit();
  };
  await assertSucceeds(claim('ana', 0));
  await assertSucceeds(claim('ben', 1));
  await assertFails(claim('cy', 0)); // taken
  await assertFails(claim('cy', 2)); // beyond capacity
  await assertSucceeds(setDoc(doc(as('cy'), 'eventRegistrations/demo_cy'), { eventId: 'demo', studentId: 'cy', status: 'WAITLISTED', seatNo: null, registeredAt: new Date() }));

  // 6. Ben cancels; his seat goes straight to Cy
  const ben = as('ben');
  await assertSucceeds(runTransaction(ben, async (tx) => {
    tx.update(doc(ben, 'eventRegistrations/demo_ben'), { status: 'CANCELLED', seatNo: null });
    tx.update(doc(ben, 'eventSeats/demo_1'), { studentId: 'cy', claimedAt: new Date() });
    tx.update(doc(ben, 'eventRegistrations/demo_cy'), { status: 'CONFIRMED', seatNo: 1 });
  }));

  // 7. Check-in: students can't mark themselves; the president scans them
  await assertFails(setDoc(doc(as('ana'), 'attendance/demo_ana'), { eventId: 'demo', studentId: 'ana', method: 'QR_CODE' }));
  for (const uid of ['ana', 'cy']) {
    await assertSucceeds(setDoc(doc(pres, `attendance/demo_${uid}`), { eventId: 'demo', studentId: uid, method: 'QR_CODE', recordedBy: 'pres', timestamp: new Date() }));
  }

  // 8. Certificates: officer issues; students can't self-issue; anyone can verify by link
  await assertFails(setDoc(doc(as('ben'), 'certificates/demo_ben'), { studentId: 'ben', eventId: 'demo' }));
  for (const uid of ['ana', 'cy']) {
    await assertSucceeds(setDoc(doc(pres, `certificates/demo_${uid}`), { studentId: uid, eventId: 'demo', studentName: uid, verificationCode: 'X' }));
  }
  await assertSucceeds(getDocs(query(collection(as('cy'), 'certificates'), where('studentId', '==', 'cy'))));
  await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'certificates/demo_cy')));

  // 9. Discussion: members post; the president pins; another student can't pin
  await assertSucceeds(setDoc(doc(as('ana'), 'forumThreads/t1'), { clubId: 'robotics', authorId: 'ana', title: 'Kits?', content: 'Who has spare kits?', isPinned: false, replyIds: [] }));
  await assertFails(updateDoc(doc(as('cy'), 'forumThreads/t1'), { isPinned: true }));
  await assertSucceeds(updateDoc(doc(pres, 'forumThreads/t1'), { isPinned: true }));

  // 10. Roles: nobody but the admin can promote a student
  await assertFails(updateDoc(doc(pres, 'users/ana'), { role: 'CLUB_OFFICER' }));
  await assertSucceeds(updateDoc(doc(as('admin'), 'users/ana'), { role: 'CLUB_OFFICER' }));
});

test('sub-club and documents flow', async () => {
  const pres = as('pres');
  await assertSucceeds(setDoc(doc(pres, 'clubs/robotics-drones'), { name: 'Drones', parentClubId: 'robotics', officerIds: ['pres'], memberIds: ['pres'], memberRoles: { pres: 'PRESIDENT' } }));
  await assertSucceeds(setDoc(doc(pres, 'clubDocuments/d1'), { clubId: 'robotics', title: 'Minutes', fileUrl: 'https://res.cloudinary.com/x', uploadedBy: 'pres' }));
  await assertFails(setDoc(doc(as('ben'), 'clubDocuments/d2'), { clubId: 'robotics', title: 'Fake', fileUrl: 'x', uploadedBy: 'ben' }));
  await assertSucceeds(updateDoc(doc(as('ben'), 'clubs/robotics-drones'), { memberIds: arrayUnion('ben'), memberRoles: { pres: 'PRESIDENT', ben: 'MEMBER' } }));
});
