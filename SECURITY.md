# Security policy

## Supported versions

Only the latest version on the `main` branch (deployed at https://clubconnect-aa7.pages.dev) receives security fixes.

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Report it privately through GitHub's **[private vulnerability reporting](../../security/advisories/new)** (Security tab → *Report a vulnerability*). Include:

- what you found and where (URL, file or rule);
- steps to reproduce, or a proof of concept;
- the impact you expect (for example, reading another user's data).

You can expect an acknowledgement within a few days. Once the issue is fixed, we're happy to credit you in the release notes if you'd like.

## Scope

In scope: the web app, `firestore.rules`, and the Cloudflare Worker in `worker/`.

Out of scope: denial-of-service and rate-limit testing against the live deployment (it runs on free tiers), social engineering, and issues in third-party services (Firebase, Cloudflare, Cloudinary, Brevo, Gemini).

## How ClubConnect protects data

- All database access is checked by Firestore security rules, which are covered by emulator tests (`npm run test:rules`, `npm run test:flows`).
- API keys and the service account live only in the Worker as encrypted secrets, never in the browser bundle or this repository.
- Uploads are signed by the Worker, with per-folder permissions.
- More detail: [`docs/HARDENING.md`](docs/HARDENING.md).
