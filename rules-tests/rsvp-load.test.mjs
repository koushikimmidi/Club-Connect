// Rush-hour test: many students register for one event at the same moment.
// Uses the same seat-claim steps as src/services/registrationService.ts, against the
// emulator with the real security rules. Run (defaults: 40 students, 10 seats):
//   npx firebase emulators:exec --only firestore --project demo-clubconnect "node --test rules-tests/rsvp-load.test.mjs"
//   STUDENTS=500 CAPACITY=100 ...   for a bigger run
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, query, where, writeBatch, getCountFromServer } from 'firebase/firestore';

const STUDENTS = Number(process.env.STUDENTS || 40);
const CAPACITY = Number(process.env.CAPACITY || 10);
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-clubconnect-load',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const ids = Array.from({ length: STUDENTS }, (_, i) => `s${i}`);
    await setDoc(doc(db, 'clubs/c1'), { name: 'Load', officerIds: [], memberIds: ids, memberRoles: {} });
    await setDoc(doc(db, 'events/e1'), {
      clubId: 'c1', name: 'Hot event', capacity: CAPACITY, registeredCount: 0, waitlistCount: 0, status: 'ACTIVE',
      startTime: new Date(Date.now() + 86400000), endTime: new Date(Date.now() + 90000000),
    });
    for (let i = 0; i < ids.length; i += 400) {
      const b = writeBatch(db);
      ids.slice(i, i + 400).forEach((id) => b.set(doc(db, `users/${id}`), { role: 'STUDENT' }));
      await b.commit();
    }
  });
});

after(async () => env?.cleanup());

async function register(uid) {
  const db = env.authenticatedContext(uid).firestore();
  const seatCount = async () => (await getCountFromServer(query(collection(db, 'eventSeats'), where('eventId', '==', 'e1')))).data().count;
  const claim = async (n) => {
    const b = writeBatch(db);
    b.set(doc(db, `eventRegistrations/e1_${uid}`), { eventId: 'e1', studentId: uid, status: 'CONFIRMED', seatNo: n, waitlistPosition: 0, registeredAt: new Date() });
    b.set(doc(db, `eventSeats/e1_${n}`), { eventId: 'e1', seatNo: n, studentId: uid, claimedAt: new Date() });
    try { await b.commit(); return true; } catch (e) { if (['permission-denied', 'already-exists', 'aborted'].includes(e?.code)) return false; throw e; }
  };

  let taken = await seatCount();
  if (taken < CAPACITY) {
    const tried = new Set();
    for (let attempt = 0; attempt < 24 && tried.size < CAPACITY; attempt++) {
      let n = Math.floor(Math.random() * CAPACITY);
      while (tried.has(n)) n = (n + 1) % CAPACITY;
      tried.add(n);
      if (await claim(n)) return 'CONFIRMED';
      if (attempt === 11) { taken = await seatCount(); if (taken >= CAPACITY) break; }
    }
    if (taken < CAPACITY) {
      const snap = await getDocs(query(collection(db, 'eventSeats'), where('eventId', '==', 'e1')));
      const takenSet = new Set(snap.docs.map((d) => d.data().seatNo));
      const free = Array.from({ length: CAPACITY }, (_, i) => i).filter((i) => !takenSet.has(i) && !tried.has(i)).sort(() => Math.random() - 0.5);
      for (const n of free.slice(0, 15)) if (await claim(n)) return 'CONFIRMED';
    }
  }
  await setDoc(doc(db, `eventRegistrations/e1_${uid}`), { eventId: 'e1', studentId: uid, status: 'WAITLISTED', seatNo: null, waitlistPosition: 0, registeredAt: new Date() });
  return 'WAITLISTED';
}

test(`${STUDENTS} simultaneous RSVPs for ${CAPACITY} seats: never oversold, nobody fails`, { timeout: 900000 }, async () => {
  const t0 = Date.now();
  const results = await Promise.allSettled(Array.from({ length: STUDENTS }, (_, i) => register(`s${i}`)));
  const seconds = Math.round((Date.now() - t0) / 100) / 10;
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length) console.log('first failure:', failed[0].reason?.code, String(failed[0].reason?.message).slice(0, 160));
  const confirmed = results.filter((r) => r.status === 'fulfilled' && r.value === 'CONFIRMED').length;
  const waitlisted = results.filter((r) => r.status === 'fulfilled' && r.value === 'WAITLISTED').length;

  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const seats = await getDocs(query(collection(db, 'eventSeats'), where('eventId', '==', 'e1')));
    const confirmedDocs = (await getDocs(query(collection(db, 'eventRegistrations'), where('status', '==', 'CONFIRMED')))).size;
    const waitDocs = (await getDocs(query(collection(db, 'eventRegistrations'), where('status', '==', 'WAITLISTED')))).size;
    const holders = new Set(seats.docs.map((d) => d.data().studentId));
    console.log({ seconds, students: STUDENTS, capacity: CAPACITY, confirmed, waitlisted, failed: failed.length, seats: seats.size, confirmedDocs, waitDocs });

    assert.equal(failed.length, 0, 'every student got a seat or a waitlist place');
    assert.equal(seats.size, CAPACITY, 'every seat filled exactly once');
    assert.equal(holders.size, CAPACITY, 'no student holds two seats');
    assert.equal(confirmedDocs, CAPACITY, 'confirmed RSVPs match seats');
    assert.equal(confirmedDocs + waitDocs, STUDENTS, 'everyone accounted for');
    for (const s of seats.docs) {
      const r = (await getDoc(doc(db, `eventRegistrations/e1_${s.data().studentId}`))).data();
      assert.equal(r.status, 'CONFIRMED');
      assert.equal(r.seatNo, s.data().seatNo, 'seat and RSVP agree');
    }
  });
});
