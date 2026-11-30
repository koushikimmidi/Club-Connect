// Seeds the LOCAL Firebase emulators (never a real project) with test accounts for end-to-end testing.
// Usage: start the emulators (auth 9199, firestore 8181, project demo-clubconnect), then:
//   node scripts/e2e-seed.mjs
// Then run the app with:  npm run dev -- --mode e2e --port 5175
// All accounts use TEST_PASSWORD below. These are throwaway emulator accounts, not real credentials.

const PROJECT = 'demo-clubconnect';
const AUTH = 'http://127.0.0.1:9199';
const FS = `http://127.0.0.1:8181/v1/projects/${PROJECT}/databases/(default)/documents`;
export const TEST_PASSWORD = 'E2e-Test-Pass-2026!';

const owner = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

async function j(res) {
  const t = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${t}`);
  return t ? JSON.parse(t) : {};
}

const v = (x) => {
  if (x === null) return { nullValue: null };
  if (x instanceof Date) return { timestampValue: x.toISOString() };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(v) } };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)])) } };
  return { stringValue: String(x) };
};

async function setDoc(path, data) {
  await j(await fetch(`${FS}/${path}`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: v(data).mapValue.fields }) }));
}

async function createUser(email, first, last, role, collegeId = '') {
  const r = await j(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: TEST_PASSWORD, returnSecureToken: true }),
  }));
  const uid = r.localId;
  await j(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: 'POST', headers: owner, body: JSON.stringify({ localId: uid, emailVerified: true }),
  }));
  const now = new Date();
  await setDoc(`users/${uid}`, {
    userId: uid, email, role, displayName: `${first} ${last}`,
    profile: { firstName: first, lastName: last, email, collegeId, interests: ['Technology', 'Robotics'] },
    preferences: { emailNotifications: true, pushNotifications: false, eventReminders: true, clubAnnouncements: true },
    joinedClubs: [], createdAt: now, lastLogin: now,
  });
  return uid;
}

// Wipe emulator data so the script can be re-run.
await fetch(`http://127.0.0.1:8181/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });

await setDoc('config/app', { allowedEmailDomains: ['campus.test'], aiEnabled: true });

const admin = await createUser('admin@campus.test', 'Asha', 'Admin', 'ADMINISTRATOR', 'ADM001');
const pres = await createUser('president@campus.test', 'Ravi', 'President', 'CLUB_OFFICER', 'STU1001');
const s2 = await createUser('student2@campus.test', 'Meera', 'Second', 'STUDENT', 'STU2002');
const s3 = await createUser('kiran@campus.test', 'Kiran', 'Student', 'STUDENT', 'STU00001');

await setDoc('venues/venue-hall-a', {
  venueId: 'venue-hall-a', name: 'Seminar Hall A', location: 'Main Block, 2nd floor', capacity: 120,
  equipment: ['Projector', 'Mic'], features: ['AC'], isAvailable: true,
});
await setDoc('clubs/club-robotics', {
  name: 'Robotics Club', category: 'Technical', description: 'Build and program robots together.',
  parentClubId: null, officerIds: [pres], memberIds: [pres, s2], memberRoles: { [pres]: 'PRESIDENT', [s2]: 'MEMBER' },
  managerId: pres, documentIds: [], membersCount: 2, createdAt: new Date(),
});
await setDoc('clubs/club-music', {
  name: 'Music Society', category: 'Cultural', description: 'Jam sessions, open mics and concerts.',
  parentClubId: null, officerIds: [], memberIds: [], memberRoles: {}, managerId: null, documentIds: [], membersCount: 0, createdAt: new Date(),
});
await setDoc(`users/${pres}`, { userId: pres, email: 'president@campus.test', role: 'CLUB_OFFICER', displayName: 'Ravi President',
  profile: { firstName: 'Ravi', lastName: 'President', email: 'president@campus.test', collegeId: 'STU1001' }, joinedClubs: ['club-robotics'],
  preferences: { emailNotifications: true, pushNotifications: false, eventReminders: true, clubAnnouncements: true }, createdAt: new Date(), lastLogin: new Date() });

await fetch(`${FS}/users/${s2}?updateMask.fieldPaths=joinedClubs`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { joinedClubs: v(['club-robotics']) } }) });

// A duplicate venue (same name) to check the dropdown shows each venue once
await setDoc('venues/venue-hall-a-dup', { venueId: 'venue-hall-a-dup', name: 'Seminar Hall A', location: 'Main Block', capacity: 120, equipment: [], features: [], isAvailable: true });
await setDoc('venues/venue-lab', { venueId: 'venue-lab', name: 'Robotics Lab', location: 'Tech Block', capacity: 40, equipment: [], features: [], isAvailable: true });
// Kiran is a registered Robotics member; a Robotics event is happening right now
await fetch(`${FS}/users/${s3}?updateMask.fieldPaths=joinedClubs`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { joinedClubs: v(['club-robotics']) } }) });
await setDoc('clubs/club-robotics', {
  name: 'Robotics Club', category: 'Technical', description: 'Build and program robots together.',
  parentClubId: null, officerIds: [pres], memberIds: [pres, s2, s3], memberRoles: { [pres]: 'PRESIDENT', [s2]: 'MEMBER', [s3]: 'MEMBER' },
  managerId: pres, documentIds: [], membersCount: 3, createdAt: new Date(),
});
const now = Date.now();
await setDoc('events/ev-live', { eventId: 'ev-live', clubId: 'club-robotics', clubName: 'Robotics Club', name: 'Live Soldering Lab', description: 'Test', type: 'WORKSHOP',
  startTime: new Date(now - 30 * 60e3), endTime: new Date(now + 90 * 60e3), venueId: 'venue-lab', location: 'Robotics Lab', venueStatus: 'APPROVED',
  capacity: 30, registeredCount: 1, tags: ['Robotics'], status: 'ACTIVE', qrCodeData: 'x', createdAt: new Date(now - 864e5) });
await setDoc(`eventRegistrations/ev-live_${s2}`, { eventId: 'ev-live', studentId: s2, status: 'CONFIRMED', registeredAt: new Date(now - 36e5) });
await setDoc(`eventRegistrations/ev-live_${s3}`, { eventId: 'ev-live', studentId: s3, status: 'CONFIRMED', registeredAt: new Date(now - 36e5) });

console.log(JSON.stringify({ admin, pres, s2, s3 }, null, 2));
