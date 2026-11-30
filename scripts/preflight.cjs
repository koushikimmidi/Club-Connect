#!/usr/bin/env node
/**
 * Pre-launch check. Run from club_connect/:
 *   node scripts/preflight.cjs            (checks .env.production)
 *   node scripts/preflight.cjs .env.development
 *
 * Verifies the settings the app needs, that the Cloudflare Worker is reachable, and that the
 * Worker's own settings look filled in. It only reads files and calls the Worker's public
 * /health endpoint. It changes nothing.
 */
const fs = require('fs');
const path = require('path');

const envFile = process.argv[2] || '.env.production';
const root = path.resolve(__dirname, '..');
const results = [];
const ok = (msg) => results.push(['PASS', msg]);
const warn = (msg) => results.push(['WARN', msg]);
const fail = (msg) => results.push(['FAIL', msg]);

function readEnv(file) {
  const p = path.join(root, file);
  if (!fs.existsSync(p)) return null;
  const out = {};
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

async function main() {
  const env = readEnv(envFile);
  if (!env) {
    fail(`${envFile} not found`);
    return;
  }

  // Firebase web config
  for (const k of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID']) {
    env[k] ? ok(`${k} set`) : fail(`${k} missing`);
  }
  env.VITE_USE_FIREBASE_EMULATOR === 'true' ? fail('VITE_USE_FIREBASE_EMULATOR is true (production must use the real project)') : ok('Emulator off');

  // Free services
  env.VITE_WORKER_URL ? ok('VITE_WORKER_URL set') : fail('VITE_WORKER_URL missing (AI, uploads, catalog cache, self check-in, admin jobs need it)');
  env.VITE_CLOUDINARY_CLOUD_NAME ? ok('Cloudinary cloud name set') : fail('VITE_CLOUDINARY_CLOUD_NAME missing (uploads will not work)');
  env.VITE_ALLOWED_EMAIL_DOMAINS ? ok(`Sign-up limited to: ${env.VITE_ALLOWED_EMAIL_DOMAINS}`) : warn('VITE_ALLOWED_EMAIL_DOMAINS empty (anyone can sign up; also set it in Admin → Settings)');
  env.VITE_REQUIRE_EMAIL_VERIFICATION === 'false' ? warn('Email verification is OFF') : ok('Email verification on');
  env.VITE_FIREBASE_VAPID_KEY ? ok('Push notification key set') : warn('VITE_FIREBASE_VAPID_KEY missing (no push notifications)');
  env.VITE_RECAPTCHA_V3_SITE_KEY ? ok('App Check key set') : warn('VITE_RECAPTCHA_V3_SITE_KEY missing (App Check off; recommended before launch)');
  env.VITE_CLOUDINARY_UPLOAD_PRESET && env.VITE_WORKER_URL ? warn('Unsigned Cloudinary preset set as well as the Worker: remove the preset so all uploads are signed') : null;

  // Worker
  if (env.VITE_WORKER_URL) {
    // Only call the Worker's own origin (no paths or credentials from the file end up in the request).
    let url;
    try {
      const u = new URL(env.VITE_WORKER_URL);
      if (!/^https?:$/.test(u.protocol)) throw new Error('not http(s)');
      url = u.origin;
    } catch {
      fail(`VITE_WORKER_URL is not a valid http(s) URL`);
      url = null;
    }
    if (url) try {
      const res = await fetch(new URL('/health', url));
      const body = await res.json().catch(() => ({}));
      res.ok && body.ok ? ok(`Worker reachable (${url})`) : fail(`Worker /health returned ${res.status}`);
    } catch (e) {
      fail(`Worker not reachable at ${url}: ${e.message}`);
    }
  }

  // Worker config file
  const wrangler = path.join(root, 'worker', 'wrangler.toml');
  if (fs.existsSync(wrangler)) {
    const t = fs.readFileSync(wrangler, 'utf8');
    t.includes('REPLACE_WITH_KV_NAMESPACE_ID') ? fail('worker/wrangler.toml: KV namespace id not filled in') : ok('Worker KV namespace configured');
    /APP_URL = ""/.test(t) ? warn('worker/wrangler.toml: APP_URL empty (email/push links will be relative)') : ok('Worker APP_URL set');
    /EMAIL_FROM = ""/.test(t) ? warn('worker/wrangler.toml: EMAIL_FROM empty (no reminder/certificate emails)') : ok('Worker EMAIL_FROM set');
    /CLOUDINARY_CLOUD_NAME = ""/.test(t) ? fail('worker/wrangler.toml: CLOUDINARY_CLOUD_NAME empty (upload signing will fail)') : ok('Worker Cloudinary name set');
    const origins = /ALLOWED_ORIGINS = "([^"]*)"/.exec(t)?.[1] || '';
    /localhost/.test(origins) && !/https:\/\//.test(origins) ? fail('worker/wrangler.toml: ALLOWED_ORIGINS has only localhost (add your Pages URL)') : ok(`Worker allowed origins: ${origins}`);
  }

  // Leftover risky files
  const leaked = ['scratch/test_key.js', 'scratch/test_key.cjs', 'scratch/test_model.cjs']
    .filter((f) => fs.existsSync(path.join(root, f)) && /AIza[0-9A-Za-z_-]{30,}|AQ\.[A-Za-z0-9_-]{20,}/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  leaked.length ? fail(`Hardcoded API keys found in: ${leaked.join(', ')}`) : ok('No hardcoded AI keys in scratch scripts');
  fs.existsSync(path.join(root, 'firestore.rules')) ? ok('firestore.rules present (deploy it before launch)') : fail('firestore.rules missing');
}

main().then(() => {
  const icon = { PASS: '✔', WARN: '!', FAIL: '✖' };
  for (const [s, m] of results) console.log(`${icon[s]} ${s.padEnd(4)} ${m}`);
  const fails = results.filter((r) => r[0] === 'FAIL').length;
  const warns = results.filter((r) => r[0] === 'WARN').length;
  console.log(`\n${fails} failed, ${warns} warnings, ${results.length - fails - warns} passed`);
  process.exit(fails ? 1 : 0);
});
