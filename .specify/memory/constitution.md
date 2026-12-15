<!--
Sync Impact Report
- Version change: 1.4.1 → 1.5.0
- Modified principles: II. The Server Decides Access (only the administrator lets new people in:
  a new account is created only for the administrator, an allowlisted address, the administrator's
  invitation to Muni, or an approved request to join; a list invitation to a person without an
  account becomes a request. ADR-027, which supersedes ADR-024. ADR references updated from ADR-008,
  which ADR-024 superseded, to ADR-027)
- Modified sections: none
- Templates requiring updates: none (plan, spec and tasks templates read this file at runtime)
- Follow-up TODOs: none
-->

# Muni Constitution

This constitution condenses the accepted architecture decisions in [docs/adr/](../../docs/adr/README.md)
and the rules in [AGENTS.md](../../AGENTS.md) into gates that every spec, plan and task list must pass.
Where this file and an accepted ADR disagree, the ADR wins and this file must be corrected.

## Core Principles

### I. Requirements and ADRs Are the Source of Truth

- [docs/requirements.md](../../docs/requirements.md) defines what Muni must do. Every feature spec
  MUST name the requirement IDs it covers (for example `MD-05`), and MUST NOT add behavior that
  contradicts a requirement without first changing the requirements document.
- Every plan MUST list the ADRs it relies on and MUST NOT go against an accepted ADR. A plan that
  needs a different decision MUST propose a new ADR that supersedes the old one; the old ADR is
  never edited or deleted.

### II. The Server Decides Access (NON-NEGOTIABLE)

- All authorization happens on the server, in one shared access layer that checks membership and
  role for every HTTP request and every real-time message (ADR-009). The web app may hide controls,
  but never enforces rules.
- Roles are `owner` and `editor` on a membership, with exactly one owner per list. Only the owner
  invites, removes members, deletes the list and transfers ownership. The administrator role gives
  no access to lists (ADR-009, ADR-027).
- Sign-in is only through external providers via Better Auth; there are no passwords, one-time
  codes or guest mode of our own (ADR-007).
- Only the administrator lets new people in. A new account is created only for the administrator,
  an allowlisted email address, the administrator's invitation to Muni, or a request to join that
  the administrator has approved. A list invitation to a person without an account becomes a
  request; nothing is approved automatically (ADR-027).
- Real-time messages go only to members of the list that changed (ADR-012).

### III. Offline First

- The web app reads from and writes to its local IndexedDB copy first, and sends changes through a
  local change queue when online (ADR-011). Every user-facing feature MUST work offline unless the
  spec states why it cannot (for example sign-in, accepting an invitation or a request to join).
- IDs are UUIDs generated in the app. The server sets `updated_at` on every row, deleted rows are
  kept with `deleted_at`, and concurrent changes resolve as last write wins (ADR-011).
- Muni is a PWA, installable from the home screen on Android and iPhone; no native apps (ADR-001).

### IV. One Contract for App and Server

- Types and validation schemas used by both the web app and the server live in `packages/shared`
  (ADR-013). The server MUST validate all incoming data with the same schemas the app uses.
- A feature that changes data shape MUST change the shared schema first, then both sides.

### V. Accessible by Default

- The web app MUST meet WCAG 2.1 AA (ADR-010). Interactive components use React Aria; drag and
  drop with dnd-kit MUST have a keyboard alternative.
- Every spec with UI MUST state how the feature is used with keyboard and screen reader.

### VI. Privacy and Secrets

- No personal data (names, email addresses, list or task content) in logs, traces or metrics
  (ADR-014).
- Never commit secrets. All configuration comes from environment variables, and every new variable
  is added to [.env.example](../../.env.example) (ADR-015). The repo is public.

### VII. Simple and Cheap to Run

- The whole server is one container on Azure Container Apps with exactly one replica, which always
  runs so that no request waits for a cold start (ADR-023). It serves the web app, the API and
  real-time updates. That replica is the app itself, not an extra always-on process.
- Data lives in SQLite, replicated to Blob Storage with Litestream (ADR-003, ADR-004). Only the instance
  holding the writer lease writes the database or runs Litestream; all writes go through the server's
  write path (ADR-022). Reminders are checked by a timer in the server, run only by that
  instance, and sent as web push; there is no scheduled job (ADR-026).
- A plan MUST NOT add a new service, database, queue or always-on process. If a feature cannot be
  built within these limits, write a new ADR first.

### VIII. Two Languages from the Start

- Every text the user sees MUST exist in Norwegian (Bokmål) and English: screens, error messages,
  push notifications, the install guide and the admin page (NF-18). A feature is not done until
  both languages are complete.
- No user-facing text is hard-coded in components or server responses; it comes from translation
  files. Code, identifiers, logs and documentation stay in English.
- The language follows the phone's setting, and the user can switch in settings. Dates, times and
  numbers are formatted for the chosen language.

## Technology Constraints

| Area | Required choice | Source |
| --- | --- | --- |
| Web app | React, Vite (SPA), React Aria, dnd-kit, Dexie, vite-plugin-pwa | ADR-010 |
| Server | TypeScript on Node.js LTS (22+), Hono or Fastify, Drizzle ORM, Better Auth, web-push | ADR-006, ADR-007 |
| Database | SQLite with Litestream | ADR-003, ADR-004 |
| Hosting | Azure Container Apps, infrastructure as code in Bicep in `infra/` | ADR-023, ADR-021 |
| Deployment | One deploy command for all installations; GitHub Actions with OIDC deploys the main installation when a push changes what runs, with a deploy identity limited to its resource group and the roles the template assigns, and publishes releases; images in GitHub Container Registry; secrets in Key Vault | ADR-021 |
| Monitoring | OpenTelemetry to Application Insights | ADR-014 |
| Domain | muniapp.no | ADR-016 |
| Repo | pnpm workspaces: `apps/web`, `apps/server`, `packages/shared` | ADR-013 |

## Development Workflow

- Work directly on `main` (ADR-017). Spec Kit features do not get their own branches; each feature lives in
  `specs/NNN-short-name/` and is selected through `.specify/feature.json`.
- Write all specs, plans, code, comments, identifiers and commit messages in English. Markdown files
  use lowercase kebab-case names, except conventional names.
- Before a task list is marked done, `pnpm lint`, `pnpm build` and `pnpm test` MUST pass.
- Formatting follows `.editorconfig` (UTF-8, LF, 2-space indentation).

## Governance

- This constitution applies to every `/speckit-*` command. `/speckit-plan` MUST fill in its
  Constitution Check against Principles I–VIII, and any violation MUST be justified in the plan's
  Complexity Tracking table or resolved with a new ADR.
- Amendments are made with `/speckit-constitution`, follow semantic versioning (MAJOR: a principle
  is removed or redefined; MINOR: a principle or section is added; PATCH: wording), and are
  committed together with any ADR that caused them.
- [AGENTS.md](../../AGENTS.md) remains the runtime guide for coding agents.

**Version**: 1.5.0 | **Ratified**: 2026-12-09 | **Last Amended**: 2026-12-15
