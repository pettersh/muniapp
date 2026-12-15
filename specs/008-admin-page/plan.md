# Implementation Plan: Admin page

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/008-admin-page/spec.md`

## Summary

Show the administrator every user, how each got in and when they were last active, and let them block and unblock a user. Add usage statistics as counts and small charts, on a page of their own for the administrator, Usage and health. Show only totals, never what anyone keeps in Muni.

- **The pages' data** ([R9](research.md#r9-one-answer-per-page-counted-when-it-is-opened), [R11](research.md#r11-what-each-figure-counts), [contracts/admin-api.md](contracts/admin-api.md)):
  - `GET /api/admin` now answers the users in one strict answer, counted from the database when the page opens;
  - `GET /api/admin/usage` answers the statistics; the app sends its time zone, so tasks completed per day follow the administrator's local date;
  - the allowlist keeps its own routes.
- **Blocking** ([R1](research.md#r1-blocked-a-time-on-the-user-row-and-a-history-table), [R2](research.md#r2-blocking-ends-every-session-in-the-same-transaction), [R3](research.md#r3-refusing-sign-in-better-auths-session-hook)):
  - `PUT` and `DELETE /api/admin/users/:userId/block`;
  - `user.blocked_at` and `blocked_by`, and a history table `user_block`;
  - blocking deletes the user's sessions, devices and handoffs in one transaction, and closes their live streams. Open pages find out at once through the live stream and a `401`;
  - Better Auth's `session.create.before` hook refuses a blocked user's sign-in with `account_blocked`; the actor middleware refuses them too, as defence in depth;
  - the administrator can never be blocked.
- **What blocking leaves alone** ([R5](research.md#r5-no-notifications-to-a-blocked-user), [R6](research.md#r6-invitation-links-from-a-blocked-user-stop-working), [R7](research.md#r7-a-blocked-owners-lists-nothing-to-build)):
  - lists, memberships, tasks, My Day and reminders are unchanged, and a blocked owner stays owner;
  - no notification is sent: due reminders are settled as `skipped`;
  - their invitation links are `unavailable` until they are unblocked.
- **Better figures** ([R8](research.md#r8-last-active-at-most-once-an-hour-from-the-actor-middleware), [R10](research.md#r10-the-platform-of-each-signed-in-device)):
  - `last_active_at` is written by the actor middleware at most once an hour, so "active in the last 24 hours" is right;
  - each session keeps a coarse platform (`ios`, `android`, `desktop`, `other`) for the device chart. The User-Agent is still not stored.
- **Access** ([R12](research.md#r12-access-one-new-user-action-admin-only), [contracts/access-layer.md](contracts/access-layer.md)): a new admin-only user action, `user.block`, and a route access variant `{ user: action }`.
- **Screens** ([R13](research.md#r13-charts-without-a-chart-library), [R14](research.md#r14-the-page), [R16](research.md#r16-statistics-on-a-page-of-their-own-usage-and-health), [contracts/screens.md](contracts/screens.md)): the admin page has new users first, then all users with sorting, then the allowlist. The statistics are on the new Usage and health page at `/admin/usage`, below "Admin" in the profile menu, where feature 8 adds the health figures. The charts are HTML lists with decorative bars, so the numbers are the text alternative. The sign-in page gets the blocked message.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`)

**Primary Dependencies**:

- **No new package**, on the server or in the web app. The charts are HTML and CSS ([R13](research.md#r13-charts-without-a-chart-library)). Better Auth's admin plugin is not used ([R4](research.md#r4-not-better-auths-admin-plugin)).
- **Existing**: Hono, better-sqlite3, Drizzle, Zod, pino, OpenTelemetry, Better Auth 1.7, React 19, React Router 7, React Aria Components, i18next, `Intl` for dates, relative times, numbers and time zones.

**Storage**:

- **Server**: SQLite, migration `0006_admin_page.sql`: `user.blocked_at` and `blocked_by`, `session.platform`, and the table `user_block` ([data-model.md](data-model.md)). All writes go through the write gate (ADR-022).
- **Device**: nothing. The admin page and the Usage and health page need a connection (FR-022) and are not stored offline.
- **Configuration**: no new variable.

**Testing**:

- **Unit (Vitest)**: the shared schemas and `signInErrorMessageKey`; `decide` for `user.block`; `invitationState` with a blocked creator; the platform from headers; the figures' day buckets across midnight and daylight saving; the sender's skip for a blocked user; the migration `0006` on a feature 6 database.
- **Integration (Vitest)**: `GET /api/admin` and `GET /api/admin/usage` against test data with known figures and the search for names; blocking and unblocking, with sessions, devices, handoffs, live streams and data before and after; the refused sign-in through the fake Microsoft and through the handoff; invitations; last active; the access table; the log scan.
- **Component (Vitest, Testing Library, axe)**: the admin page's sections, sorting, rows, dialogs, announcements and offline notice; the Usage and health page's figures, charts and offline notice; the profile menu's entry; the sign-in page's blocked message.
- **End to end (Playwright, Chromium)**: block a user with a list open in a second context, see it reach the sign-in page, unblock, sign in again.
- **By hand**: the main installation, an Android phone and an iPhone ([quickstart.md](quickstart.md)).

**Target Platform**: Linux container on Azure Container Apps, one replica always running (ADR-023); Safari on iOS 17+ and Chrome on Android 10+ for the blocked user's devices; any current browser for the administrator.

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- The admin page shows 100 users within 2 seconds on a phone on a mobile connection (SC-010): one request, an answer of about 30 KB, a few aggregate queries.
- A blocked user's open, online page is signed out within 5 seconds (FR-009, SC-002).
- Last active costs at most one write per user per hour.

**Constraints**:

- **Privacy**: the admin page's answer holds names and addresses of users, which the administrator may see (AD-02), and the Usage and health answer holds no user at all; neither holds list or task content, list ID or member pairs (FR-017, AD-05). Device platforms only as totals (FR-030). Logs hold outcomes and counts only (FR-020).
- **Access**: every route through `protectedRoute`; the administrator still has no list access (FR-018).
- **Undo**: unblocking must undo a block completely, so blocking deletes only sessions, devices and handoffs, which a new sign-in makes again.
- **No new service**, job or Azure resource (constitution VII).
- **Old app versions**: an app from before this feature calls `GET /api/admin` and looks only at the status, so the new answer does not break it.

**Scale/Scope**: under 20 users per installation, page tested with 100. 1 new table, 3 new columns, 3 new routes and 1 changed route, 1 new action. The admin page is rebuilt, the Usage and health page is new, and the sign-in page and the code entry get one message.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names AD-01 to AD-05, AD-07 and AC-14, all Must since 2026-12-15. AD-01, AD-05, AD-07 and AD-12 were changed on 2026-12-15 to put the statistics, and later the health figures, on a page of their own ([R16](research.md#r16-statistics-on-a-page-of-their-own-usage-and-health)); that is a layout decision within the requirements, so no ADR is needed. The plan relies on ADR-007, 009, 010, 011, 012, 013, 014, 022, 023, 025, 026 and 027 (ADR-024, superseded by ADR-027, for the allowlist on the same page), and goes against none. One change to the spec is part of this plan: its assumption that nothing new is stored for the statistics now says that each session keeps a coarse platform ([R10](research.md#r10-the-platform-of-each-signed-in-device)). That is a design detail, not a new decision, so no ADR is needed. Section 10 of the requirements already lists `blocked_at`. |
| II. The server decides access | Pass | `GET /api/admin` and `GET /api/admin/usage` are protected by `admin.view`, the block routes by the new admin-only action `user.block`, both through `protectedRoute` and `decide`. Blocking is enforced on the server in three places: the sessions are deleted, Better Auth's session hook refuses sign-in, and the actor middleware refuses a blocked user. Invitations from a blocked user are refused by `findInvitation`. The administrator still has no list access, and the access tests check it. Live streams close for a blocked user; no message reaches them. |
| III. Offline first | Pass | The admin page needs a connection and says so, which the spec states (FR-022), like the allowlist in feature 4. Blocking touches no synced row, so other users' devices see nothing change, and the blocked user's device keeps its copy and outbox. `user_block` is never synced and keeps its rows. Sessions, devices and handoffs are deleted, as account deletion and sign-out already do: ADR-011's rule is for synced rows. |
| IV. One contract | Pass | `adminUser`, `adminResponse`, `usageStats`, `usageResponse` and the `account_blocked` sign-in code live in `packages/shared`. The server's answers are checked against the strict schemas in tests, and the app parses them with the same schemas. |
| V. Accessible | Pass | React Aria for the sort control, buttons and dialogs. Charts are lists of label and number with decorative bars, so they need no separate text alternative, and never rely on color. Relative times carry the full date in the accessible name. Results are announced. axe runs on the page and dialogs in both themes and languages. Spec FR-024 and [contracts/screens.md](contracts/screens.md#keyboard-and-screen-reader) state keyboard and screen reader use. |
| VI. Privacy and secrets | Pass | The page shows only counts of what users keep. The User-Agent is still not stored; only one of four platform values is. `user_block` holds IDs and times only. Logs hold outcomes and counts, never IDs, names or addresses, and the log scan covers every new path. No new secret or variable. |
| VII. Simple and cheap | Pass | No new service, process, package or Azure resource. One table and three columns in the same SQLite file, replicated by Litestream. The figures are counted on request; nothing is stored for them except the session's platform. |
| VIII. Two languages | Pass | Every new text, including the blocked message at sign-in, comes from `packages/shared/src/i18n/{nb,en}.json` ([contracts/screens.md](contracts/screens.md#new-translation-keys)). Dates, relative times and numbers use `Intl` in the language in use. The translation test covers both. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build`, `pnpm test`, and in CI `pnpm test:integration` and `pnpm test:e2e`, must pass. The migration runs at start; nothing else is needed to update, so no `Upgrade-Note:`. |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Routes**: `GET /api/admin` with the users; `GET /api/admin/usage` with the statistics; `PUT` and `DELETE /api/admin/users/:userId/block`; the sign-in error `account_blocked` ([contracts/admin-api.md](contracts/admin-api.md)).
- **Access**: the action `user.block`, the `{ user }` access variant, the blocked check and last active in the actor middleware ([contracts/access-layer.md](contracts/access-layer.md)).
- **Tables**: `user_block`, never synced; `user.blocked_at`, `user.blocked_by`, `session.platform` ([data-model.md](data-model.md)).
- **Screens**: the rebuilt admin page, the new Usage and health page and its menu entry, the blocked message ([contracts/screens.md](contracts/screens.md)).
- **A spec update**: the assumption about what is stored for the statistics, to match R10.

## Project Structure

### Documentation (this feature)

```text
specs/008-admin-page/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R15)
├── data-model.md        # Phase 1: user, user_block, session.platform, invitation state
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── admin-api.md         # GET /api/admin, the block routes, account_blocked
│   ├── access-layer.md      # user.block, the { user } access, the actor, tests
│   └── screens.md           # the admin page, the Usage and health page, the blocked message
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/admin.ts              # adminUser, adminResponse, usageStats, usageResponse
├── api/errors.ts             # + account_blocked, signIn.error.blocked
├── index.ts                  # + export admin
└── i18n/{nb,en}.json         # the admin page, the dialogs, the Usage and health page, the blocked message

apps/server/src/
├── db/schema.ts              # + user.blockedAt, blockedBy; session.platform; userBlock
├── access/
│   ├── policy.ts             # + user.block
│   ├── routes.ts             # + { user: UserAction } access
│   └── actor.ts              # + blocked user is no actor; last active at most hourly
├── auth/
│   ├── auth.ts               # + blockedAt and platform fields; session hooks refuse blocked, set platform
│   ├── platform.ts           # platformFrom(headers)
│   └── handoff-plugin.ts     # redeem answers 403 account_blocked
├── admin/
│   ├── users.ts              # the users with way in and list counts
│   ├── stats.ts              # the figures of R11
│   └── block.ts              # blockUser, unblockUser in one transaction
├── api/admin.ts              # GET /api/admin, GET /api/admin/usage; PUT and DELETE /api/admin/users/:userId/block
├── sharing/invitations.ts    # invitationState and findInvitation: creator blocked → unavailable
├── push/subscriptions.ts     # liveSubscriptionsFor: not for blocked users
├── reminders/sender.ts       # a blocked user's due reminder → skipped
└── app.ts                    # registerAdmin with db, gate, hub, rules

apps/server/drizzle/0006_admin_page.sql
apps/server/tests/
├── unit/{access/policy,auth/platform,admin/stats,sharing/invitation-state,reminders/sender}.test.ts, unit/migration-0006.test.ts
└── integration/{admin,admin-access,block,sign-in,invitations,logs}.test.ts

apps/web/src/
├── pages/admin-page.tsx      # the sections, loading, offline
├── pages/usage-page.tsx      # Usage and health: the figures and the four charts, loading, offline
├── app.tsx                   # + the /admin/usage route
├── components/
│   ├── admin-user-row.tsx    # one user, with the block and unblock dialogs
│   ├── bar-chart.tsx         # a figure with a list of label, number and decorative bar
│   ├── profile-menu.tsx      # + "Usage and health" below "Admin"
│   └── fluent-icons.ts       # + dataUsage
├── pages/sign-in-page.tsx    # the blocked message through signInErrorMessageKey
├── components/code-entry.tsx # account_blocked from the redeem
└── styles.css                # rows, cards, bars
apps/web/tests/{admin-page,usage-page,bar-chart,profile-menu,sign-in-page,contrast,fluent-icons}.test.tsx
apps/web/e2e/admin.spec.ts

specs/008-admin-page/spec.md    # the assumption about what is stored (updated with this plan)
```

**Structure Decision**: the existing monorepo (ADR-013). The admin page's server logic gets its own folder, `admin/`, beside `sharing/` and `account/`, because it reads across every table and writes to sessions, which no other folder does. `api/admin.ts` stays the routes only, as today. The platform is a pure function in `auth/`, next to the hooks that use it. On the device, the page is split into a row and a statistics component, with one small chart component for all four charts.

## Order of work

1. **Shared**: `admin.ts` schemas, `account_blocked`, and the translations, with their unit tests.
2. **Server, schema and access** (US3, US4): the migration and schema, `user.block` and the `{ user }` access, the actor middleware's blocked check, the access table.
3. **Server, blocking** (US3): `block.ts`, the routes, the session hook and the handoff's redeem, `liveSubscriptionsFor`, the sender's skip, and invitations. Integration tests for each FR-008 to FR-016.
4. **Server, the admin page's data** (US1, US2, US4): `users.ts`, with the search for names in the answer.
5. **Server, figures** (US5): last active in the actor middleware, the platform hooks, `stats.ts` and `GET /api/admin/usage`, with test data of known figures.
6. **Web, page** (US1–US4): the admin page, the row, the dialogs and the sign-in message, with axe.
7. **Web, Usage and health** (US5): `bar-chart.tsx`, `usage-page.tsx`, its route and the menu entry, with axe and the contrast test.
8. **End to end, main installation and phones**: Playwright, then quickstart section 3.
9. **Docs**: the roadmap's status, and AGENTS.md's project status. The spec's assumption, and the requirements AD-01, AD-05, AD-07 and AD-12 for the Usage and health page, were updated with this plan.

## Complexity Tracking

No violations to justify. Four choices are worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| Delete the sessions on block, and refuse in the session hook and the actor middleware | Every device must be signed out at once and stay out, and sign-in must say why (FR-009, FR-010) | Only refusing in the actor middleware brings the stolen phone's session back on unblocking, and gives no reason at sign-in |
| A `user_block` history table next to `user.blocked_at` | FR-014 asks for who blocked and unblocked, and when; the sign-in check needs one read | Only columns on the user lose every block but the last; only the table needs a join on every request |
| `session.platform` | The device chart needs the platform, and the User-Agent is not stored (feature 2) | Storing the User-Agent keeps more than the figure needs; push endpoints count only devices with notifications on |
| Last active written by the actor middleware at most hourly | "Active in the last 24 hours" is wrong when the value is only written once a day | A write per request costs more than the figure is worth |
