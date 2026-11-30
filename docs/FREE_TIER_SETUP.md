# ClubConnect: free-tier setup (₹0, no credit card)

Every service below has a free plan that doesn't ask for a card. Do the steps in order; each takes 5–10 minutes.
Values marked `→ .env.production` go into `club_connect/.env.production` (and `.env.development` for local testing).

---

## 1. Firebase (stays on the free Spark plan)

1. **Don't upgrade to Blaze.** Nothing here needs it.
2. Firebase console → **Authentication → Sign-in method**: enable **Email/Password**.
3. Firebase console → **Authentication → Settings → Authorized domains**: add your Cloudflare Pages domain (step 4) once you have it.
4. Deploy rules and indexes (from `club_connect/`):
   ```powershell
   npx firebase login
   ```
   ```powershell
   npx firebase deploy --only firestore,database --project club-connect-497d8
   ```
   This locks the database to the rules in `firestore.rules`, creates the indexes in `firestore.indexes.json`, and locks the unused Realtime Database.
5. **Make yourself admin** (one time): Firestore console → `users` → your user document → set `role` to `ADMINISTRATOR`.
6. **Campus email domains:** Firestore console → create collection `config`, document `app`, field `allowedEmailDomains` (array) = `["youruniversity.edu"]`. The rules then block sign-ups from other domains.
   Also set `VITE_ALLOWED_EMAIL_DOMAINS=youruniversity.edu` → .env.production (the sign-up form shows the hint and checks early).
7. **Service account for the Worker:** Project settings → **Service accounts → Generate new private key**. Keep the JSON file **outside** the project folder and never commit it.

## 2. Gemini API key (free tier)

1. https://aistudio.google.com → **Get API key → Create API key** (in a project without billing).
2. **Delete the old key** that was hardcoded in `scratch/` earlier. It's leaked.
3. Check the daily request limit for `gemini-3.1-flash-lite` on the AI Studio rate-limits page, and set `AI_GLOBAL_DAILY_LIMIT` in `worker/wrangler.toml` to about 90% of it.

## 3. Cloudinary (uploads)

1. Sign up at https://cloudinary.com (free plan).
2. Dashboard → copy **Cloud name**, **API Key**, **API Secret**.
3. `VITE_CLOUDINARY_CLOUD_NAME=<cloud name>` → .env.production, and `CLOUDINARY_CLOUD_NAME` in `worker/wrangler.toml`.

## 4. Cloudflare (Worker + website hosting)

From `club_connect/worker/`:

```powershell
npx wrangler login
```
```powershell
npx wrangler kv namespace create CACHE
```
Paste the printed `id` into `wrangler.toml` (`REPLACE_WITH_KV_NAMESPACE_ID`). Then set the secrets (each command asks you to paste the value):

```powershell
Get-Content C:\path\to\service-account.json -Raw | npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
```
```powershell
npx wrangler secret put GEMINI_API_KEY
```
```powershell
npx wrangler secret put CLOUDINARY_API_KEY
```
```powershell
npx wrangler secret put CLOUDINARY_API_SECRET
```
```powershell
npx wrangler deploy
```

Copy the Worker URL it prints (`https://clubconnect-api.<name>.workers.dev`) and set `VITE_WORKER_URL=<that URL>` → .env.production.

**Website (Cloudflare Pages, unlimited bandwidth):** Cloudflare dashboard → Workers & Pages → Create → Pages → connect your Git repo (or upload the `dist` folder):
- Build command: `npm run build`
- Output directory: `dist`
- Root directory: `club_connect`
- Environment variables: copy everything from `.env.production`

Then add the Pages URL (e.g. `https://clubconnect.pages.dev`) to:
- `ALLOWED_ORIGINS` in `worker/wrangler.toml` (then `npx wrangler deploy` again)
- Firebase → Authentication → Authorized domains

## 5. Push notifications (Firebase Cloud Messaging, free)

1. Firebase console → Project settings → **Cloud Messaging** → Web Push certificates → **Generate key pair**.
2. Copy the key and set `VITE_FIREBASE_VAPID_KEY=<key>` → .env.production.
3. The Worker sends pushes with the same service account (no extra secret).

## 6. Email (Brevo free plan: 300 emails/day)

1. Sign up at https://www.brevo.com → **Senders** → add and verify the address you'll send from.
2. **SMTP & API → API keys** → create a key.
3. In `worker/`:
   ```powershell
   npx wrangler secret put BREVO_API_KEY
   ```
4. In `worker/wrangler.toml` set `EMAIL_FROM` (the verified sender) and `APP_URL` (your Pages URL).
   Emails are used only for 24-hour event reminders and certificate links, capped at `EMAIL_DAILY_LIMIT` (280).

## 7. Scheduled jobs key

The Worker runs its jobs (reminders, push delivery, nightly badges/challenges/leaderboard, certificates) as separate runs. Protect those routes with a random key:
```powershell
npx wrangler secret put INTERNAL_KEY
```
(Paste any long random string, e.g. from a password generator.) Then `npx wrangler deploy` again.

Admins can also trigger jobs from the app: **Admin → Certificates → Issue pending certificates now**, and **Leaderboard → Rebuild now**.

## 8. Admin "System health" gauges (free)

So the admin console can show today's Firestore reads/writes against the free limits:
Google Cloud console → **IAM** → find the Worker's service account (the `client_email` in the key) → **Grant access** → role **Monitoring Viewer**. No billing needed.

## 9. App Check (optional but recommended)

1. https://www.google.com/recaptcha/admin → create a **reCAPTCHA v3** key for your Pages domain.
2. Firebase console → **App Check** → register the web app with reCAPTCHA v3 (paste the secret key).
3. `VITE_RECAPTCHA_V3_SITE_KEY=<site key>` → .env.production.
4. Once you've confirmed the app works, click **Enforce** for Firestore in App Check.

---

## What runs where

| Piece | Service | Free limit to watch |
|---|---|---|
| Login | Firebase Auth | — |
| Data | Firestore (Spark) | 50k reads / 20k writes per day (resets ~1:30 pm IST) |
| Catalog, AI proxy, upload signing, reminders, push, badges, certificates | Cloudflare Worker (+ cron) | 100k requests/day; 50 outgoing requests per run |
| Catalog cache | Workers KV | 100k reads / 1k writes per day |
| Push notifications | Firebase Cloud Messaging | free |
| Email | Brevo | 300/day (capped at 280) |
| Website | Cloudflare Pages | unlimited bandwidth |
| Images & documents | Cloudinary | free-plan credits (images are compressed before upload) |
| AI | Gemini free tier | daily cap per project (see AI Studio) |

## How the app stays inside 50k reads/day
- Students browse clubs/events from the Worker's cached catalog (rebuilt every 10 min). That's 0 Firestore reads per student.
- The leaderboard and ranks come from precomputed documents (`publicStats/leaderboard*`), costing 1–3 reads.
- No screen downloads a whole collection (users, attendance, badges) anymore.
- Firestore's offline cache is on, so returning visits re-read only what changed.

## Local development
`.env.development` has `VITE_REQUIRE_EMAIL_VERIFICATION=false` so existing test accounts aren't blocked.
Without `VITE_WORKER_URL`, the app falls back to Firestore for the catalog and to template answers for AI, so it still runs.
