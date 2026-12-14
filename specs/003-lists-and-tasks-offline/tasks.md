---

description: "Task list for feature 3, lists and tasks, working offline"
---

# Tasks: Lists and tasks, working offline

**Input**: Design documents from `specs/003-lists-and-tasks-offline/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec requires access tests for every new action (FR-039, SV-05, SC-011), and measurable checks for offline use, sync, conflicts, logs and accessibility (SC-004 to SC-014). The plan sets the test tools ([research R19](research.md#r19-testing)).

**Organization**: Tasks are grouped by user story, so that each story can be built and tested on its own. The sync core (push, pull, the local store and the sync engine) is in Phase 2, because every story's changes go through it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US6 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared rules, schemas and translations
- `apps/server/src/` and `apps/server/tests/{unit,integration}/` for the server
- `apps/web/src/`, `apps/web/tests/` and `apps/web/e2e/` for the web app

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The new dependencies and the end-to-end test setup.

- [X] T001 Add the dependencies ([plan.md](plan.md) "Primary Dependencies").
  - To `apps/web/package.json`: `dexie` (4.4), `dexie-react-hooks` (4.4), `vite-plugin-pwa` (2.0), `workbox-window` (7.4), `@dnd-kit/core` (6.3), `@dnd-kit/sortable` (10), `fractional-indexing` (4); dev: `fake-indexeddb` (6), `@playwright/test`.
  - To `apps/server/package.json` dev: `fractional-indexing` (4), for tests and the seed script.
  - Run `pnpm install` and commit `pnpm-lock.yaml`.
- [X] T002 [P] Set up Playwright in `apps/web/playwright.config.ts`.
  - Chromium only. A `webServer` that starts the fake Microsoft (`apps/server/scripts/fake-microsoft.ts`) and the built server serving `apps/web/dist`, with `BACKUP_MODE=none` and a temporary database.
  - A helper in `apps/web/e2e/support.ts` that signs in a test user through the fake Microsoft, and a second browser context as the same user.
  - Scripts: `test:e2e` in `apps/web/package.json` (`playwright test`) and in the root `package.json` (`pnpm --filter @muni/web test:e2e`). `pnpm test` must not run Playwright.
- [X] T003 [P] Add a step to `.github/workflows/main.yml` after the build and tests: install Playwright's Chromium (`pnpm --filter @muni/web exec playwright install --with-deps chromium`) and run `pnpm test:e2e`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared rules and schemas, the server tables, the access lookup, push and pull, the local store and the sync engine. Every story needs these.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Shared

- [X] T004 [P] Create `packages/shared/src/lists/fields.ts` with Zod schemas and normalizers, following [data-model.md](data-model.md#validation):
  - `listName` for data-model.md `List.name`, `taskTitle` for `Task.title` (line breaks to spaces before trimming), `dueDate` for `Task.due_date` (a real calendar date), `taskSort` for `Membership.task_sort`, `sortKey` for `Task.sort_key`, and `uuid`.
  - Lengths are counted in code points.
  - Tests in `packages/shared/tests/fields.test.ts`: 100 and 101 code points for names, 255 and 256 for titles, emoji, `2026-02-30` refused.
- [X] T005 [P] Create `packages/shared/src/lists/colors.ts`: the 8 color names for data-model.md `List.color`, and `nextColor(newestListColor | null)` ([research R14](research.md#r14-list-colors)). Tests in `packages/shared/tests/colors.test.ts`.
- [X] T006 Create `packages/shared/src/api/sync.ts` and `packages/shared/src/api/completed.ts`, following [contracts/sync-api.md](contracts/sync-api.md).
  - The change union (10 types), each built from the field schemas in T004 and T005; the push request (1–100 changes); the result (`applied` or `rejected` with `reason` and optional `current`); the pull response; the completed page.
  - Add `confirmDelete` (data-model.md `User.confirm_delete`) to `meResponse` in `packages/shared/src/api/me.ts`.
  - Export from `packages/shared/src/index.ts`. Extend `packages/shared/tests/api-schemas.test.ts`.
- [X] T007 Create `packages/shared/src/lists/merge.ts`: `applyChange(row, change)` for lists, memberships, tasks and settings, following the change rules in [data-model.md](data-model.md#rules-for-changes). It sets only the fields a change names. Used by the app to put waiting changes on top ([research R4](research.md#r4-keeping-the-users-changes-on-top-of-what-the-server-sends)). Tests in `packages/shared/tests/merge.test.ts`.
- [X] T008 [P] Add every text in this feature to `packages/shared/src/i18n/nb.json` and `en.json`: home, list, task and settings screens, the input field and due date shortcut, the "Completed" section, sort orders, sharing, undo, confirmations, the sync banner and status, each rejection reason in [contracts/sync-api.md](contracts/sync-api.md), "not saved", sign-out warning, dnd-kit announcements and "Moved to place {n} of {total}", and the 8 color names. `packages/shared/tests/i18n.test.ts` must pass.

### Server

- [X] T009 Add the tables to `apps/server/src/db/schema.ts` and generate `apps/server/drizzle/0002_lists_and_tasks.sql` with `pnpm --filter @muni/server db:generate`, following [data-model.md](data-model.md#server-tables-sqlite-migration-0002_lists_and_taskssql):
  - `list` (data-model.md `List.id`, `List.name`, `List.color`, `List.created_at`, `List.updated_at`, `List.deleted_at`, `List.version`);
  - `membership` (`Membership.list_id`, `Membership.user_id`, `Membership.role`, `Membership.task_sort` default `manual`, `Membership.added_at`, `Membership.updated_at`, `Membership.deleted_at`, `Membership.version`), with the unique partial index for one owner per list;
  - `task` (`Task.id`, `Task.list_id`, `Task.title`, `Task.due_date`, `Task.important`, `Task.sort_key`, `Task.completed_at`, `Task.completed_by`, `Task.created_by`, `Task.created_at`, `Task.updated_at`, `Task.deleted_at`, `Task.version`), with its two indexes;
  - `sync_counter` (data-model.md `sync_counter.value`, one row inserted by the migration) and `applied_change` (`applied_change.user_id`, `applied_change.change_id`, `applied_change.outcome`, `applied_change.applied_at`);
  - `user.confirm_delete` (data-model.md `User.confirm_delete`, default 1).
  - Check that the migration runs on a database from feature 2 (`apps/server/tests/unit/` with a temporary file).
- [X] T010 [P] Extend the access layer, following [contracts/access-layer.md](contracts/access-layer.md).
  - Add `list.create` to `userActions` in `apps/server/src/access/policy.ts`; allowed for any signed-in user.
  - Create `apps/server/src/access/membership.ts` with `membershipLookup(db)`: the role from data-model.md `Membership.role`, or null when the membership or the list is deleted.
  - Add `visibleListIds(db, userId)` to `apps/server/src/access/membership.ts`, following [contracts/access-layer.md](contracts/access-layer.md#the-membership-lookup); test it in `membership.test.ts`, including a deleted list and a list without a membership.
  - Extend `apps/server/tests/unit/access/policy.test.ts`; add `apps/server/tests/unit/access/membership.test.ts`.
- [X] T011 [P] Create `apps/server/src/sync/applied-changes.ts` ([research R3](research.md#r3-each-change-is-applied-once)).
  - `findOutcome(userId, changeId)` and `recordOutcome(...)` on data-model.md `applied_change.change_id` and `applied_change.outcome`, written through the write gate.
  - `removeOld()` deletes rows by `applied_change.applied_at` older than 30 days. Call it at start and every 24 hours from `apps/server/src/main.ts`, only while the instance holds the writer lease.
- [X] T012 Create `apps/server/src/sync/apply.ts`: one handler per change type, following the change rules in [data-model.md](data-model.md#rules-for-changes) and the mapping in [research R6](research.md#r6-access-checks-for-each-change).
  - Each change runs in one transaction through the write gate. It raises `sync_counter.value` and sets `version` and `updated_at` on every row it writes.
  - Access: `decide()` with `membershipLookup`. For task changes, use data-model.md `Task.list_id` from the database, never a list ID from the app.
  - `list.create` also creates the owner's membership. An existing ID is `invalid`, unless the same user created that row: then it is `applied` and changes nothing ([data-model.md](data-model.md#rules-for-changes)); the same for `task.create`.
  - `task.create` sets data-model.md `Task.created_by` to the actor's user ID, never a value from the app.
  - `task.setCompleted` takes `completedAt` from the change, moved back to server time when it is in the future, and sets `Task.completed_by`.
  - Rejections: `forbidden`, `not_found`, `list_deleted`, `task_deleted`, `invalid`, with `current` when the user may see the row.
  - Unit tests in `apps/server/tests/unit/sync/apply.test.ts` for every change type and every rejection.
- [X] T013 Create `apps/server/src/sync/push.ts`: `POST /api/sync/push`, declared `signedIn`, registered in `apps/server/src/app.ts`.
  - Refuse bodies over 256 KB with `413`. Validate with the shared schema (`validateJson`).
  - For each change in order: a stored outcome is returned as is (FR-030); otherwise apply (T012) and record (T011).
  - Log one line per push with counts per change type and outcome, never names or titles (FR-041).
- [X] T014 Create `apps/server/src/sync/pull.ts`: `GET /api/sync/pull`, declared `signedIn`, following [contracts/sync-api.md](contracts/sync-api.md#get-apisyncpullsinceversion-signedin).
  - Only rows of the lists returned by `visibleListIds` (T010), including deleted rows. No filtering on membership of its own.
  - With `since=0`, leave out deleted tasks and tasks whose data-model.md `Task.completed_at` is more than 30 days ago.
  - Pages of at most 500 rows ordered by `version`, `hasMore`, `completedCounts` for every list, and `settings` from `User.confirm_delete`.
  - Unit tests in `apps/server/tests/unit/sync/pull.test.ts`.
- [X] T015 [P] Return `confirmDelete` from `GET /api/me` in `apps/server/src/api/me.ts`; extend `apps/server/tests/integration/me.test.ts`.
- [X] T016 Write `apps/server/tests/integration/sync.test.ts` against a real SQLite file:
  - each change type applied and visible in a pull; `version` always rises;
  - the same batch sent twice is applied once, with the same results (FR-030);
  - two `task.update` changes to different fields both stay, and to the same field the later wins (FR-032);
  - changes after `list.delete` are `list_deleted`, after `task.delete` `task_deleted`, and `task.restore` works (FR-034);
  - pull paging with `hasMore`, and the 30-day filter on a first pull;
  - a write without the writer lease answers `503 unavailable`.
- [X] T017 Write `apps/server/tests/integration/sync-access.test.ts`, following [contracts/access-layer.md](contracts/access-layer.md#tests-sv-05-fr-039):
  - every change type for owner, editor (a membership row made by the test) and non-member, following the role table;
  - pull isolation between two users, and for the administrator;
  - a change from another origin gets `403 invalid_origin`.

### Web app: the local store and the sync engine

- [X] T018 Create `apps/web/src/store/db.ts`: the Dexie database `muni`, version 1, with the tables and indexes in [contracts/local-store.md](contracts/local-store.md#database), and TypeScript types for rows, outbox entries and `meta`.
- [X] T019 Create `apps/web/src/store/owner.ts` and use it in `apps/web/src/session.tsx` (rule 7 in [contracts/local-store.md](contracts/local-store.md#rules)).
  - After `GET /api/me`, compare `meta.userId`; another user deletes and recreates the database before anything is read or sent. Store `me` in `meta`.
  - `signOutLocal()` deletes the database.
  - Tests in `apps/web/tests/store-owner.test.ts` with `fake-indexeddb`.
- [X] T020 Create `apps/web/src/store/changes.ts`: one function per user action (create, rename, delete list; set task sort; create, update, complete, delete, restore task; update settings).
  - Each writes the row and its outbox entry in one Dexie transaction (rule 1), using the shared field rules (T004) and `applyChange` (T007).
  - New tasks get data-model.md `Task.sort_key` after the last task with `generateKeyBetween` from `fractional-indexing` ([research R7](research.md#r7-order-of-tasks-fractional-keys)).
  - Restore follows rule 3: remove a waiting `task.delete`, or queue `task.restore`.
  - A failed write throws `NotSavedError` and queues nothing (FR-036).
  - Tests in `apps/web/tests/store-changes.test.ts`.
- [X] T021 Create `apps/web/src/store/pull.ts`: store a pull page with waiting changes on top, remove deleted lists with their tasks and memberships, remove deleted tasks, store `version`, `completedCounts` and `settings` (rule 4); and `dropOldCompleted()` for rule 6. Tests in `apps/web/tests/store-pull.test.ts`.
- [X] T022 Create `apps/web/src/store/sync.ts`: the sync engine ([research R11](research.md#r11-when-the-app-syncs), [R12](research.md#r12-session-expiry-and-changing-users)).
  - Push the outbox in batches of 100, then pull until `hasMore` is false, holding the Web Lock `muni-sync`.
  - Results: remove answered entries. For a rejection, read the list name or task title from the device's copy first, then apply rule 5, then emit a rejection event with the reason and that name.
  - `401`: stop, keep the outbox, call the unauthorized handler. Network errors and `502`–`504`: offline, retry after 2, 4, 8 … seconds, at most 60.
  - Triggers: start, `visibilitychange` to visible, `online`, and 500 ms after the last local change. Never in the background.
  - In `apps/web/src/api.ts`, count `502`, `503` and `504` as offline.
  - Tests in `apps/web/tests/sync-engine.test.ts` against a fake server: offline and retry, `401`, every rejection reason, a lost answer followed by a resend.
- [X] T023 [P] Create `apps/web/src/store/sync-status.ts` with `useSyncStatus()` ([contracts/local-store.md](contracts/local-store.md#sync-status)), and `apps/web/src/components/announcer.tsx`: a polite live region with `announce(text)`, at most one sync status message every 5 seconds.
- [X] T024 Start the sync engine from `apps/web/src/app.tsx` when the user is signed in, and stop it on sign-out.

**Checkpoint**: changes made through `store/changes.ts` reach the server and come back in a pull on another database. Stories can begin.

---

## Phase 3: User Story 1 - Create a list and add tasks (Priority: P1) 🎯 MVP

**Goal**: Create a list, add tasks with Enter, see the list and its incomplete count on the home page, in the list's color.

**Independent Test**: Sign in, create a list, add three tasks with Enter between them, go back to the home page and see the list with 3 incomplete tasks. Reload and see everything kept.

### Tests for User Story 1

- [X] T025 [P] [US1] Write `apps/web/tests/home-page.test.tsx`: lists in creation order with color, name and incomplete count; "New list" refuses an empty name and a name of 101 code points with a message; creating a list opens it; axe in both themes and languages.
- [X] T026 [P] [US1] Write `apps/web/tests/list-page.test.tsx`: Enter adds a task, empties the field and keeps focus; an empty or spaces-only task adds nothing; the due date shortcut sets a date on the new task; the header uses the list's color; an unknown list ID shows "not found"; axe.

### Implementation for User Story 1

- [X] T027 [P] [US1] Add the 8 list colors to `apps/web/src/styles.css` as light and dark tokens for data-model.md `List.color`, and extend `apps/web/tests/contrast.test.ts`: 4.5:1 against the background for the title, 3:1 for buttons and the plus button, and 4.5:1 for text on a colored button ([research R14](research.md#r14-list-colors)).
- [X] T028 [US1] Rewrite `apps/web/src/pages/home-page.tsx` (L-03, L-01).
  - Lists from Dexie with `useLiveQuery`, oldest first; each with its color, name and incomplete count, as a link to `/lists/:listId`.
  - "New list" in a React Aria dialog with the name rule from data-model.md `List.name`; creates the list with `nextColor()` and opens it.
  - While the first pull on a new device is running, show that the app is fetching.
- [X] T029 [US1] Create `apps/web/src/pages/list-page.tsx` and its route `/lists/:listId` in `apps/web/src/app.tsx`.
  - Large title and buttons in the list's color (UX-03); incomplete tasks in manual order (data-model.md `Task.sort_key`, ties by ID).
  - "Not found" with a link home when the list is not on the device.
- [X] T030 [US1] Create `apps/web/src/components/task-item.tsx` (display only): title, and data-model.md `Task.due_date` in the language's format, with "overdue" in text or a symbol, not color alone ([research R16](research.md#r16-due-dates)).
- [X] T031 [US1] Create `apps/web/src/components/task-input.tsx` ([research R15](research.md#r15-the-input-field-above-the-keyboard)).
  - Fixed at the bottom; Enter adds through `createTask` and keeps focus (TA-01).
  - The due date shortcut: "Today", "Tomorrow", "Pick a date" (React Aria `DatePicker`).
  - Add `interactive-widget=resizes-content` to the viewport tag in `apps/web/index.html`, and follow `visualViewport` on iPhone.

**Checkpoint**: US1 works on one device, online.

---

## Phase 4: User Story 2 - Complete tasks and bring them back (Priority: P1)

**Goal**: Complete with one tap; a collapsed "Completed" section, filled in batches from the device and, online, from the server.

**Independent Test**: Complete a task, see it in the collapsed "Completed" section; open it, tap the task's circle, and see it incomplete again. Offline, see the note about older tasks.

### Tests for User Story 2

- [X] T032 [P] [US2] Write `apps/server/tests/integration/completed.test.ts`: pages newest first with `next`, deleted tasks left out, `403` for a non-member and for an unknown list ID.
- [X] T033 [P] [US2] Write `apps/web/tests/completed-section.test.tsx`: collapsed with the count; 50 tasks at a time; "Show more"; offline note; online pages from a fake server; tapping the circle makes a task incomplete; completed tasks are not in the home page count.

### Implementation for User Story 2

- [X] T034 [P] [US2] Create `apps/server/src/api/completed.ts`: `GET /api/lists/:listId/completed`, declared `{ list: "list.view" }` with `membershipLookup`, following [contracts/sync-api.md](contracts/sync-api.md). Cursor from data-model.md `Task.completed_at` and `Task.id`, starting with tasks completed more than 30 days ago; `limit` 1–100. Register in `apps/server/src/app.ts`.
- [X] T035 [US2] Add the check circle to `apps/web/src/components/task-item.tsx`: one tap calls `setCompleted` with the device's time for data-model.md `Task.completed_at`; the button's name says the task and whether it is completed; announce "completed" and "not completed" (TA-02).
- [X] T036 [US2] Create `apps/web/src/components/completed-section.tsx` and use it in the list page ([research R9](research.md#r9-rendering-the-completed-section-in-batches)).
  - Collapsed by default, with the count from `meta.completedCounts`.
  - Opened: 50 at a time from `[listId+completedAt]`, newest first; more near the end (`IntersectionObserver`) and with "Show more".
  - When the device's tasks run out: pages from T034 online, not stored; offline, "Older completed tasks need a connection".
  - The first server page starts before the oldest data-model.md `Task.completed_at` on the device, not at "30 days ago", so the device's clock does not matter. Leave out tasks already shown, by ID.
- [X] T037 [P] [US2] Create `apps/server/scripts/seed-completed.ts` and the script `seed:completed` in `apps/server/package.json`, for the speed check (SC-005).
  - Adds `--count` completed tasks to `--list` in a local database.
  - Spread data-model.md `Task.completed_at` evenly over the last 30 days, so a first pull brings all of them to the device. `--older <n>` adds more completed tasks 31–365 days ago, for the server's pages.
  - Each insert raises `sync_counter.value` and sets `Task.version` to the new value, so an existing device gets the tasks in its next pull.

**Checkpoint**: US1 and US2 work online.

---

## Phase 5: User Story 3 - Use the app without a connection (Priority: P1)

**Goal**: Start offline, work offline, see the offline state and the waiting changes, and have them sent when the connection returns.

**Independent Test**: quickstart section 2, step 3, and the end-to-end tests `offline-start` and `offline-changes`.

### Tests for User Story 3

- [X] T038 [P] [US3] Write `apps/web/e2e/offline-start.spec.ts`: after one visit online, the app starts with the network off and shows the lists (FR-027, SC-004).
- [X] T039 [P] [US3] Write `apps/web/e2e/offline-changes.spec.ts`: offline, create a list, add, complete, edit and delete tasks; the banner shows the waiting count; with the network back, the server has every change within 10 seconds (SC-006, SC-007).
- [X] T040 [P] [US3] Write `apps/web/tests/offline.test.tsx`: the banner shows offline and the waiting count; settings show the three sync states; a rejection shows a message naming the list or task; a failed local write shows "not saved"; signing out with waiting changes asks first.

### Implementation for User Story 3

- [X] T041 [US3] Add `vite-plugin-pwa` to `apps/web/vite.config.ts` ([research R10](research.md#r10-starting-offline-a-service-worker-from-vite-plugin-pwa)).
  - `generateSW`, `manifest: false`, precache the build, `navigateFallback: "/index.html"` with a deny list for `/api/`, `/health` and `/manifest.webmanifest`; no runtime caching of the API.
  - Register the service worker in `apps/web/src/main.tsx`, and ask for `navigator.storage.persist()`.
- [X] T042 [US3] Let a signed-in user start offline: in `apps/web/src/session.tsx` use the stored `me` from `meta` when `/api/me` cannot be reached, and in `apps/web/src/app.tsx` let `RequireSession` show the app for the `offline` status with a stored user.
- [X] T043 [US3] Create `apps/web/src/components/sync-banner.tsx` from `useSyncStatus()`, shown on every screen (NF-06), replacing `apps/web/src/components/offline-notice.tsx`. Update `apps/web/tests/navigation.test.tsx`.
- [X] T044 [US3] Show messages for rejected changes and for "not saved" (FR-034, FR-036) in `apps/web/src/components/sync-messages.tsx`: a short message per rejection event that names the list or task and the reason, read by the screen reader.
- [X] T045 [US3] Extend `apps/web/src/pages/settings-page.tsx`.
  - The sync status: everything synced, the number waiting, or offline (UX-07).
  - Sign out and sign out on all devices: when the outbox is not empty, warn and allow cancel; then delete the local database (FR-035).

**Checkpoint**: US1 to US3 work offline and online.

---

## Phase 6: User Story 4 - Keep lists in step across the user's devices (Priority: P1)

**Goal**: Changes on one device show on another when it opens or comes to the foreground; conflicts end the same on both.

**Independent Test**: quickstart section 3, step 1, and the end-to-end test `two-devices`.

### Tests for User Story 4

- [X] T046 [P] [US4] Write `apps/web/e2e/two-devices.spec.ts`: two browser contexts as the same user. One goes offline and renames a task while the other completes it; after both sync, both show the new name and the task completed (FR-032, SC-009). A list deleted in one disappears from the other after it comes to the foreground.
- [X] T047 [P] [US4] Extend `apps/web/tests/sync-engine.test.ts`: `visibilitychange` to visible and `online` start a sync; a pull with a deleted list removes it and its tasks; a pull of a task completed more than 30 days ago is not kept.

### Implementation for User Story 4

- [X] T048 [US4] In `apps/web/src/pages/list-page.tsx`, when the open list disappears after a pull, go to the home page with a short message that the list was deleted.

**Checkpoint**: all P1 stories work.

---

## Phase 7: User Story 5 - Edit, delete and reorder tasks (Priority: P2)

**Goal**: Edit title and due date, delete with confirmation and undo, and reorder by dragging or with the keyboard.

**Independent Test**: Edit a task and reload; delete and undo within 5 seconds; drag a task and see the order on a second device; move a task with "Move up" from the keyboard.

### Tests for User Story 5

- [X] T049 [P] [US5] Write `apps/web/tests/task-page.test.tsx`: edit title (255/256 code points) and due date, clear the due date, delete; axe.
- [X] T050 [P] [US5] Write `apps/web/tests/delete-and-undo.test.tsx`: confirmation when the setting is on, none when off; "Undo" within 5 seconds restores the task in place, before and after the delete was sent.
- [X] T051 [P] [US5] Write `apps/web/tests/reorder.test.tsx`: "Move up" and "Move down" change the order and announce the new place; keyboard dragging with dnd-kit's keyboard sensor; only one task's key changes.

### Implementation for User Story 5

- [X] T052 [US5] Create `apps/web/src/pages/task-page.tsx` and its route `/lists/:listId/tasks/:taskId`: edit data-model.md `Task.title` and `Task.due_date` (React Aria `DatePicker`, with "Remove date"), and delete. Open it from the task's title in `task-item.tsx`.
  - When the open task disappears after a pull, go back to its list with a short message that the task was deleted.
- [X] T053 [US5] Create `apps/web/src/components/undo-toast.tsx` and the delete flow: a confirmation dialog when `settings.confirmDelete` is true (UX-08), then `deleteTask`, then "Task deleted" with "Undo" for 5 seconds calling `restoreTask`; announce both (TA-04).
- [X] T054 [US5] Add "Confirm before deleting" to `apps/web/src/pages/settings-page.tsx`: a React Aria `Switch` that calls `updateSettings` for data-model.md `User.confirm_delete` (FR-014).
- [X] T055 [US5] Create `apps/web/src/components/sortable-tasks.tsx` with `@dnd-kit/core` and `@dnd-kit/sortable` ([research R13](research.md#r13-drag-and-drop-with-a-keyboard-alternative)).
  - Pointer, touch (short press on the handle) and keyboard sensors; announcements from the translations.
  - On drop, give the moved task a data-model.md `Task.sort_key` between its new neighbours; no other task changes.
  - Only incomplete tasks, and only when the list is sorted manually.
- [X] T056 [US5] Add a menu to `apps/web/src/components/task-item.tsx` with "Move up" and "Move down", disabled at the ends, using the same key rule as T055, and announce "Moved to place {n} of {total}".

**Checkpoint**: US5 works on its own and with US1 to US4.

---

## Phase 8: User Story 6 - Sort, rename, delete and share a list (Priority: P2)

**Goal**: Sort a list four ways, mark tasks as important, rename and delete a list, and share it as text.

**Independent Test**: Change the sort order and see it on another device; rename a list; share it as text; delete a list after confirming and see it gone from a second device.

### Tests for User Story 6

- [X] T057 [P] [US6] Write `apps/web/tests/list-menu.test.tsx`: each sort order (alphabetical in the language's order, due date with tasks without a date last, important first); dragging is not offered when not manual, with the hint; the star toggles and is announced; rename with the name rule; delete always asks; share calls `navigator.share`, or copies and says so.

### Implementation for User Story 6

- [X] T058 [P] [US6] Create `apps/web/src/store/sort.ts`: comparators for data-model.md `Membership.task_sort` values: manual (`Task.sort_key`, then ID), alphabetical (`Intl.Collator` with the language in use), due date (`Task.due_date`, nulls last, then manual), important first (`Task.important`, then manual) ([research R16](research.md#r16-due-dates)). Tests in `apps/web/tests/sort.test.ts`.
- [X] T059 [US6] Add the star to `apps/web/src/components/task-item.tsx` and `apps/web/src/pages/task-page.tsx`: toggles data-model.md `Task.important` with `updateTask`; its name says whether the task is important (FR-015).
- [X] T060 [US6] Add the list menu to `apps/web/src/pages/list-page.tsx`.
  - Sort order, saved with `setTaskSort` (UX-05); when not manual, `sortable-tasks.tsx` is off and the hint about manual sorting is shown (FR-019).
  - Rename, with the name rule for data-model.md `List.name` (L-02).
  - Delete, only for the owner, always with confirmation, then home (L-02, FR-003).
- [X] T061 [US6] Create `apps/web/src/lists/share-text.ts` and the "Share" item in the list menu ([research R17](research.md#r17-sharing-as-text)): the list name, a blank line, one incomplete task per line in the order shown; `navigator.share`, otherwise the clipboard and a "Copied" message. Works offline.

**Checkpoint**: all six stories work.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T062 [P] Extend `apps/server/tests/integration/logs.test.ts` (FR-041, SC-014): capture pino's output through pushes of every change type, rejections, pulls and the completed endpoint; fail if it contains any test list name or task title.
- [X] T063 [P] Check every new page with axe in light and dark mode and both languages, and that focus moves to the `h1` on each route change, in `apps/web/tests/navigation.test.tsx` (FR-043, SC-012). Also check that text uses relative units and nothing is cut off at 200% text size, and that list colors, completed tasks, the star and sync states each have a shape, icon or text besides their color.
- [X] T064 [P] Update `README.md`, `apps/web/README.md` and `apps/server/README.md`: lists and tasks, how sync works (pointing to [contracts/sync-api.md](contracts/sync-api.md)), `pnpm test:e2e`, and `seed:completed`.
- [X] T065 Run `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm test:integration` and `pnpm test:e2e`, and fix everything until they pass (quickstart section 1).
- [X] T066 Run quickstart section 2 locally, by hand, with the fake Microsoft: time SC-001 (first list and task within 1 minute of signing in), and check SC-002 (10 tasks with only Enter between them), US2, the offline steps, undo, sorting and sharing.
  - Done 2026-12-14 with `pnpm dev` and the fake Microsoft, steps 1–6 driven in Chromium by a script, with screenshots: all pass. Found and fixed: the "New list" and "Rename list" dialogs now open with the focus in the name field; the "Completed" section no longer asks the server for older tasks (and shows an error) unless the server counts more than the device has. SC-001's timing for a person was not measured, as a script drove the steps.
- [X] T067 Main installation: after the push deploys, run quickstart section 3 (two devices, airplane mode, a list deleted while another device is offline, and the logs in Application Insights).
  - Done 2026-12-11, step 4 (SC-014): Application Insights from the deploy of release muniapp-2026-12-11_1416 to 15:07 UTC, with 21 pushes, 26 pulls and 4 completed pages in real use. The sync log lines hold only counts and outcomes per change type; request lines only the method, route pattern, status and duration; request URLs only list IDs; Better Auth's spans only operation and table names. No exceptions, events or page views. No list names, task titles or other personal data.
  - Done 2026-12-14, steps 1–3, by hand with a laptop and an Android phone: changes show on the other device when it comes to the foreground, the app starts in airplane mode and sends its waiting changes when back online, and a change to a task in a list deleted on the other device is rejected with the "list was deleted" message. All pass.
- [X] T068 Run quickstart section 4 on a real Android phone, installed on the home screen: the input field above the keyboard, TalkBack where it works on the test phone, and the speed checks for SC-004 and SC-005. The iPhone rows wait until an iPhone is available.
  - Done 2026-12-14 on an Android phone, with the app installed on the home screen: the input field above the keyboard, TalkBack, the largest text size, grayscale, and the speed checks SC-004 and SC-005. All pass. The iPhone rows are still to do.
- [X] T069 Update `docs/roadmap.md` (feature 3 status: Done, or "Done, iPhone check pending" with an open question naming what is unchecked) and the project status in `AGENTS.md`.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: T001 blocks everything else. T002 and T003 can follow at any time before the end-to-end tests.
- **Foundational (Phase 2)**: depends on T001. It blocks all user stories.
  - Shared (T004 to T008) before the server and the store.
  - Server: T009 before T010 to T015; T012 before T013; T016 and T017 after T013 and T014.
  - Store: T018 before T019 to T023; T020 and T021 before T022; T024 last.
- **US1 (Phase 3)**: depends on Phase 2.
- **US2 (Phase 4)**: depends on US1's list page and task item (T029, T030). T034 and T037 depend only on Phase 2.
- **US3 (Phase 5)**: depends on US1 (something to show offline). T041 depends only on Phase 2.
- **US4 (Phase 6)**: depends on US1 and US3 (the offline banner and messages).
- **US5 (Phase 7)**: depends on US1 and US2 (the task item with its circle).
- **US6 (Phase 8)**: depends on US1. T060's drag switch needs T055 from US5.
- **Polish (Phase 9)**: after the stories it checks.

### Within each story

Tests come first and must fail, then the server, then the store, then the screens.

### Parallel opportunities

- **Phase 1**: T002 and T003.
- **Phase 2**: T004, T005 and T008 together; T010, T011 and T015 once T009 is done; the server (T009 to T017) next to the store (T018 to T023).
- **Across stories**: US2's server endpoint (T034) and the service worker (T041) next to US1. US6's sort comparators (T058) next to US5.
- **Within stories**: every task marked [P].

## Parallel Example: Phase 2

```text
# Shared rules together:
T004 packages/shared/src/lists/fields.ts
T005 packages/shared/src/lists/colors.ts
T008 packages/shared/src/i18n/{nb,en}.json

# Then the server and the device store side by side:
T009 → T012 → T013 → T016   (server: schema, handlers, push, integration tests)
T018 → T020 → T021 → T022   (web: Dexie, changes, pull, sync engine)
```

## Parallel Example: User Story 3

```text
# Tests together:
T038 apps/web/e2e/offline-start.spec.ts
T039 apps/web/e2e/offline-changes.spec.ts
T040 apps/web/tests/offline.test.tsx

# Then:
T041 vite.config.ts (service worker)   next to   T043 sync-banner.tsx
```

## Implementation Strategy

### MVP first

1. Phase 1 and Phase 2. Stop and check that push and pull work end to end (T016, T022).
2. US1 and US2: lists and tasks with completion, online. Validate with quickstart section 2, steps 1 and 2.
3. US3 and US4: offline use and several devices. Validate with the end-to-end tests and quickstart section 2, step 3.

### Incremental delivery

- **Deploying**: every push to `main` that changes what runs is deployed. Every commit must pass `pnpm lint`, `pnpm build` and `pnpm test`. The migration runs when the server starts, so no `Upgrade-Note:` is needed.
- **Pushing before the stories are done**: Phase 2 adds endpoints and tables that the app does not yet use, which is safe to deploy. The home page in US1 replaces feature 2's empty one.
- **The service worker (T041)**: push it only once the offline start (T042) works and the end-to-end test T038 passes. A service worker that caches a broken app stays on phones until the next version takes over.
- **After the P1 stories**: US5 and US6 each add something visible and can be pushed one at a time.

## Notes

- [P] tasks touch different files and have no unfinished dependencies.
- The data-model.md fields that tasks cite: `List.id`, `List.name`, `List.color`, `List.created_at`, `List.updated_at`, `List.deleted_at`, `List.version`; `Membership.list_id`, `Membership.user_id`, `Membership.role`, `Membership.task_sort`, `Membership.added_at`, `Membership.updated_at`, `Membership.deleted_at`, `Membership.version`; `Task.id`, `Task.list_id`, `Task.title`, `Task.due_date`, `Task.important`, `Task.sort_key`, `Task.completed_at`, `Task.completed_by`, `Task.created_by`, `Task.created_at`, `Task.updated_at`, `Task.deleted_at`, `Task.version`; `sync_counter.value`; `applied_change.user_id`, `applied_change.change_id`, `applied_change.outcome`, `applied_change.applied_at`; `User.confirm_delete`.
- Mark each task `[X]` when it is done, and commit after each task or logical group.
