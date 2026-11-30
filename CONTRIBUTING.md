# Contributing to ClubConnect

Thanks for helping make campus club life better! This guide explains how to propose changes.

## Ways to contribute

- **Report a bug:** [open a bug report](../../issues/new?template=bug_report.yml) with steps to reproduce.
- **Suggest a feature:** [open a feature request](../../issues/new?template=feature_request.yml) and describe the problem it solves.
- **Improve the docs:** typo fixes and clearer setup steps are always welcome.
- **Send code:** pick an open issue (look for `good first issue`) or discuss your idea in an issue first.

## Development workflow

1. Fork the repository and create a branch from `main`:
   ```bash
   git checkout -b feat/short-description
   ```
2. Set up the project with the emulators. See [Getting started](README.md#getting-started) (Option A needs no accounts).
3. Make your change. Keep pull requests focused on one thing.
4. Run the checks before you push:
   ```bash
   npm run lint
   npx tsc --noEmit
   npm test
   npm --prefix worker test
   ```
   If you changed `firestore.rules`, also run `npm run test:rules` and `npm run test:flows`, and add a test for the new rule.
5. Commit with a clear message, ideally following [Conventional Commits](https://www.conventionalcommits.org), for example `feat: add quiz timer presets` or `fix: keep sidebar scroll position`.
6. Open a pull request and fill in the template.

## Coding guidelines

- **TypeScript everywhere.** Avoid `any` in new code where a type is reasonable.
- **Follow the existing structure:** UI in `src/components/<feature>`, Firestore access in `src/repositories`, logic in `src/services`.
- **Document IDs:** when mapping Firestore documents, spread the data first and then set the ID (`{ ...d.data(), id: d.id }`) so stale stored fields never override the real ID.
- **Security first:** every new collection or field needs matching rules in `firestore.rules`. Never trust the client.
- **No secrets in the frontend.** Anything in a `VITE_` variable is public. Secrets go to the Worker.
- **Stay inside the free tiers.** Prefer cached or pre-computed data over per-user queries, and avoid real-time listeners on documents that change often.
- **Accessibility:** use labelled buttons, keyboard support (`Enter` on clickable cards) and enough colour contrast in both light and dark mode.
- Format with Prettier (`.prettierrc`) and keep ESLint clean.

## Code of conduct

Be respectful and constructive. Harassment or discrimination of any kind is not tolerated. Maintainers may remove comments, commits or contributors that break this rule.
