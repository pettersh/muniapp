# Implementation Plan: Lists and tasks, working offline

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/003-lists-and-tasks-offline/spec.md`

## Summary

Give Muni lists and tasks that work the same with or without a connection, and lay down the sync that sharing, My Day and reminders build on.

- **On the server**: the tables `list`, `membership` and `task`, with `deleted_at` and a `version` from one counter, so that a pull never misses a change ([R2](research.md#r2-the-sync-cursor-a-server-version-number-instead-of-updated_at), [data-model.md](data-model.md)). All writes go through the write gate.
- **Sync**: the app keeps an outbox of changes, each with its own ID and only the fields it changes. `POST /api/sync/push` applies them in order, one result each, and records their IDs so a change sent twice is applied once. Applying changed fields in arrival order gives per-field last write wins (FR-032). `GET /api/sync/pull` returns rows changed after a version, in pages ([R1](research.md#r1-how-changes-travel-a-change-log-pushed-in-order-and-a-pull-by-version), [R3](research.md#r3-each-change-is-applied-once), [contracts/sync-api.md](contracts/sync-api.md)).
- **Access**: every change in a batch is checked with feature 2's `decide()`, with a new membership lookup that reads the database, and a new user action `list.create` ([R6](research.md#r6-access-checks-for-each-change), [contracts/access-layer.md](contracts/access-layer.md)).
- **On the device**: Dexie holds the lists, memberships, tasks from the last 30 days, the outbox and the pull cursor. Screens read it with live queries, so they show at once, offline too. A pull keeps the user's waiting changes on top of the server's rows ([R4](research.md#r4-keeping-the-users-changes-on-top-of-what-the-server-sends), [R5](research.md#r5-the-local-copy-and-the-outbox-dexie), [contracts/local-store.md](contracts/local-store.md)).
- **Starting offline**: a service worker from `vite-plugin-pwa` precaches the app ([R10](research.md#r10-starting-offline-a-service-worker-from-vite-plugin-pwa)). The app syncs at start, in the foreground, when the connection returns and shortly after each change, one tab at a time ([R11](research.md#r11-when-the-app-syncs)).
- **Screens**: home with lists and counts, the list screen with the input field above the keyboard, the "Completed" section in batches (older tasks from the server when online), drag and drop with dnd-kit and a "Move up/Move down" menu, sorting, sharing as text, the task screen, and settings with "Confirm before deleting" and the sync status.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`)

**Primary Dependencies** (new in this feature):

- **Web app**: `dexie` 4.4 and `dexie-react-hooks` 4.4; `vite-plugin-pwa` 2.0 (Workbox 7.4); `@dnd-kit/core` 6.3 and `@dnd-kit/sortable` 10; `fractional-indexing` 4 (also used by the server's tests)
- **Dev**: `fake-indexeddb` 6, `@playwright/test` with Chromium

Existing: Hono, Better Auth, better-sqlite3, Drizzle, Zod, pino, OpenTelemetry, React 19, React Router 7, React Aria Components, i18next.

**Storage**:

- **Server**: SQLite, with the new tables `list`, `membership`, `task`, `sync_counter` and `applied_change`, and `user.confirm_delete` (migration `0002_lists_and_tasks.sql`). All writes go through the write gate (ADR-022).
- **Device**: IndexedDB through Dexie, database `muni`, version 1.

**Testing**:

- **Unit (Vitest)**: shared schemas, validation and the merge of waiting changes; the server's change handlers and access mapping; the web app's local store and sync engine with `fake-indexeddb`.
- **Integration (Vitest)**: push and pull against a real SQLite file, with the access tests and a log scan.
- **Accessibility**: `vitest-axe` on every new page in both themes, and the contrast test for the list colors.
- **End to end (Playwright, Chromium)**: start offline, offline changes reaching the server, a conflict between two devices. New `pnpm test:e2e`, run in CI after the build.
- **By hand**: real phones (quickstart section 4).

**Target Platform**: Linux container on Azure Container Apps, one replica always running (ADR-023); Safari on iOS 17+ and Chrome on Android 10+, in the browser and installed on the home screen

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- Lists shown in under 2 seconds on a mid-range phone, online or offline (NF-07, SC-004). The home page reads only Dexie, never the network.
- A list with 5,000 completed tasks opens in under 2 seconds (SC-005): the "Completed" section starts collapsed, and reads 50 tasks at a time from an index.
- Offline changes reach the server within 10 seconds after the connection returns (SC-007).
- A push of 100 changes is applied in one write transaction per change, well under a second on SQLite.

**Constraints**:

- **Access**: every change is checked by the access layer, one at a time.
- **Privacy**: no list names or task titles in logs, traces or metrics (OB-02). The sync log has change types, outcomes and counts only.
- **No new service**: no cloud resource and no always-on process (constitution VII). The service worker runs in the browser.
- **Offline first**: no screen waits for the server to show data (constitution III).

**Scale/Scope**: under 20 users per installation; a few hundred lists and tens of thousands of tasks in all; 4 screens (home, list, task, settings).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names L-01 to L-03, TA-01 to TA-06, UX-02, UX-03, UX-05 to UX-09, NF-04 to NF-07, PWA-02, PWA-03, PWA-07, and TA-08 for the star. The requirements were changed before the plan: UX-01 removed and CO-02 made per field (clarifications 2026-12-11). The plan relies on ADR-001, 003, 009, 010, 011, 013, 014, 015, 022 and 023. The `version` counter is how ADR-011's "fetch everything changed since the last sync" is done ([R2](research.md#r2-the-sync-cursor-a-server-version-number-instead-of-updated_at)); `updated_at` is still set by the server, so no new ADR is needed. |
| II. The server decides access | Pass | Push, pull and the completed endpoint go through the access layer: routes are declared, and each change is checked with `decide()` and a lookup that reads `membership`. A task change uses the task's list on the server, never one sent by the app. The administrator gets no list access. Tests cover owner, editor and non-member for every action. |
| III. Offline first | Pass | Every screen reads and writes Dexie first, and changes wait in the outbox. IDs are UUIDs made in the app. The server sets `updated_at` and `version`, deleted rows are kept with `deleted_at`, and conflicts are last write wins per field. Older completed tasks need a connection, as the spec states (clarification 2). |
| IV. One contract | Pass | The change types, pull and completed schemas, text limits, colors, sort orders and the merge of waiting changes live in `packages/shared`. The server validates every change with them. |
| V. Accessible | Pass | React Aria for controls; dnd-kit with a keyboard sensor, translated announcements, and a "Move up/Move down" menu. Live regions for completing, deleting, undo, moves and sync status. axe on every new page in both themes, and a contrast test for every list color. Keyboard and screen reader use is in spec FR-043. |
| VI. Privacy and secrets | Pass | Logs have IDs, change types, outcomes and counts only, and an integration test scans them for list names and task titles. `applied_change` stores outcomes, not content. Signing out deletes the device's copy. No new secrets or environment variables. |
| VII. Simple and cheap | Pass | No new resource or process. The new tables are in the same SQLite file and are replicated by Litestream. The daily cleanup of `applied_change` runs in the server's own process. |
| VIII. Two languages | Pass | All new texts, including rejection messages, sync status, dnd-kit announcements and the shared text's fallback message, come from `packages/shared/src/i18n/{nb,en}.json`. Dates use the language in use. The translation test covers both. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build` and `pnpm test` must pass, and CI also runs `pnpm test:e2e`. The migration runs when the server starts, so updating needs no step beyond the deploy command, and no `Upgrade-Note:`. |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Endpoints**: `POST /api/sync/push`, `GET /api/sync/pull` and `GET /api/lists/:listId/completed`, all declared, validated with shared schemas, and behind the origin check and the write gate.
- **Tables**: `list`, `membership`, `task`, `sync_counter`, `applied_change`. `applied_change` rows are deleted after 30 days; they hold no user content and are never synced, as feature 2 noted for sessions.
- **A user action**: `list.create`, added to the policy and its tests.
- **A CI step**: `pnpm test:e2e`, using a browser on the CI runner, not a new service.

## Project Structure

### Documentation (this feature)

```text
specs/003-lists-and-tasks-offline/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R19)
├── data-model.md        # Phase 1: list, membership, task, sync_counter, applied_change
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── sync-api.md          # push, pull, completed tasks, pages
│   ├── access-layer.md      # list.create, membership lookup, per-change checks, tests
│   └── local-store.md       # Dexie schema, outbox rules, sync status
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── lists/
│   ├── fields.ts             # name, title, due date, color, task sort, sort key rules
│   ├── colors.ts             # the 8 color names and next-color rule
│   └── merge.ts              # applying a change to a row (app: waiting changes; tests)
├── api/
│   ├── sync.ts               # change types, push request and results, pull response
│   ├── completed.ts          # completed tasks page
│   └── me.ts                 # + confirmDelete
└── i18n/{nb,en}.json         # lists, tasks, sync, rejections, announcements

apps/server/src/
├── access/
│   ├── policy.ts             # + list.create
│   └── membership.ts         # MembershipLookup from the database
├── sync/
│   ├── push.ts               # POST /api/sync/push: validate, decide, apply, record
│   ├── apply.ts              # one handler per change type, version counter
│   ├── pull.ts               # GET /api/sync/pull: pages, 30-day filter, counts, settings
│   └── applied-changes.ts    # idempotency and the daily cleanup
├── api/completed.ts          # GET /api/lists/:listId/completed
├── db/schema.ts              # + list, membership, task, sync_counter, applied_change, user.confirm_delete
└── app.ts                    # registers the new routes

apps/server/drizzle/0002_lists_and_tasks.sql
apps/server/scripts/seed-completed.ts       # dev-only: many completed tasks for the speed check
apps/server/tests/
├── unit/access/policy.test.ts              # + list.create
├── unit/sync/{apply,pull}.test.ts
└── integration/{sync,sync-access,completed,logs}.test.ts

apps/web/
├── vite.config.ts            # + vite-plugin-pwa (generateSW)
├── index.html                # + interactive-widget=resizes-content
├── playwright.config.ts
├── e2e/{offline-start,offline-changes,two-devices}.spec.ts
└── src/
    ├── store/
    │   ├── db.ts             # Dexie schema version 1
    │   ├── changes.ts        # one function per user action: write row + outbox entry
    │   ├── pull.ts           # store a page, re-apply waiting changes, 30-day cleanup
    │   ├── sync.ts           # triggers, Web Lock, retries, push then pull, rejections
    │   ├── owner.ts          # meta.userId check, delete on another user or sign-out
    │   └── sync-status.ts    # useSyncStatus()
    ├── pages/
    │   ├── home-page.tsx     # lists, counts, New list
    │   ├── list-page.tsx     # header in list color, tasks, input, Completed, sort, share
    │   ├── task-page.tsx     # title, due date, important, delete
    │   └── settings-page.tsx # + Confirm before deleting, sync status, sign-out warning
    ├── components/
    │   ├── task-item.tsx     # check circle, star, due date, menu with Move up/down
    │   ├── task-input.tsx    # bottom field, due date shortcut, follows the keyboard
    │   ├── completed-section.tsx
    │   ├── sortable-tasks.tsx  # dnd-kit
    │   ├── undo-toast.tsx
    │   ├── sync-banner.tsx   # replaces offline-notice.tsx
    │   └── announcer.tsx     # polite live region
    ├── session.tsx           # + stored me for offline start, owner check
    └── app.tsx               # + routes, RequireSession offline with a stored user
apps/web/tests/*.test.tsx      # pages, axe, store, sync engine
apps/web/tests/contrast.test.ts  # + list colors

.github/workflows/main.yml     # + pnpm test:e2e
package.json                   # + test:e2e
```

**Structure Decision**: the existing monorepo (ADR-013). The sync service gets its own folder on the server, `apps/server/src/sync/`, and the device's store its own folder in the web app, `apps/web/src/store/`, because features 4 to 6 add change types and tables to both. Shared rules for fields and for applying a change live in `packages/shared/src/lists/`, so the app and the server cannot disagree.

## Order of work

1. **Shared**: field rules, colors, change and pull schemas, the merge, translations.
2. **Server**: migration and schema, the membership lookup and `list.create`, then push with its handlers and idempotency, pull, the completed endpoint, and their access and log tests.
3. **Device store**: Dexie schema, change functions, pull and merge, the owner check, the sync engine and status, tested with `fake-indexeddb` and a fake server.
4. **Screens**: home and list (US1), complete and the "Completed" section (US2), sync banner and settings (US3), then edit, undo, drag and the menu (US5), sorting and sharing (US6).
5. **Service worker** and the offline start in `RequireSession`, then the Playwright tests.
6. **Main installation and phones**: Android first; iPhone when one is available.

## Complexity Tracking

No violations to justify. Two choices are worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| A `version` counter beside `updated_at` | A pull must never miss a change, and two writes can share a millisecond or the clock can move back | Comparing `updated_at` alone can miss rows; the counter is one row and one column |
| `applied_change`, the record of applied changes | A batch may be sent again after a lost answer, and moves and undo are not safe to apply twice | Making each change type safe to repeat on its own is fragile, and must be checked again for every new type in features 4 to 6 |
