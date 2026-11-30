/**
 * Set a user's role using the Firebase Admin SDK (bypasses security rules).
 * This replaces the old /admin/setup page and the unauthenticated scratch/make_*.js scripts,
 * which only worked while Firestore rules were open.
 *
 * Setup (one time):
 *   npm install --save-dev firebase-admin
 *   Firebase console → Project settings → Service accounts → Generate new private key
 *   Save the JSON OUTSIDE this repo and never commit it.
 *
 * Usage (PowerShell):
 *   $env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\to\service-account.json"
 *   node scripts/set_role.cjs someone@example.com ADMINISTRATOR
 *
 * Optional: $env:FIRESTORE_DATABASES="(default),admin-db,manager-db,student-db"
 */
const admin = require('firebase-admin');
const { getFirestore } = require('firebase-admin/firestore');

const VALID_ROLES = ['STUDENT', 'CLUB_OFFICER', 'ADMINISTRATOR'];

async function main() {
  const [email, role] = process.argv.slice(2);
  if (!email || !VALID_ROLES.includes(role)) {
    console.error(`Usage: node scripts/set_role.cjs <email> <${VALID_ROLES.join('|')}>`);
    process.exit(1);
  }

  admin.initializeApp({ credential: admin.credential.applicationDefault() });
  const authUser = await admin.auth().getUserByEmail(email);
  const databases = (process.env.FIRESTORE_DATABASES || '(default)').split(',').map((s) => s.trim());

  for (const dbId of databases) {
    const db = dbId === '(default)' ? getFirestore() : getFirestore(dbId);
    await db.collection('users').doc(authUser.uid).set({ role }, { merge: true });
    console.log(`[${dbId}] ${email} (${authUser.uid}) → ${role}`);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
