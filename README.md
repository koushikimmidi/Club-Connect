<div align="center">

<img src="public/icons/icon-192.png" alt="ClubConnect logo" width="96" height="96" />

# ClubConnect

**Every club on campus. One place.**

A campus platform where students discover clubs, register for events, check in with a QR code, play live quizzes and collect badges and certificates, while club managers and faculty admins run everything from one dashboard.

[![Live demo](https://img.shields.io/badge/Live%20demo-clubconnect--aa7.pages.dev-5b3fff?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://clubconnect-aa7.pages.dev)

[![React](https://img.shields.io/badge/React-18-61dafb?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-5-646cff?logo=vite&logoColor=white)](https://vitejs.dev)
[![Firebase](https://img.shields.io/badge/Firebase-Spark%20(free)-ffca28?logo=firebase&logoColor=black)](https://firebase.google.com)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20Pages-f38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)
[![CI](https://github.com/koushikimmidi/Club-Connect/actions/workflows/ci.yml/badge.svg)](https://github.com/koushikimmidi/Club-Connect/actions/workflows/ci.yml)
[![CodeQL](https://github.com/koushikimmidi/Club-Connect/actions/workflows/codeql.yml/badge.svg)](https://github.com/koushikimmidi/Club-Connect/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

</div>

---

## Table of contents

- [Why ClubConnect](#why-clubconnect)
- [Screenshots](#screenshots)
- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Option A: run locally with emulators (no accounts needed)](#option-a-run-locally-with-emulators-no-accounts-needed)
  - [Option B: connect your own Firebase project](#option-b-connect-your-own-firebase-project)
  - [Set up the Cloudflare Worker](#set-up-the-cloudflare-worker)
  - [Deploy](#deploy)
- [Environment variables](#environment-variables)
- [Testing](#testing)
- [Free-tier budget](#free-tier-budget)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

---

## Why ClubConnect

On most campuses, club life is scattered across WhatsApp groups, Google Forms, paper attendance sheets and notice boards. Students miss events they would have loved, club managers spend hours on spreadsheets, and faculty have no clear picture of what is happening on campus.

**The main motive of ClubConnect is to bring all of campus club life into one simple, free platform** so that:

- **Students** find their people: discover clubs that match their interests, never miss an event, and build a verified record of everything they took part in (badges, points and downloadable certificates).
- **Club managers** spend their time on the club, not on admin: events, approvals, attendance, quizzes, documents and member communication in one place.
- **Faculty administrators** see and steer the whole campus: approve clubs, events and venues, monitor activity, and keep things safe.

It is built to run for a campus of about **5,000 students at zero cost**, entirely on free tiers (Firebase Spark, Cloudflare Workers and Pages, Cloudinary, Brevo, Gemini), so any college can adopt it without a budget.

---

## Screenshots

| Sign in | Student dashboard |
| :---: | :---: |
| ![Sign-in page](docs/images/login.png) | ![Student dashboard](docs/images/student-dashboard.png) |
| **Live quiz results** | **Badges & certificates** |
| ![Live quiz podium](docs/images/quiz-podium.png) | ![Badges and certificates](docs/images/badges.png) |
| **Club manager dashboard** | **Admin events calendar** |
| ![Club manager dashboard](docs/images/manager-dashboard.png) | ![Admin events monitoring](docs/images/admin-calendar.png) |

> Screenshots are taken from the local emulator with test data.

---

## Features

### For students
- **Discover clubs and events** with search, categories and AI-powered recommendations.
- **One-tap registration** with seat limits, waitlists and calendar (`.ics`) export.
- **QR attendance:** show your personal QR code at the door; the officer scans it.
- **Live quizzes:** join from your phone during an event, answer against the clock and see the leaderboard after each question. The winner and runner-up get badges.
- **Points and leaderboard:** 10 points for every event you attend (any club), plus badges and challenges, with a detailed breakdown. The leaderboard refreshes every 10 minutes.
- **Badges and certificates:** interactive 3D badges grouped by club, and verifiable PDF certificates with a public verification link.
- **Club chat, direct messages and announcements**, with push and email notifications you control.
- **Feedback forms** after events, and an in-app AI assistant.

### For club managers (officers)
- **Club dashboard** with members, upcoming events and engagement stats.
- **Events:** create, edit (with venue re-approval), and manage ongoing events; multi-day events supported.
- **Venue booking** with conflict detection and admin approval.
- **Attendance:** QR scanner or manual marking; certificates are issued automatically.
- **Forms (admins):** build surveys, sign-ups and quizzes like in Microsoft Forms (eight question types, sections, branching, opening and closing times, time limit), publish them to every student and club manager, close them at any time, and see charts, single responses and an Excel download. Students see the totals without names.
- **Live quiz studio:** build quizzes with text or image questions and options, a timer and points per question, then host them on a projector with a QR join code.
- **Badges:** design your own (shapes, colours, emoji or image) for tasks such as "attend 3 events", or special awards.
- **Members, approvals, documents, gallery, reports**, and manager-specific notification and privacy settings.

### For faculty administrators
- **Requests:** approve or reject new clubs, events and venue bookings, with a message to the applicant.
- **Events monitoring:** a campus calendar with spanning multi-day events, hover cards and ongoing, upcoming and completed lists.
- **Clubs and users** with filters by role, branch, club and status.
- **Campus tools:** venues, badges and certificates per club, and a private document store per club.
- **Messages:** DM any club manager or student, post in club communities, send campus-wide announcements.
- **Settings:** activity log, system health, moderation and bug reports.

### Platform
- **Installable PWA** that works on phones and desktops, with push notifications.
- **Light and dark themes**, a collapsible sidebar and a responsive layout down to phone width.
- **Security rules** tested against the emulator for every role and flow.

---

## How it works

```mermaid
flowchart LR
    subgraph Client["Browser / installed PWA"]
        UI["React + MUI app<br/>(Vite build)"]
    end

    subgraph Firebase["Firebase (Spark, free)"]
        Auth["Authentication"]
        FS[("Cloud Firestore<br/>+ security rules")]
        FCM["Cloud Messaging<br/>(web push)"]
    end

    subgraph CF["Cloudflare (free)"]
        Pages["Pages<br/>static hosting"]
        Worker["Worker API<br/>+ cron jobs"]
        KV[("KV cache")]
    end

    Cloudinary["Cloudinary<br/>images & files"]
    Brevo["Brevo<br/>email"]
    Gemini["Gemini<br/>AI assistant"]

    Pages -- serves --> UI
    UI -- sign in --> Auth
    UI -- reads & writes<br/>(rules enforced) --> FS
    UI -- signed uploads, AI, stats --> Worker
    Worker -- service account --> FS
    Worker --> KV
    Worker -- signs uploads --> Cloudinary
    UI -- uploads --> Cloudinary
    Worker --> Brevo
    Worker --> Gemini
    Worker --> FCM
    FCM -- notifications --> UI
```

1. **The app talks to Firestore directly.** Every read and write is checked by [`firestore.rules`](firestore.rules), which encode who may do what (students, club officers, administrators). This keeps the app fast and the backend tiny.
2. **The Cloudflare Worker handles what the browser must not.** It holds the secrets and does the work that needs a trusted server:
   - signing Cloudinary uploads;
   - calling Gemini for the AI assistant;
   - sending email through Brevo and push notifications through FCM;
   - running scheduled jobs.
3. **Cron jobs keep things cheap and fresh.**
   - Every 10 minutes: the public club and event catalog, event reminders, push delivery and leaderboard points.
   - Nightly: badges, challenges, analytics and certificates.
   - Weekly: an AI digest for admins.

   Pages read pre-computed results instead of running expensive queries for every student.
4. **Live quizzes run in real time on Firestore.** The host's screen moves the quiz through each question, reveal and leaderboard. Students answer from their phones. The rules accept exactly one answer per question, and only while the timer is running. The correct answers live in a separate document that only officers can read.
5. **Everything is designed for free tiers.** Reads are cached, lists are paginated, and the catalog is served from KV, so a 5,000-student campus stays inside the free quotas.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Material UI 5, React Router 6, Recharts |
| Data & auth | Firebase Authentication, Cloud Firestore (persistent cache), Firebase Cloud Messaging |
| Backend | Cloudflare Workers (TypeScript), Workers KV, Cron Triggers |
| Hosting | Cloudflare Pages |
| Files | Cloudinary (signed uploads) |
| Email | Brevo |
| AI | Google Gemini (`gemini-3.1-flash-lite`) |
| PDFs & QR | jsPDF, qrcode.react, jsQR |
| Testing | Jest, React Testing Library, fast-check, `@firebase/rules-unit-testing`, Node test runner |
| Quality | ESLint, Prettier, TypeScript strict mode |

---

## Project structure

```text
.
├── public/                  # PWA manifest, icons, push service worker
├── src/
│   ├── components/          # UI, grouped by feature
│   │   ├── admin/           #   faculty admin portal
│   │   ├── auth/            #   sign in, sign up, password reset
│   │   ├── badges/          #   badge art and interactive badges
│   │   ├── certificates/    #   certificates and the awards page
│   │   ├── clubs/           #   club discovery and club pages
│   │   ├── dashboard/       #   student dashboard widgets
│   │   ├── events/          #   events, calendar, event details
│   │   ├── leaderboard/     #   leaderboards
│   │   ├── messaging/       #   chat, DMs, announcements
│   │   ├── officer/         #   club manager tools
│   │   ├── quiz/            #   live quiz studio, host and player
│   │   └── shared/          #   design system, loaders, layout pieces
│   ├── context/             # auth, toast and theme providers
│   ├── hooks/               # reusable React hooks
│   ├── repositories/        # Firestore data access per collection
│   ├── services/            # business logic (events, points, quizzes, ...)
│   ├── types/               # shared TypeScript types
│   └── utils/               # helpers (dates, venues, notification preferences)
├── worker/                  # Cloudflare Worker: API, cron jobs, tests
│   ├── src/
│   ├── test/
│   └── wrangler.toml
├── rules-tests/             # Firestore security-rule and flow tests (emulator)
├── scripts/                 # seeding, preflight checks, admin helpers
├── docs/                    # setup, hardening, launch and training guides
├── firestore.rules          # database security rules
├── firestore.indexes.json   # composite indexes
├── firebase.json
└── .env.example             # template for your own environment variables
```

---

## Getting started

### Prerequisites

| Tool | Version | Used for |
| --- | --- | --- |
| [Node.js](https://nodejs.org) | 22.18 or newer (tested on 24) | everything |
| npm | comes with Node | installing packages |
| [Java](https://adoptium.net) | 11 or newer | the Firestore emulator (Option A and tests) |
| Git | any recent | cloning |

The Firebase and Wrangler CLIs are installed as project dev dependencies, so you can run them with `npx`.

```bash
git clone https://github.com/koushikimmidi/Club-Connect.git
cd Club-Connect
npm install
npm --prefix worker install
```

### Option A: run locally with emulators (no accounts needed)

The quickest way to try ClubConnect. Everything runs on your machine against the Firebase emulators with throwaway test accounts. No real project and no cost.

1. **Start the emulators** (keep this terminal open):

   ```bash
   npx firebase emulators:start --only auth,firestore --project demo-clubconnect
   ```

   Auth runs on port `9199`, Firestore on `8181` and the Emulator UI on http://localhost:4000. These match `.env.e2e`.

2. **Seed test data** in a second terminal:

   ```bash
   node scripts/e2e-seed.mjs
   ```

   This creates a club, events and test accounts (a student, a club president and more). All accounts use the throwaway password printed in `scripts/e2e-seed.mjs`.

3. **Run the app** against the emulators:

   ```bash
   npm run dev -- --mode e2e --port 5175
   ```

   Open http://localhost:5175 and sign in with one of the seeded accounts, for example `student2@campus.test`.

### Option B: connect your own Firebase project

1. **Create a Firebase project** at https://console.firebase.google.com. Stay on the free **Spark** plan.
2. **Enable sign-in:** Authentication → Sign-in method → **Email/Password**.
3. **Create a Firestore database** in production mode.
4. **Register a web app:** Project settings → Your apps → Web, and copy the config values.
5. **Create your environment file:**

   ```bash
   cp .env.example .env.development   # for npm run dev
   cp .env.example .env.production    # for npm run build
   ```

   Fill in the `VITE_FIREBASE_*` values. See [Environment variables](#environment-variables).
6. **Deploy the security rules and indexes:**

   ```bash
   npx firebase login
   npx firebase deploy --only firestore --project <your-project-id>
   ```

7. **Start the app:**

   ```bash
   npm run dev
   ```

8. **Make yourself an administrator:** sign up in the app, then in the Firestore console open `users/<your uid>` and set `role` to `ADMINISTRATOR`. Or run `node scripts/set_role.cjs` (see the script header).
9. **(Optional) Restrict sign-ups to your campus:** create `config/app` with an array field `allowedEmailDomains`, for example `["youruniversity.edu"]`, and set `VITE_ALLOWED_EMAIL_DOMAINS`.

### Set up the Cloudflare Worker

The Worker powers uploads, email, push, AI and the scheduled jobs. The core app works without it, but those features need it.

1. Sign in and create the KV namespace:

   ```bash
   cd worker
   npx wrangler login
   npx wrangler kv namespace create CACHE
   ```

   Put the printed `id` into `wrangler.toml`, and update `FIREBASE_PROJECT_ID`, `ALLOWED_ORIGINS`, `APP_URL`, `CLOUDINARY_CLOUD_NAME` and `EMAIL_FROM` for your setup.

2. Add the secrets. Each command asks you to paste the value, which is stored encrypted at Cloudflare:

   ```bash
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT   # the service-account JSON (Project settings → Service accounts)
   npx wrangler secret put GEMINI_API_KEY             # https://aistudio.google.com
   npx wrangler secret put CLOUDINARY_API_KEY
   npx wrangler secret put CLOUDINARY_API_SECRET
   npx wrangler secret put BREVO_API_KEY              # https://www.brevo.com
   npx wrangler secret put INTERNAL_KEY               # any long random string
   ```

   For local development, copy `worker/.dev.vars.example` to `worker/.dev.vars` and fill it in. That file is git-ignored.

3. Deploy the Worker and point the app at it:

   ```bash
   npx wrangler deploy
   ```

   Set `VITE_WORKER_URL` in your `.env.*` files to the printed `https://<name>.<subdomain>.workers.dev` URL.

A full walkthrough of every free service (Firebase, Gemini, Cloudinary, Cloudflare, Brevo, push notifications) is in [`docs/FREE_TIER_SETUP.md`](docs/FREE_TIER_SETUP.md).

### Deploy

```bash
npm run build
npx wrangler pages deploy dist --project-name <your-pages-project> --branch main
```

Then add your Pages domain under Firebase → Authentication → Settings → **Authorized domains**, and add it to the Worker's `ALLOWED_ORIGINS`. Before launch, `npm run preflight` checks your configuration, and [`docs/LAUNCH_RUNBOOK.md`](docs/LAUNCH_RUNBOOK.md) walks through go-live.

---

## Environment variables

Copy [`.env.example`](.env.example) and fill in your values. All `VITE_*` values end up in the browser bundle, so **never put a secret in them**. Secrets belong in the Worker (`wrangler secret put`).

| Variable | Required | Description |
| --- | :---: | --- |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | ✅ | Firebase web app config (public by design) |
| `VITE_WORKER_URL` | ⚙️ | URL of your Cloudflare Worker |
| `VITE_CLOUDINARY_CLOUD_NAME` | ⚙️ | Cloudinary cloud name for uploads |
| `VITE_FIREBASE_VAPID_KEY` | ⚙️ | Web push certificate key (Cloud Messaging) |
| `VITE_ALLOWED_EMAIL_DOMAINS` | – | Comma-separated campus email domains |
| `VITE_REQUIRE_EMAIL_VERIFICATION` | – | `true` to require verified emails |
| `VITE_RECAPTCHA_V3_SITE_KEY` | – | Enables Firebase App Check |
| `VITE_USE_FIREBASE_EMULATOR` | – | `true` to use local emulators |

✅ required · ⚙️ needed for the related feature · – optional

---

## Testing

```bash
npm test                      # 377 unit and component tests (Jest)
npm run test:rules            # Firestore security rules, every role (emulator)
npm run test:flows            # end-to-end permission flows (emulator)
npm run test:load             # rush-hour registration test: many students, few seats
npm --prefix worker test      # Worker unit tests
npm run lint                  # ESLint
npx tsc --noEmit              # type check
npm run test:all              # everything above
```

---

## Free-tier budget

| Service | Free allowance | How ClubConnect stays inside it |
| --- | --- | --- |
| Firebase Firestore | 50k reads / 20k writes per day | persistent cache, paginated lists, pre-computed catalog and leaderboard |
| Cloudflare Workers | 100k requests per day | KV caching, one cron fan-out per job |
| Cloudflare Pages | unlimited static requests | long-lived vendor chunks so returning users re-download only app code |
| Cloudinary | 25 credits per month | client-side image compression and size limits |
| Brevo | 300 emails per day | daily cap (`EMAIL_DAILY_LIMIT`) and per-user preferences |
| Gemini | free-tier rate limits | per-role daily limits and a global cap |

---

## Roadmap

- [ ] Android app on Google Play (Trusted Web Activity via PWABuilder)
- [ ] Custom campus domain
- [ ] Multi-campus support
- [ ] Analytics export for accreditation reports

Have an idea? [Open a feature request](../../issues/new/choose).

---

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, coding style and how to run the checks before opening a pull request, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please do not report security issues in public issues. See [SECURITY.md](SECURITY.md) for how to report them privately.

## License

Released under the [MIT License](LICENSE).

<div align="center">

Made with ❤️ for campus communities.

</div>
