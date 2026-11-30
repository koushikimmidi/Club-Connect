# Hardening results (days 17–19)

## Rush-hour registration (load test)

`rules-tests/rsvp-load.test.mjs` runs the same seat-claim steps as the app, all students at once, against the Firestore emulator with the real security rules.

| Students at once | Seats | Confirmed | Waitlisted | Failed | Double-booked |
|---|---|---|---|---|---|
| 40 | 10 | 10 | 30 | 0 | 0 |
| 200 | 50 | 50 | 150 | 0 | 0 |
| 500 | 100 | 100 | 400 | 0 | 0 |

The emulator runs everything on one machine, so its timings (17 s / 92 s / 191 s) say nothing about real response times. The important results are correctness (no overbooking, every student placed) and zero failures.

**Why the design changed:** the first design stored one seat counter on the event document. Firestore sustains only about one write per second on a single document, so with 200 students, 150 failed after two minutes of retries. Seats are now separate documents (`eventSeats/{eventId}_{seatNo}`): students claim random free seats, the waitlist needs no counter, and a cancelled seat passes straight to the next waitlisted student.

Rerun:
```powershell
npm run test:load
```
For a bigger run, set the size first:
```powershell
$env:STUDENTS=500; $env:CAPACITY=100; npm run test:load
```

## End-to-end flows

`rules-tests/flows.test.mjs` walks a full event lifecycle across roles:
- sign-up with a campus email
- join a club
- the president creates an event and requests a venue
- an admin approves it
- seats and the waitlist fill up
- a cancellation promotes the next waitlisted student
- an officer checks students in
- certificates are issued and verified
- discussion moderation
- role protection

It also covers sub-clubs and documents. It checks both that the right actions are allowed and that the wrong ones are refused.

## Phone performance

- **Code splitting:** each page is its own download, and vendor libraries are split out so returning visitors re-download only app code.
- **First load:** about 324 KB compressed, down from about 600 KB.
- **Load on demand:** the charts (admin only), PDF generation and QR scanner load only when used.
- **Installable:** the app ships a web app manifest, icons and theme colour, so phones offer "Add to Home Screen".

## Reliability

- **Error boundary:** a crashing page shows "Something went wrong / Reload" instead of a blank screen, and the menu keeps working. After a new deploy, an old tab shows "ClubConnect was updated: Reload".
- **Free error monitoring:** crashes and unhandled errors are saved to `clientErrors`, at most 5 per session, and listed in Admin → System health.

## Code quality

- **Lint:** 0 errors, down from 316. 235 warnings remain, mostly `any` types for loosely typed Firestore data; they're tracked as warnings for gradual cleanup.
- **Unused code:** unused imports and variables were removed.
- **Rules tests:** 30, plus 2 end-to-end flows and the load test.
- **Other tests:** 375 unit tests and 12 Worker tests.

Run everything:
```powershell
npm run test:all
```

## Phone layout

Every main screen was checked at 375 px for content wider than the screen. Messages was the only page that broke. It now shows one pane at a time on phones (contacts → conversation, with Back), and its "Encrypted & Private" badge, which wasn't accurate, now reads "Private".

## Not covered
- Real phones over mobile data, and iPhone Safari camera scanning.
- Push notifications and email, which need the deployed Worker, Brevo and a VAPID key.
- Load against the real Firestore service. The emulator proves correctness, not production speed. Run a small pilot (2–3 clubs) before campus-wide launch.
