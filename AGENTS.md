# AGENTS.md

Guidelines for coding agents working in this repo. Read [README.md](README.md) for what Muni is and how the repo is laid out, and [docs/requirements.md](docs/requirements.md) for what the app must do. Refer to requirements by their ID (for example `MD-05`).

## Project status

Feature 1, the deployable skeleton ([specs/001-deployable-skeleton](specs/001-deployable-skeleton/spec.md)), and feature 2, sign-in and access ([specs/002-sign-in-and-access](specs/002-sign-in-and-access/spec.md)), are built and deployed: the server, the container image, the Bicep template, the deploy and restore commands, the pipeline, Microsoft sign-in with the allowlist, the access layer, and the sign-in, home, settings and admin pages. Feature 3, lists and tasks working offline ([specs/003-lists-and-tasks-offline](specs/003-lists-and-tasks-offline/spec.md)), is built and deployed: the device's copy in IndexedDB with an outbox, push and pull sync, the list, task and completed pages, and a service worker for starting offline. Its manual checks are done except on an iPhone. Feature 1's cost check and the iPhone checks for features 2, 3 and 3b are still open. Feature 3b, a UX update that makes the screens closer to Microsoft To Do (requirements changed 2026-12-14, ADR-025), is built and deployed ([specs/005-ux-update](specs/005-ux-update/spec.md)), and checked on the main installation and an Android phone. Its iPhone check is still open. Feature 4, sharing and real-time updates ([specs/004-sharing-and-real-time](specs/004-sharing-and-real-time/spec.md)), is built and deployed, and checked on the main installation, an Android phone and an iPhone. Its manual walkthrough with two browsers (T081) is still open. Feature 5, My Day, suggestions and smart lists ([specs/006-my-day](specs/006-my-day/spec.md)), is built and deployed, and checked on the main installation and an Android phone. Its iPhone check is still open. Feature 6, reminders and push notifications ([specs/007-reminders-and-push](specs/007-reminders-and-push/spec.md)), is built and deployed, with notifications turned on and a test reminder delivered on the main installation. Its screen reader walkthrough and the Android and iPhone checks are still open. Feature 7, the admin page ([specs/008-admin-page](specs/008-admin-page/spec.md)), is built and deployed: the users list with blocking, the Usage and health page, and the blocked message at sign-in. Its manual checks were dropped. Feature 7b, invite only and requests to join ([specs/009-invite-only](specs/009-invite-only/spec.md)), is built and deployed. Its screen reader walkthrough and the checks on the main installation and phones are still open. Feature 8, install, monitoring and alerts ([specs/010-install-monitoring-alerts](specs/010-install-monitoring-alerts/spec.md)), is built and deployed, and its health section is checked on the main installation. Its alert tests on the main installation and the checks on an Android phone and an iPhone are still open. See the [roadmap](docs/roadmap.md).

## Language

- Write all documentation, code, comments, identifiers, file names, folder names and commit messages in English.
- Use lowercase kebab-case for Markdown file names (for example `0017-short-title.md`), except for conventional names such as `README.md`, `AGENTS.md` and `LICENSE`.

## Git workflow

- Work directly on `main`. Do not create branches or pull requests.
- Commit and push to `main` when asked. Every push to `main` that changes something deployed (not only documentation, specs or tests) is deployed to the main installation and published as a release, so every commit must pass `pnpm lint`, `pnpm build`, `pnpm test`, and in the pipeline `pnpm test:integration` and `pnpm test:e2e`.
- If updating to a commit needs anything beyond running the deploy command again (for example a new Key Vault secret, a DNS change or a manual step), add an `Upgrade-Note:` trailer to its commit message that says what to do. The release notes list these under *Before you update* ([contracts/release.md](specs/001-deployable-skeleton/contracts/release.md)):

  ```text
  Add Microsoft sign-in

  Upgrade-Note: Add the Key Vault secrets MICROSOFT-CLIENT-ID and MICROSOFT-CLIENT-SECRET before updating.
  ```

## Spec-driven development

New features are built with [GitHub Spec Kit](https://github.com/github/spec-kit) (ADR-017). The skills live in `.claude/skills/speckit-*`, and the project principles in [.specify/memory/constitution.md](.specify/memory/constitution.md).

1. `/speckit-specify` writes `specs/NNN-short-name/spec.md`. Name the requirement IDs the feature covers.
2. `/speckit-clarify` (optional) resolves open questions in the spec.
3. `/speckit-plan` writes the technical plan. It must pass the constitution check and follow the accepted ADRs.
4. `/speckit-tasks` breaks the plan into tasks, and `/speckit-analyze` (optional) checks spec, plan and tasks against each other.
5. `/speckit-implement` carries out the tasks.

Build features in the order of [docs/roadmap.md](docs/roadmap.md), and update its Spec and Status columns as a feature moves along. Features do not get their own branches: Spec Kit tracks the current feature in `.specify/feature.json`, which is not committed. If the constitution and an ADR disagree, the ADR wins, and the constitution is updated with `/speckit-constitution`.

## Architecture decisions

- The decisions live in [docs/adr/](docs/adr/README.md). Read the relevant ADRs before you change something they cover, and do not go against an accepted ADR without saying so.
- A new or changed decision gets a new ADR made from [docs/adr/template.md](docs/adr/template.md), with the next free number, and a row in the table in [docs/adr/README.md](docs/adr/README.md).
- Never edit the decision in an accepted ADR. Write a new ADR, and set the old one's status to **Superseded by ADR-xxx**. Old ADRs are never deleted.

## Repo layout and tooling

- pnpm workspaces (`apps/*`, `packages/*`), Node.js 22 or newer.
- Root scripts run in every package: `pnpm dev`, `pnpm build`, `pnpm test`, `pnpm lint`. `pnpm test:e2e` runs the Playwright tests in `apps/web/e2e` against the built app.
- Types and validation schemas used by both web app and server belong in `packages/shared` (ADR-013).
- Formatting follows [.editorconfig](.editorconfig): UTF-8, LF, 2-space indentation.

## Rules that follow from the ADRs

- Never commit secrets. All configuration is set through environment variables, and every new variable is added to [.env.example](.env.example) (ADR-015).
- The server decides what a user may do. All access checks go through the one shared access layer, for every request and every real-time message (ADR-009).
- No personal data in logs, traces or metrics (ADR-014).
- IDs are UUIDs generated in the app, and deleted rows are kept with `deleted_at` (ADR-011).
- The web app must meet WCAG 2.1 AA (ADR-010).
