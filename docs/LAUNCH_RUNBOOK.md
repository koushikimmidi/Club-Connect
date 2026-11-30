# ClubConnect launch runbook (days 20–24)

Day numbers are relative: **P** = pilot start, **L** = campus launch. Typical timeline: P = day 20, L = day 24 (or the following Monday).

---

## 1. Before the pilot (P−2 to P−1)

### 1.1 Set up the free services
Follow [FREE_TIER_SETUP.md](FREE_TIER_SETUP.md) sections 1–9. Then, from `club_connect/`:
```powershell
npm run preflight
```
All lines must be **PASS**. A WARN is acceptable only if you knowingly skip that feature (e.g. App Check during the pilot).

### 1.2 Deploy (in this order)
```powershell
npx firebase deploy --only firestore,database --project club-connect-497d8
```
```powershell
cd worker; npx wrangler deploy; cd ..
```
```powershell
npm run build
```
Upload `dist/` to Cloudflare Pages, or push to the connected Git repo.

> Rules and indexes go first: index builds can take a few minutes. Watch Firebase console → Firestore → Indexes until every index says **Enabled**.

### 1.3 First-time admin setup (in the app)
1. Make your admin account: Firestore console → `users/<your uid>` → `role` = `ADMINISTRATOR`.
2. **Admin → Settings:** campus email domains, AI limits, term dates.
3. **Admin → Club Management → Bulk import:** download the templates and import **venues** first, then **clubs** with president emails. Presidents who have signed up become officers automatically.
4. **Admin → Certificates:** set the institution name, signatory and wording, then preview.
5. **Admin → System health:** check that the gauges show numbers (Monitoring Viewer role) and click **Refresh catalog**.

### 1.4 Smoke test (30 minutes, two phones + one laptop)
Use three test accounts with campus emails: student A, student B, and an officer who is president of a test club.

| # | Who | Do | Expect |
|---|---|---|---|
| 1 | A (phone) | Sign up, verify email, Add to Home Screen, turn on notifications | Lands on the dashboard; the push banner disappears |
| 2 | A | Join the test club | Shows Joined; appears in the officer's members list |
| 3 | Officer | Create an event (capacity 1), use **Write with AI**, pick a venue | Event created; venue request appears in Admin → Venues |
| 4 | Admin | Approve the venue | Officer gets the "Venue approved" notification |
| 5 | A, B | Both RSVP | A confirmed, B shows "#1 on the waitlist" |
| 6 | A | Cancel the RSVP | B confirmed and gets the "You got a seat!" notification (push within ~10 min) |
| 7 | Officer | Attendance → Launch Live Scanner; scan B's **My attendance QR** from B's dashboard | B checked in; the event now appears in B's Feedback → Pending |
| 8 | Officer | Attendance → Issue certificates | B sees the certificate; PDF downloads; the verify link opens logged-out |
| 9 | A | Discussion: post a topic; B reports it; Admin → Moderation | The report appears; Remove content works |
| 10 | Admin | Announcements: send to everyone with push | Shows on dashboards; phones get a push |
| 11 | Admin | Overview → **Refresh now**, then **Ask your data** | Charts fill; the AI answers with real numbers |
| 12 | Anyone | Help → send feedback | Appears in Admin → Moderation → Pilot feedback |

Fix anything that fails before inviting the pilot clubs.

---

## 2. Pilot (P to P+3): 2–3 clubs, ~300 students

**Pick:** one large club, one technical club, one cultural club, each with an active president who will run at least one event during the pilot.

**Day P:**
- 15-minute officer training ([OFFICER_TRAINING.md](OFFICER_TRAINING.md)).
- Presidents share the sign-up link and the one-line message from the training doc with their members.

**Every pilot day (admin, about 10 minutes):**
- System health: Firestore reads under ~60% by evening (expect much less than 85%), AI under the campus cap, jobs ran overnight, no new app errors.
- Moderation → Pilot feedback: triage, fix urgent bugs, mark items handled.
- Venues: approve requests.

**Go / no-go for campus launch (P+3):**

| Check | Go if |
|---|---|
| Sign-up → verify → dashboard | ≥ 90% of pilot students who started finished (compare Users count with invites) |
| Event flow | At least 2 real events ran end to end (RSVP → check-in → certificates) |
| Errors | No unresolved "Something's broken" feedback that blocks RSVP, check-in or sign-in |
| Free limits | Peak Firestore reads per day × (5,000 ÷ pilot students) stays under ~40,000 |
| Push / email | Reminders arrived for at least one event |

If any of these fail, extend the pilot 2–3 days, fix, and re-check.

---

## 3. Campus launch (L)

1. **Admin → Settings:** confirm the email domains. Then send the launch announcement with push.
2. Import or confirm all clubs and venues; make sure every club has a president.
3. Share the link through official channels: college email, WhatsApp groups, posters with a QR code to the site.
4. **Schedule big event releases right after the quota reset (~1:30 pm IST)**, not late evening.
5. **First week:** check System health twice a day, and triage Pilot feedback daily.

---

## 4. If something goes wrong

| Problem | What to do |
|---|---|
| Bad web deploy | Cloudflare Pages → Deployments → previous deployment → **Rollback** (instant). |
| Bad Worker deploy | `cd worker; npx wrangler rollback` |
| Rules block something important | Fix `firestore.rules`, then `npx firebase deploy --only firestore:rules`. Firebase console → Firestore → Rules also keeps earlier versions to restore. |
| Firestore read quota near limit | Admin → Settings → turn off AI (saves Worker reads); ask officers to avoid releasing events until after ~1:30 pm IST; the app keeps working from cache. Quota resets at ~1:30 pm IST. |
| Gemini daily cap hit | Automatic: the assistant falls back to templates. Lower the per-role limits in Settings. |
| Email cap hit | Automatic: emails pause until tomorrow; push and in-app notifications continue. |
| Abuse or spam account | Admin → Users → Disable account; Moderation → Remove content. |
| Lost data | Re-import clubs and venues from your CSVs; contact Firebase support for point-in-time recovery on paid plans (not available on Spark, so keep your CSVs). |

**Weekly backup (free):** Admin → Users → Export all, Overview → CSV, Audit log → CSV. Keep them in a shared drive.

---

## 5. Support
- **Students and officers:** Help page in the app (guides + feedback form).
- **Admin contact:** put an email address in the launch announcement for account problems.
- **Track feedback:** Admin → Moderation → Pilot feedback (export CSV weekly).
