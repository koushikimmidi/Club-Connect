// Run with: node --test test/   (Node 22.6+ strips TypeScript types natively)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFields, encodeFields } from '../src/firestore.ts';
import {
  rankRows,
  isAllowedUploadFolder,
  signCloudinaryUpload,
  quotaDay,
  roleLimit,
  normalizeRole,
} from '../src/features.ts';
import { checkClaims } from '../src/auth.ts';

test('Firestore value round trip keeps timestamps, nested maps and arrays', () => {
  const data = { name: 'Chess', count: 3, ratio: 0.5, ok: true, none: null, when: { __ts: 1700000000000 }, tags: ['a', 'b'], nested: { x: 1 } };
  const back = decodeFields(encodeFields(data));
  assert.deepEqual(back, data);
});

test('rankRows sorts by points and hides private students', () => {
  const { rows, avatars } = rankRows(
    [
      { id: 'a', data: { profile: { firstName: 'Asha', lastName: 'K' }, photoURL: 'http://a' } },
      { id: 'b', data: { profile: { firstName: 'Bala' }, privacySettings: { showProfileInLeaderboard: false }, photoURL: 'http://b' } },
      { id: 'c', data: { profile: { firstName: 'Chitra' } } },
    ],
    ['b', 'b'], // b: 2 badges = 100 pts
    ['a', 'a', 'a', 'c'] // a: 3 events = 30 pts, c: 10 pts
  );
  assert.deepEqual(rows.map((r) => r.u), ['b', 'a', 'c']);
  assert.equal(rows[0].n, 'Anonymous student');
  assert.equal(avatars.b, undefined, 'private student avatar must not be published');
  assert.equal(avatars.a, 'http://a');
});

test('upload folders: own avatar for anyone, club folders only for staff', () => {
  assert.equal(isAllowedUploadFolder('users/u1', 'u1', 'STUDENT'), true);
  assert.equal(isAllowedUploadFolder('users/u2', 'u1', 'STUDENT'), false);
  assert.equal(isAllowedUploadFolder('clubs/c1', 'u1', 'STUDENT'), false);
  assert.equal(isAllowedUploadFolder('clubs/c1', 'u1', 'CLUB_OFFICER'), true);
  assert.equal(isAllowedUploadFolder('clubs/c1/gallery', 'u1', 'CLUB_OFFICER'), true);
  assert.equal(isAllowedUploadFolder('club-documents/c1', 'u1', 'ADMINISTRATOR'), true);
  assert.equal(isAllowedUploadFolder('clubs/c1/private', 'u1', 'CLUB_OFFICER'), true);
  assert.equal(isAllowedUploadFolder('clubs/c1/private', 'u1', 'STUDENT'), false);
  assert.equal(isAllowedUploadFolder('clubs/c1/events/e1', 'u1', 'CLUB_OFFICER'), true);
  assert.equal(isAllowedUploadFolder('clubs/c1/chat', 'u1', 'CLUB_OFFICER'), true);
  assert.equal(isAllowedUploadFolder('clubs/c1/chat', 'u1', 'STUDENT'), false);
  assert.equal(isAllowedUploadFolder('clubs/c1/badges', 'u1', 'CLUB_OFFICER'), true);
  assert.equal(isAllowedUploadFolder('clubs/c1/other', 'u1', 'CLUB_OFFICER'), false);
  assert.equal(isAllowedUploadFolder('clubs/../users/u2', 'u1', 'ADMINISTRATOR'), false);
});

test('Cloudinary signature matches the documented algorithm', async () => {
  // Example from Cloudinary docs: sha1("eager=w_400,h_300,c_pad|w_260,h_200,c_crop&public_id=sample_image&timestamp=1315060510abcd")
  const sig = await signCloudinaryUpload(
    { timestamp: '1315060510', public_id: 'sample_image', eager: 'w_400,h_300,c_pad|w_260,h_200,c_crop' },
    'abcd'
  );
  assert.equal(sig, 'bfd09f95f331f558cbd1320e67aa8d488770583e');
});

test('quota helpers', () => {
  assert.match(quotaDay(), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(roleLimit('STUDENT', {}), 5);
  assert.equal(roleLimit('CLUB_OFFICER', { AI_LIMIT_OFFICER: '12' }), 12);
  assert.equal(normalizeRole('Admin'), 'ADMINISTRATOR');
  assert.equal(normalizeRole(undefined), 'STUDENT');
});

test('ID token claim checks', () => {
  const now = 1_700_000_000;
  const good = { aud: 'p1', iss: 'https://securetoken.google.com/p1', exp: now + 60, iat: now - 10, sub: 'uid1' };
  assert.doesNotThrow(() => checkClaims(good, 'p1', now));
  assert.throws(() => checkClaims({ ...good, aud: 'other' }, 'p1', now), /audience/);
  assert.throws(() => checkClaims({ ...good, exp: now - 1 }, 'p1', now), /expired/);
  assert.throws(() => checkClaims({ ...good, sub: '' }, 'p1', now), /subject/);
});

import { parseCheckInToken, signCheckInWindow, verifyCheckInToken, CHECKIN_WINDOW_MS } from '../src/features.ts';

test('check-in tokens: valid now, valid one window back, expired after, forged rejected', async () => {
  const secret = 'a'.repeat(64);
  const now = 1_800_000_000_000;
  const w = Math.floor(now / CHECKIN_WINDOW_MS);
  const token = `CC2.evt123.${w}.${await signCheckInWindow(secret, 'evt123', w)}`;
  const parsed = parseCheckInToken(token)!;
  assert.ok(parsed);
  assert.equal(await verifyCheckInToken(parsed, secret, now), 'ok');
  assert.equal(await verifyCheckInToken(parsed, secret, now + CHECKIN_WINDOW_MS), 'ok');
  assert.equal(await verifyCheckInToken(parsed, secret, now + 3 * CHECKIN_WINDOW_MS), 'expired');
  assert.equal(await verifyCheckInToken(parsed, 'b'.repeat(64), now), 'invalid');
  const otherEvent = parseCheckInToken(`CC2.evt999.${w}.${parsed.signature}`)!;
  assert.equal(await verifyCheckInToken(otherEvent, secret, now), 'invalid');
  assert.equal(parseCheckInToken('CC-STUDENT|abc'), null);
});

import { parseCloudinaryUrl, canOpenFolder, signedDownloadUrl } from '../src/features.ts';

test('file open: parses Cloudinary links and signs a short-lived download link', async () => {
  const raw = parseCloudinaryUrl('https://res.cloudinary.com/ncd6hlia/raw/upload/v1795265932/club-documents/3W7S/pz2j.pdf');
  assert.deepEqual(raw, { cloud: 'ncd6hlia', resourceType: 'raw', publicId: 'club-documents/3W7S/pz2j.pdf', format: '', folder: 'club-documents/3W7S' });
  const img = parseCloudinaryUrl('https://res.cloudinary.com/ncd6hlia/image/upload/v1/clubs/c1/chat/abc.jpg');
  assert.equal(img?.publicId, 'clubs/c1/chat/abc');
  assert.equal(img?.format, 'jpg');
  assert.equal(parseCloudinaryUrl('https://evil.example/x.pdf'), null);
  assert.equal(canOpenFolder('clubs/c1/private', 'u', 'STUDENT'), false);
  assert.equal(canOpenFolder('clubs/c1/private', 'u', 'CLUB_OFFICER'), true);
  assert.equal(canOpenFolder('club-documents/c1', 'u', 'STUDENT'), true);
  const url = await signedDownloadUrl(raw!, 'key', 'secret', 1000);
  assert.ok(url.startsWith('https://api.cloudinary.com/v1_1/ncd6hlia/raw/download?'));
  const q = new URL(url).searchParams;
  assert.equal(q.get('public_id'), 'club-documents/3W7S/pz2j.pdf');
  assert.equal(q.get('expires_at'), '4600');
  assert.match(q.get('signature') || '', /^[0-9a-f]{40}$/);
});

test('split uploads: manifests are validated and stream links are signed', async () => {
  const { parseCloudinaryUrl: parse, isManifest, validateManifest, signStreamToken, verifyStreamToken } = await import('../src/features.ts');
  const base = 'https://res.cloudinary.com/demo/raw/upload/v1/clubs/c1/chat';
  const m = parse(`${base}/abc.ccparts.json`)!;
  assert.equal(isManifest(m), true);
  assert.equal(isManifest(parse(`${base}/abc.json`)!), false);
  const good = validateManifest({ name: 'big "deck".pdf', type: 'application/pdf', size: 20, parts: [`${base}/a.part1`, `${base}/b.part2`] }, m);
  assert.equal(good?.parts.length, 2);
  assert.equal(good?.name, 'big deck.pdf');
  assert.equal(validateManifest({ parts: ['https://res.cloudinary.com/other/raw/upload/v1/clubs/c1/chat/a'] }, m), null, 'other cloud');
  assert.equal(validateManifest({ parts: ['https://res.cloudinary.com/demo/raw/upload/v1/clubs/c1/private/a'] }, m), null, 'other folder');
  assert.equal(validateManifest({ parts: [] }, m), null);
  const now = 1_700_000_000;
  const sig = await signStreamToken('u', now + 60, 'secret');
  assert.equal(await verifyStreamToken('u', now + 60, sig, 'secret', now), true);
  assert.equal(await verifyStreamToken('u2', now + 60, sig, 'secret', now), false);
  assert.equal(await verifyStreamToken('u', now + 60, sig, 'secret', now + 120), false, 'expired');
});

test('admin club files: only admins upload to or open clubs/{id}/admin', async () => {
  const { isAllowedUploadFolder: allowed, canOpenFolder: canOpen } = await import('../src/features.ts');
  assert.equal(allowed('clubs/c1/admin', 'a', 'ADMINISTRATOR'), true);
  assert.equal(allowed('clubs/c1/admin', 'o', 'CLUB_OFFICER'), false);
  assert.equal(allowed('clubs/c1/admin', 's', 'STUDENT'), false);
  assert.equal(canOpen('clubs/c1/admin', 'a', 'ADMINISTRATOR'), true);
  assert.equal(canOpen('clubs/c1/admin', 'o', 'CLUB_OFFICER'), false);
  assert.equal(canOpen('clubs/c1/admin', 's', 'STUDENT'), false);
});

test('admin files (no club) can be uploaded and opened by admins only', async () => {
  const { isAllowedUploadFolder: allowed, canOpenFolder: canOpen } = await import('../src/features.ts');
  const folder = 'clubs/_admin/admin'; // ADMIN_FILES_ID in src/components/admin/AdminFilesPanel.tsx
  for (const role of ['STUDENT', 'CLUB_OFFICER'] as const) {
    assert.equal(allowed(folder, 'u', role), false);
    assert.equal(canOpen(folder, 'u', role), false);
  }
  assert.equal(allowed(folder, 'u', 'ADMINISTRATOR'), true);
  assert.equal(canOpen(folder, 'u', 'ADMINISTRATOR'), true);
});
