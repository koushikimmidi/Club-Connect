# ClubConnect — Campus Launch Plan v2 (5,000 students, ₹0 running cost)

Source: the project DPR, checked against the current codebase on 2026-11-19.

## Ground rules
1. **Zero cost.** Every service runs on a free tier that needs **no credit card**. Firebase stays on the **Spark (free) plan**: no Blaze, no Cloud Functions, no paid APIs. If a free limit is hit, that service pauses until the daily reset. You are never billed.
2. **Stack:** React + TypeScript + Firebase (the DPR's Java Swing + MySQL is replaced).
3. **Scope:** every DPR feature, except three you removed:
   - payments (event and membership fees)
   - membership tiers
   - officer approval for joining clubs. Joining is **open**: students join or leave instantly, and officers can only remove members for moderation.
4. **Timeline:** about **4 weeks** to campus launch (§6).

---

## 1. Free stack (what replaces anything that costs money)

| Need | Paid option avoided | Free choice | Free limits that matter |
|---|---|---|---|
| Database | — | **Cloud Firestore (Spark)** | 50k reads, 20k writes, 20k deletes per day; 1 GiB stored |
| Login | — | **Firebase Auth** (email/password, Google sign-in) | Free for email/password |
| Server code (AI proxy, reminders, analytics, push, scoring) | Cloud Functions (Blaze only) | **Cloudflare Workers** + Cron Triggers | 100k requests/day; 10 ms CPU per request (time spent waiting on network doesn't count) |
| Public data cache (clubs, events) | — | **Cloudflare Workers KV** | 100k reads/day, 1k writes/day |
| Website hosting | Firebase Hosting (Spark caps bandwidth at 360 MB/day) | **Cloudflare Pages** | Unlimited bandwidth |
| Images & documents | Cloud Storage (Blaze only, see note) | **Cloudinary** free plan (browser upload, auto-resize, CDN) | Plenty for logos, avatars, gallery and PDFs if images are compressed before upload |
| AI | Paid Gemini tier | **Gemini API free tier** (key stays inside the Worker) | Daily request cap per project, roughly 500–1,000/day for Flash-Lite. Check the exact number in AI Studio |
| Push notifications | — | **Firebase Cloud Messaging** (sent from the Worker) | Free |
| Email (reminders, certificates) | Trigger Email extension (Blaze) | **Brevo** free plan via the Worker | 300 emails/day, so email is used only for important messages |
| Password reset / verify email | — | Firebase Auth built-in emails | Free |
| Bot protection | reCAPTCHA Enterprise | **App Check with reCAPTCHA v3** | Free |
| Usage analytics | — | Google Analytics for Firebase | Free |
| Backups | Scheduled exports (Blaze) | Weekly Worker cron writes JSON exports; admin "Export all data" button | Free |

> **Cloud Storage needs Blaze.** Spark projects can't use any Cloud Storage bucket, and your bucket (`*.firebasestorage.app`) is the new type that requires Blaze. All uploads (avatars, club logos, past-event photos, club documents) move to Cloudinary, so the current `firebase/storage` code gets replaced.
>
> **Realtime Database limit.** The Spark RTDB allows only **100 simultaneous connections**, which isn't enough for 5,000 students. RTDB is removed, and notifications and sessions move to Firestore.
>
> **Gemini free tier and privacy.** Google may use free-tier prompts to improve its products. Don't send phone numbers, college IDs or private messages to the AI; send only event, club and feedback text.

---

## 2. Making 5,000 students fit in 50k reads/day

This is the hardest constraint, so the app is designed around it:

1. **Public catalog cached on Cloudflare, not read from Firestore each time.** A Worker cron rebuilds `catalog.json` (all clubs, upcoming events, venues, leaderboard, announcements) every 10 minutes into Workers KV. Browsing clubs and events costs **0 Firestore reads**; the cron costs about 150 reads per run, roughly 20k reads/day. Officers' edits show up right away for them, and for everyone else within 10 minutes. A "publish now" button triggers an immediate rebuild.
2. **Firestore persistent cache** (`persistentLocalCache`): a returning student re-reads only documents that changed.
3. **Per-student data in one place:** `users/{uid}` holds joined clubs, RSVPs, badges, points and unread count, so the dashboard is about 1–3 reads.
4. **No whole-collection reads.** Every list uses `where` + `limit` + pagination; replace every current `getAll*()` call.
5. **Notifications are paginated** (latest 20) and use one live listener per signed-in user, on their own notifications only.
6. **Precomputed analytics:** the Worker writes `analytics/daily/{date}` once a day, so the admin dashboard costs about 10 reads.
7. **Budget:** about 1,500 daily active students × ~15 reads ≈ 22k, plus about 20k for the catalog cron and officers' and admin use, comes to roughly **45k/day**. That's under the limit but close.
   - **Guardrail:** a counter in KV tracks reads. If the day passes 85%, the catalog refresh slows to every 30 minutes and the admin gets an alert.
   - **Reset time:** Firestore free quotas reset at midnight Pacific time, which is about 1:30 pm IST.

Writes (RSVPs, attendance, messages, forum posts) are about 5–10k/day, well under 20k.

---

## 3. Feature map (every DPR item, implemented for free)

Legend: ✅ works today · 🟡 partial, simulated or no screen · ❌ missing · ⛔ removed by you

### 3.1 Clubs
| Feature | Now | Build |
|---|---|---|
| Club creation & roles (President, VP, Secretary, Member) | ✅ | Only President/VP can create events (rules + UI) |
| Open join / leave | ✅ | Remove leftover join-request UI |
| Sub-clubs | 🟡 | Sub-club list + create on the club page |
| Document management | 🟡 | Documents tab; upload to Cloudinary, metadata in Firestore |
| Announcements | ✅ | Push notification to members on post |
| Membership tiers / join approval | ⛔ | Delete `tierConfig` code |

### 3.2 Events
| Feature | Now | Build |
|---|---|---|
| Types, categories, tags, create/manage | ✅ | Pagination |
| RSVP & waitlist | ✅ | Firestore **transaction** so seats can't be oversold; auto-promote from the waitlist on cancel |
| Recommendations | 🟡 | "Recommended for you" on the dashboard (existing engine, runs in the browser on the cached catalog) |
| Feedback forms | ✅ | AI summary for officers |
| Event reports | 🟡 | Per-event PDF + CSV export (jsPDF, in the browser) |

### 3.3 Venues
| Feature | Now | Build |
|---|---|---|
| Booking | 🟡 | Admin approval queue |
| Availability calendar | ✅ | Per-venue view |
| Requirements (capacity, AV) | 🟡 | Requirement filters when booking |
| Conflict alternatives | 🟡 | Suggest free venues and time slots in the booking dialog |
| Smart conflict alerts (3.11) | ❌ | Checked while booking (in the browser) + notification to the organiser and admin |

### 3.4 Notifications & messaging
| Feature | Now | Build |
|---|---|---|
| In-app notifications | ✅ | Move from RTDB to Firestore |
| Push notifications | ❌ | FCM + service worker; sent by the Worker |
| Forums | 🟡 | Own "Discussion" tab on each club |
| Direct messages | ✅ | Report/block → admin moderation queue |
| Automatic reminders | ❌ | Worker cron every 15 min: push 24 h and 1 h before start; email only for the 24 h reminder |

### 3.5 Attendance & certificates
| Feature | Now | Build |
|---|---|---|
| QR attendance | 🟡 simulated | Real camera scanner (browser `BarcodeDetector` with a small fallback library); QR codes rotate every 30 s and are signed so they can't be screenshotted and shared |
| Manual attendance | ✅ | — |
| Certificates | 🟡 | Generated in the browser with jsPDF from an admin-designed template; students download from "My Certificates" |
| Email certificates | ❌ | Email a **download link** (not an attachment) via Brevo; batched to stay within 300/day |

### 3.6 Dashboard · 3.9 Gamification
| Feature | Now | Build |
|---|---|---|
| Personalised dashboard | ✅ | Recommendations + upcoming RSVPs |
| Activity feed | 🟡 | Student feed built from the cached catalog (new events, announcements, badges) |
| Badges | ✅ | Awarded by the Worker after attendance is recorded (students can't award themselves) |
| Leaderboard | ✅ | Computed by the Worker into the catalog (0 reads for students) |
| Challenges | 🟡 | Progress bars + automatic completion |

### 3.7 Analytics · 3.8 Admin / RBAC
| Feature | Now | Build |
|---|---|---|
| Engagement + feedback analytics | 🟡 | Precomputed daily by the Worker; charts in the admin console (§5) |
| Exportable reports | 🟡 | CSV/PDF on every admin table |
| Access levels | ✅ | Rules done; roles changed only by admin, via a Worker endpoint that sets custom claims |
| Admin panel | 🟡 | Full console (§5) |

### 3.12 Calendar · 3.13 Security
| Feature | Now | Build |
|---|---|---|
| Calendar sync | 🟡 | "Add to Google Calendar" link + `.ics` download on every event (no Google API needed) |
| Secure login | 🟡 | Working "Forgot password"; email verification; sign-up limited to the campus email domain |
| Encryption | ✅ | Firebase encrypts stored data and all connections. Phone numbers are hidden from other students |

---

## 4. Gemini AI (free tier)

- **Key:** stored as a Cloudflare Worker secret, never in the website.
- **Old key:** the key hardcoded earlier in `scratch/` counts as leaked. Create a new key in Google AI Studio and store only the new one.
- **Who it serves:** the Worker checks the user's Firebase login, enforces quotas, and caches repeated answers.
- **Fitting the free daily cap:** AI is focused on officers and admins (about 200 people). Students get a small quota, e.g. **5 requests/day for students, 40 for officers, 100 for admins**. At the cap, the existing offline template assistant takes over, so the AI never just fails.

| Where | Feature |
|---|---|
| Create event | Auto-write title, description, agenda, tags from a one-line idea |
| Club profile | Auto-write description, FAQs, highlights |
| Announcements / broadcasts | Draft, shorten, change tone |
| Engagement | Generate polls, quizzes, challenges for the next event |
| Feedback | Summary: sentiment, top praise, top complaints, action items |
| Certificates | Personalised certificate wording |
| Student dashboard | One-line "why this event" on recommendations (generated once per event and cached, not per student) |
| Admin | "Ask your data" over the precomputed analytics + an AI weekly digest |
| Assistant | Floating assistant (exists), role-aware, through the Worker |

---

## 5. Admin console (full access + clean analytics)

Admins can read and edit everything.

**Sections:**
1. **Overview:** KPIs + charts, plus alerts (pending venue bookings, conflicts, reported content, free-quota usage)
2. **Users:** search and filter (branch, year, role); profile and activity; change role; disable/enable; send password reset; CSV export
3. **Clubs:** create, edit, archive; assign or replace officers; sub-clubs; member lists; health score
4. **Events:** all clubs' events; edit or cancel; attendance; feedback; certificates
5. **Venues & bookings:** catalogue, approval queue, utilisation calendar, conflict log
6. **Approvals & moderation:** officer requests (exists), venue bookings, reported messages and posts
7. **Communication:** campus-wide announcement + push; scheduled broadcasts
8. **Reports:** one-click CSV/PDF with date filters
9. **Audit log:** filters + export
10. **Settings:** allowed email domain, AI quotas, feature switches, academic term dates
11. **Free-tier health:** Firestore reads and writes today vs. limit, AI requests today, emails sent today

**Analytics** (Recharts, from `analytics/daily`):
- **Students:** total, new per week, daily/weekly/monthly active, active % by branch and year
- **Clubs:** members, growth, most/least active
- **Events:** events per week, registrations vs capacity, attendance and no-show rates, top events, category mix
- **Engagement:** how many students attended 0 / 1 / 3 / 5+ events; leaderboard
- **Feedback:** average rating per club and event, sentiment trend, AI themes
- **Venues:** utilisation %, peak-hours heatmap, conflicts

---

## 6. Faster timeline: about 4 weeks

The schedule shrinks from 15 weeks because most screens already exist and I write the code, while you test each day's work. Nothing is skipped. What can't be compressed is your testing time and a short pilot with real students.

| Days | Work | Done when |
|---|---|---|
| **1–3** Foundation | Merge to one Firestore database; remove RTDB; remove payment and tier code; Cloudflare Worker (auth check, Gemini proxy with quotas, set-role); Cloudinary uploads; catalog cache; App Check; deploy rules + indexes; working "Forgot password", email verification, campus-domain sign-up | Tests green; no whole-collection reads; key not in the website |
| **4–8** Core features | RSVP transaction + waitlist; documents tab; sub-clubs; Discussion tab; recommendations; calendar buttons; real QR scanner; venue approval + alternatives + conflict alerts; President/VP event rule; DM report/block | Every §3.1–3.5 row ✅ |
| **9–12** Automation + AI | FCM push; reminder cron; badges, leaderboard and challenges in the Worker; certificate templates + download + email links; all AI features (§4) | Reminders and certificates happen automatically |
| **13–16** Admin console | All 11 sections; daily analytics cron; charts; CSV/PDF exports; "ask your data"; weekly digest; free-tier health panel | Admin can answer any campus question without the Firebase console |
| **17–19** Hardening | Simulated load test (500 students RSVPing to one event at once); mobile layout + installable PWA; fix lint; end-to-end tests in the emulator | No oversold seats; works well on a phone |
| **20–24** Pilot → launch | Pilot with 2–3 clubs (~300 students) for 3–4 days; fixes; officer guide + 15-minute training; campus launch | Pilot feedback OK; quota stays under 85% |

**Speed-ups already built in:** phones are covered by the PWA (no separate mobile app), certificates and reports are made in the browser (no server rendering), and public data is cached (no read-quota work during the pilot).

---

## 7. What I need from you (all free, no card)
1. **Campus email domain** for sign-up (e.g. `@youruniversity.edu`)
2. **New Gemini API key** from Google AI Studio (rotate the old one)
3. Free accounts: **Cloudflare** (Workers + Pages), **Cloudinary**, **Brevo**. You create them; I set everything up and tell you exactly which values to paste where.
4. **Your admin account email**
5. **Pilot clubs** and a target launch date

## 8. Risks
| Risk | Mitigation |
|---|---|
| Firestore free limit on a big day (e.g. a fest launch) | Cloudflare catalog cache, persistent cache, read guardrail with automatic throttling, quota panel for the admin; schedule big event releases right after the quota reset (about 1:30 pm IST) |
| Gemini daily cap reached | Per-role quotas, caching, offline template fallback |
| Email cap (300/day) | Push notifications first; email only for 24 h reminders and certificate links; batched over days |
| Seats oversold | Firestore transactions + load test |
| Fake accounts / abuse | Campus-domain sign-up, email verification, App Check, rules, report/block |
| Data loss | Weekly JSON export + admin export button |
