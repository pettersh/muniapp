---

description: "Task list for feature 7, the admin page"
---

# Tasks: Admin page

**Input**: Design documents from `specs/008-admin-page/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec requires access tests for every action and actor (FR-019, SC-005), a search of the page's data for list and task names (SC-004), figures checked against test data (SC-011), a log scan (FR-020, SC-009), axe checks (SC-007, SC-012) and the translation test (SC-008). [quickstart.md](quickstart.md) section 1 lists them.

**Organization**: Tasks are grouped by user story. Phase 2 holds what every story uses: the shared schemas and translations, the migration, the new access action and route variant, and Better Auth's new fields. US1 to US4 are P1: seeing the users, seeing how each got in, blocking, and the privacy of the page. US5, the statistics on their own page, Usage and health ([research R16](research.md#r16-statistics-on-a-page-of-their-own-usage-and-health)), is P2.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US5 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared schemas and translations
- `apps/server/src/`, `apps/server/drizzle/` and `apps/server/tests/{unit,integration,support}/` for the server
- `apps/web/src/`, `apps/web/tests/` and `apps/web/e2e/` for the web app

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Mark the feature as started. No new package is added ([plan](plan.md#technical-context)).

- [X] T001 Set feature 7's Status to "In progress" in `docs/roadmap.md`, and update the project status paragraph in `AGENTS.md` to say feature 7 is being built.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The shared contract, the new columns and table, the access action and route variant, and the fields Better Auth returns with a session. Nothing is visible yet.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Shared contract

- [X] T002 Create `packages/shared/src/api/admin.ts` with `adminUser`, `adminResponse`, `usageStats` and `usageResponse`, and their types, exactly as in [contracts/admin-api.md](contracts/admin-api.md#get-apiadmin) and [its usage route](contracts/admin-api.md#get-apiadminusage): strict objects, `count` a non-negative integer, `isoDate` as `YYYY-MM-DD`, `completedPerDay` of length 7. `adminUser.blockedAt` follows `data-model.md` `user.blocked_at`. Export them from `packages/shared/src/index.ts`.
- [X] T003 [P] Add `account_blocked` to `signInErrorCodes` in `packages/shared/src/api/errors.ts`, and map it to `signIn.error.blocked` in `signInErrorMessageKey` ([contracts/admin-api.md](contracts/admin-api.md#sign-in-refused-for-a-blocked-user)).
- [X] T004 [P] Add every key in [contracts/screens.md](contracts/screens.md#new-translation-keys) to `packages/shared/src/i18n/nb.json` and `packages/shared/src/i18n/en.json`, with the English texts from that contract and Norwegian (Bokmål) translations, with `_one` and `_other` plurals where a count is shown. "Usage and health" is "Bruk og helse" in Norwegian. Remove `admin.moreToCome`. The translation test in `packages/shared/tests/i18n.test.ts` must pass for both languages (FR-023, SC-008).
- [X] T005 Extend `packages/shared/tests/api-schemas.test.ts` for T002 and T003: the example answers in [contracts/admin-api.md](contracts/admin-api.md) pass; an extra field on a user, on a `via`, on `adminResponse`, on `usageResponse` or on `stats` fails; `completedPerDay` with 6 or 8 entries fails; a negative count, a fraction and a date that is not `YYYY-MM-DD` fail; `invitation` with `inviterName: null` passes; `signInErrorMessageKey("account_blocked")` is `signIn.error.blocked`.

### Server: data, access and Better Auth

- [X] T006 Add the migration `apps/server/drizzle/0006_admin_page.sql` with `drizzle-kit generate`, and the changes in `apps/server/src/db/schema.ts`, with Drizzle's snapshot and journal in `apps/server/drizzle/meta/`, as in [data-model.md](data-model.md#migration):
  - on `user`: `user.blocked_at` and `user.blocked_by` ([data-model.md](data-model.md#user));
  - on `session`: `session.platform` ([data-model.md](data-model.md#session)), typed in Drizzle as the four values;
  - the table `userBlock` with `user_block.id`, `user_block.user_id`, `user_block.blocked_at`, `user_block.blocked_by`, `user_block.unblocked_at` and `user_block.unblocked_by` ([data-model.md](data-model.md#user_block)), the index `user_block_user_idx` and the unique partial index `user_block_open_idx`.

  Check the generated SQL by hand against the data model.
- [X] T007 [P] Write `apps/server/tests/unit/migration-0006.test.ts`, in the style of `migration-0005.test.ts`: the migration runs on a database at 0005 with users, sessions and push subscriptions, and keeps them all; every user has `user.blocked_at` null and every session `session.platform` null; a second open `user_block` row for the same user is refused, and a second row after the first has `user_block.unblocked_at` set is accepted.
- [X] T008 [P] Add `user.block` to `userActions` in `apps/server/src/access/policy.ts`, allowed only when `actor.isAdmin`, like `admin.view` ([contracts/access-layer.md](contracts/access-layer.md#new-user-action)). Extend `apps/server/tests/unit/access/policy.test.ts`: allowed for the administrator, refused for a user and without an actor.
- [X] T009 Add the variant `{ user: UserAction }` to `Access` in `apps/server/src/access/routes.ts`, which runs `decide(actor, action)` and answers as `"admin"` does when refused ([contracts/access-layer.md](contracts/access-layer.md#declaring-the-routes)). Extend `apps/server/tests/unit/access/routes.test.ts`: a `{ user: "user.block" }` route answers `401` without a session, `403` for a user, and runs its handler for the administrator.
- [X] T010 In `apps/server/src/auth/auth.ts`, add `blockedAt` to Better Auth's `user.additionalFields` (`type: "date"`, `required: false`, `input: false`, mapped to `user.blocked_at`), and `platform` to `session.additionalFields` (`type: "string"`, `required: false`, `input: false`, mapped to `session.platform`), so `getSession` returns both and a client can never set them ([data-model.md](data-model.md#user), [research R3](research.md#r3-refusing-sign-in-better-auths-session-hook)). Check in `apps/server/tests/integration/me.test.ts` that `GET /api/me` still answers as before and never includes `blockedAt` or `platform`.

**Checkpoint**: The schema, the access action and Better Auth's fields are in place. Nothing visible changes, so this can be pushed and deployed on its own: the migration runs at start.

---

## Phase 3: User Story 1 - See who uses the app (Priority: P1) 🎯 MVP

**Goal**: The administrator sees every user with an account, with name, email address, sign-in method, sign-up date, last active, number of lists and status, sorted newest first and sortable by name and last active.

**Independent Test**: Spec US1. With three users, one of whom belongs to two lists (one shared), open the admin page as the administrator and check every column; open `GET /api/admin` as an ordinary user and see `403`.

### Tests for User Story 1

- [X] T011 [P] [US1] Write `apps/server/tests/integration/admin.test.ts`, using the helpers in `apps/server/tests/support/sharing.ts` and `sync.ts`, for the users part of `GET /api/admin` ([contracts/admin-api.md](contracts/admin-api.md#get-apiadmin)):
  - the answer parses with `adminResponse` and has `Cache-Control: no-store`;
  - every user who is not deleted, newest first, with `name`, `email`, `methods: ["microsoft"]`, `signedUpAt`, `lastActiveAt`, `isAdmin` and `blockedAt` right; a deleted account is missing (FR-001, US1 scenario 5);
  - a user in two own lists and one shared list has `listCount` 3; a deleted list, a list they left and a list they were removed from are not counted (FR-002);
  - a user with no `last_active_at` has `lastActiveAt: null` (US1 scenario 3);
  - with 100 users, each in a few lists, the answer parses, is under 50 KB, and is served within 200 ms in the test (SC-010);
  - an ordinary user gets `403`, and no session `401` (FR-018).
- [X] T012 [P] [US1] Rewrite `apps/web/tests/admin-page.test.tsx` for the users section ([contracts/screens.md](contracts/screens.md#2-users)), with `GET /api/admin` faked: "Loading…" in a status region; every row with initials (never an `img`), name, email, method, sign-up date, last active as a relative time with the full date in its accessible name, "Not known" for null, the number of lists and "Active" (FR-001, FR-005); "(you)" and the administrator badge on the administrator's row (FR-004); sorting by name with `Intl.Collator` and by last active with unknown last (FR-003); the offline notice, and loading when the device comes online (FR-022); "Try again" after a failure; the allowlist still on the page (FR-021); 100 users render as one list without pages (spec edge case "Many users", SC-010); axe with no failures in both languages and both themes (SC-007).

### Implementation for User Story 1

- [X] T013 [US1] Create `apps/server/src/admin/users.ts` with `readAdminUsers(db, rules)` ([research R11](research.md#r11-what-each-figure-counts), [R15](research.md#r15-privacy-of-the-answer-and-the-logs)): reads only the `user` columns listed in [data-model.md](data-model.md#user) (never `image` or `language`) for users with `deleted_at` null, newest first; counts each user's memberships as in R11's "Lists per user" in one grouped query; `methods` from the user's `account` rows' provider; `isAdmin` from `rules`; `via` from `registered_via` and the inviter's current name, with `inviterName: null` when `invited_by` is null or the inviter is deleted (FR-007); `blockedAt` from `user.blocked_at` (`data-model.md`). Returns `AdminUser[]`; nothing else from `list`, `task` or `membership` is selected.
- [X] T014 [US1] Change `GET /api/admin` in `apps/server/src/api/admin.ts`: read the users inside one read transaction, answer `adminResponse` with `Cache-Control: no-store`, and log `{ outcome: "ok", users: <n> }` only ([contracts/admin-api.md](contracts/admin-api.md#get-apiadmin)). Pass `db` and `rules` from `apps/server/src/app.ts` to `registerAdmin`.
- [X] T015 [US1] Add `getAdmin()` to `apps/web/src/api.ts`, calling `GET /api/admin` and parsing with `adminResponse`. Create `apps/web/src/components/admin-user-row.tsx` with every part of the user row in [contracts/screens.md](contracts/screens.md#the-user-row) except the way in and the block button: `UserInitials`, name with "(you)" and the administrator badge, email with `overflow-wrap: anywhere`, method, sign-up date with `Intl.DateTimeFormat`, last active with `Intl.RelativeTimeFormat` in a `<time dateTime>` whose accessible name holds the full date, lists, and status as text.
- [X] T016 [US1] Rebuild `apps/web/src/pages/admin-page.tsx` ([contracts/screens.md](contracts/screens.md#the-admin-page)): "Loading…" in a `role="status"` region, `admin.offline` while offline and a load when online again, `admin.loadFailed` with "Try again"; the "Users" section with its count, a React Aria `Select` for sorting (newest first, name, last active) and a `<ul>` of rows; then the `Allowlist` section, unchanged. Each section is an `<h2>` in a `<section aria-labelledby>`. Add the row's card layout, stacked on a narrow screen and two columns on a wide one, to `apps/web/src/styles.css`, with touch targets of at least 44 by 44 pixels (UX-14).

**Checkpoint**: The administrator sees every user. Deployable: the MVP of this feature's view.

---

## Phase 4: User Story 2 - See new sign-ups and how each user got in (Priority: P1)

**Goal**: A section at the top lists the users who joined in the last 30 days, newest first, with their number; every row says how the user got in.

**Independent Test**: Spec US2. One user invited by another, one on the allowlist, one more than 30 days ago: the section shows the first two with the right way in, and the full list shows it for all three.

### Tests for User Story 2

- [X] T017 [P] [US2] Extend `apps/server/tests/integration/admin.test.ts`: `via` is `admin` for the administrator, `allowlist` for an allowlisted user, `invitation` with the inviter's current name after the inviter renames themselves, and `invitation` with `inviterName: null` after the inviter deletes their account (US2 scenarios 2 to 5, FR-007).
- [X] T018 [P] [US2] Extend `apps/web/tests/admin-page.test.tsx`: the "New in the last 30 days" section with its count and only users who signed up in the last 30 days, newest first, with a fixed clock; "No new users in the last 30 days" when there are none (US2 scenario 6); each way-in text, including "Invited by a deleted user", in both languages (FR-006, FR-007).

### Implementation for User Story 2

- [X] T019 [US2] Add the way in to `apps/web/src/components/admin-user-row.tsx` with `admin.via.admin`, `admin.via.allowlist`, `admin.via.invitation` and `admin.via.invitationDeleted` ([contracts/screens.md](contracts/screens.md#the-user-row)). Add the section "New in the last 30 days" first in `apps/web/src/pages/admin-page.tsx`, taking the users whose `signedUpAt` is within the last 30 days from the same answer, newest first, with the count in the heading or `admin.new.none` ([contracts/screens.md](contracts/screens.md#1-new-in-the-last-30-days)).

**Checkpoint**: The administrator sees who is new and who brought whom in.

---

## Phase 5: User Story 3 - Block and unblock a user (Priority: P1)

**Goal**: The administrator blocks a user after confirming: every session ends at once, sign-in is refused with a reason, nothing is deleted, no notification is sent, and their invitation links stop working. Unblocking undoes it.

**Independent Test**: Spec US3. A user signed in on two browsers, one with a list open: block them, see both signed out within seconds and sign-in refused with the blocked message; unblock, sign in, and find everything as before.

### Tests for User Story 3

- [X] T020 [P] [US3] Write `apps/server/tests/integration/block.test.ts`, using `apps/server/tests/support/live.ts`, `sharing.ts`, `sync.ts` and `push.ts` ([research R2](research.md#r2-blocking-ends-every-session-in-the-same-transaction), [contracts/admin-api.md](contracts/admin-api.md#put-apiadminusersuseridblock)):
  - `PUT …/block` answers `adminUser` with `blockedAt` set; it sets `user.blocked_at` and `user.blocked_by`, adds a `user_block` row, deletes the user's `session`, `push_subscription` and `sign_in_handoff` rows, and closes their live stream; a request with their old cookie answers `401` (FR-009, SC-002);
  - lists, memberships, tasks, My Day items and reminders are the same before blocking and after unblocking, compared row by row (FR-011, SC-003);
  - blocking twice and unblocking twice change nothing the second time, and only one `user_block` row is open (data-model rules);
  - `DELETE …/block` clears `user.blocked_at` and `user.blocked_by` and sets `user_block.unblocked_at` and `user_block.unblocked_by`;
  - blocking the administrator answers `409 administrator`; after `ADMIN_EMAIL` changes, the former administrator can be blocked and the new one cannot (FR-015);
  - an unknown user, a deleted user and an ID that is not a UUID answer `404 not_found`; an instance that cannot write answers `503 unavailable`;
  - a shared list owned by the blocked user keeps them as owner, and an editor can still add tasks and leave (FR-016, US3 scenarios 10 and 11);
  - a blocked user's `push_subscription` rows are not returned by `liveSubscriptionsFor` even if one is inserted after the block (FR-012);
  - `GET /api/session-status?user=<id>` for a blocked user has no `account` field, so a device that got `401` keeps its copy and outbox (spec edge case 1, [contracts/admin-api.md](contracts/admin-api.md#requests-of-a-blocked-user)).
- [X] T021 [P] [US3] Extend `apps/server/tests/integration/sign-in.test.ts` and `apps/server/tests/integration/handoff.test.ts`: a blocked user's sign-in through the fake Microsoft is redirected to `/sign-in?error=account_blocked` and no new user or session row is made, also when their address is on the allowlist and when they carry an invitation (FR-010); the handoff's redeem answers `403 account_blocked`; after unblocking, the same sign-in works and finds the same user; the administrator signs in even with `blocked_at` set in the database (AC-11).
- [X] T022 [P] [US3] Extend `apps/server/tests/unit/sharing/invitations.test.ts` and `apps/server/tests/integration/invitations.test.ts`: `invitationState` answers `unavailable` while the creator is blocked, before `used`, `revoked` and `expired`; an invitation the blocked user created cannot be opened, used to join, or used to create an account, and works again after unblocking if it has not run out (FR-013, [research R6](research.md#r6-invitation-links-from-a-blocked-user-stop-working)).
- [X] T023 [P] [US3] Extend `apps/server/tests/unit/reminders/sender.test.ts`: a due reminder of a blocked user is settled `skipped` with no request to the push sender, and is not sent after unblocking; a reminder of the same user due after unblocking is sent (FR-012, [research R5](research.md#r5-no-notifications-to-a-blocked-user)).
- [X] T024 [P] [US3] Extend the actor middleware's tests in `apps/server/tests/integration/access.test.ts`, with a real Better Auth session through the fake Microsoft: a session whose user has `user.blocked_at` set directly in the database (so the session row is still there) gives `actor = null` and `session.state = "none"`, and `401` on a protected route, unless the user is the administrator ([contracts/access-layer.md](contracts/access-layer.md#the-actor)).
- [X] T025 [P] [US3] Extend `apps/web/tests/admin-page.test.tsx`: "Block" on every row but the administrator's, with the accessible name "Block {{name}}"; the dialog's title and body, focus on "Cancel", Escape closes it and returns focus; confirming calls `PUT`, shows "Blocked" with the date, moves focus to "Unblock" and announces `admin.blocked`; "Unblock" with its shorter dialog and `admin.unblocked`; a failure keeps the row and announces `admin.blockFailed`; axe with the dialog open in both themes and languages (FR-008, FR-024, SC-006). Extend `apps/web/tests/sign-in-page.test.tsx`: `?error=account_blocked` shows `signIn.error.blocked` in the alert region, and the code entry shows it when the redeem answers `account_blocked` (FR-010).

### Implementation for User Story 3

- [X] T026 [US3] Create `apps/server/src/admin/block.ts` with `blockUser(db, gate, hub, rules, adminId, userId, now)` and `unblockUser(…)` ([research R2](research.md#r2-blocking-ends-every-session-in-the-same-transaction), [data-model.md](data-model.md#user_block)): in one write transaction through the gate, block sets `user.blocked_at` and `user.blocked_by`, inserts a `user_block` row with a new UUID for `user_block.id` and `user_block.user_id`, `user_block.blocked_at`, `user_block.blocked_by`, and deletes the user's `session` rows (which cascade to `push_subscription`) and `sign_in_handoff` rows; after the commit it calls `hub.closeUser(userId)`. Unblock clears `user.blocked_at` and `user.blocked_by` and sets `user_block.unblocked_at` and `user_block.unblocked_by` on the open row. Both return the outcome (`blocked`, `already_blocked`, `unblocked`, `not_blocked`, `administrator`, `not_found`), the number of sessions ended, and the user's `AdminUser` from `readAdminUsers` (T013).
- [X] T027 [US3] Add `PUT` and `DELETE /api/admin/users/:userId/block` to `apps/server/src/api/admin.ts` with `access: { user: "user.block" }`, answering as in [contracts/admin-api.md](contracts/admin-api.md#put-apiadminusersuseridblock) (`404` for a non-UUID, `409 administrator`, `503 unavailable` on `WriteNotAllowedError`), and logging only `{ outcome, sessions }`. Pass `gate` and `hub` to `registerAdmin` in `apps/server/src/app.ts`.
- [X] T028 [US3] In `apps/server/src/access/actor.ts`, treat a session whose user has `blockedAt` set, and who is not the administrator by `rules`, as no session: `actor = null`, `session.state = "none"` ([contracts/access-layer.md](contracts/access-layer.md#the-actor)).
- [X] T029 [US3] In `apps/server/src/auth/auth.ts`, extend the existing `databaseHooks.session.create.before` hook (which already clears `ipAddress` and `userAgent`) with a check: read the user's `user.blocked_at` and email, and when the user is blocked and not the administrator, log `{ outcome: "rejected", reason: "account_blocked" }` under `sign-in` and throw `APIError("FORBIDDEN", { code: "account_blocked" })`, so the OAuth callback redirects to `/sign-in?error=account_blocked` ([research R3](research.md#r3-refusing-sign-in-better-auths-session-hook)). In `apps/server/src/auth/handoff-plugin.ts`, catch that error in the redeem endpoint and answer `403 { "error": "account_blocked" }`.
- [X] T030 [US3] Change `findInvitation` in `apps/server/src/sharing/invitations.ts` to join the creator's `user.blocked_at`, and `invitationState` to answer `unavailable` while the creator is blocked, checked first with a deleted list ([data-model.md](data-model.md#invitation)).
- [X] T031 [US3] Change `liveSubscriptionsFor` in `apps/server/src/push/subscriptions.ts` to return no subscription of a user with `user.blocked_at` set, and change `apps/server/src/reminders/sender.ts` to settle a due reminder whose owner is blocked as `skipped`, in the same step that skips reminders of done or gone tasks ([research R5](research.md#r5-no-notifications-to-a-blocked-user)).
- [X] T032 [US3] Add `blockUser(id)` and `unblockUser(id)` to `apps/web/src/api.ts`, parsing the answer with `adminUser`. Add the "Block" and "Unblock" buttons and their React Aria `AlertDialog`s to `apps/web/src/components/admin-user-row.tsx` as in [contracts/screens.md](contracts/screens.md#blocking), with no button on the administrator's row; on success, replace the row from the answer, show "Blocked {{date}}" as text, return focus to the row's button and announce through the page's `Announcer`; on failure keep the row and announce `admin.blockFailed`, or `admin.offline` when offline. Then write and run T049 (`apps/web/e2e/admin.spec.ts`) here, not only in Polish: if the blocked user's open page does not reach the sign-in page within 5 seconds, fix the path the plan relies on (`stream.onerror` → `syncNow()` in `apps/web/src/store/live.ts`, then the `401` handling that sends the app to the sign-in page) ([research R2](research.md#r2-blocking-ends-every-session-in-the-same-transaction), FR-009).
- [X] T033 [US3] Show `signIn.error.blocked` in `apps/web/src/pages/sign-in-page.tsx` for `?error=account_blocked` through `signInErrorMessageKey`, and in `apps/web/src/components/code-entry.tsx` when the redeem answers `account_blocked`, in the existing `role="alert"` region ([contracts/screens.md](contracts/screens.md#the-sign-in-page-and-the-code-entry)).

**Checkpoint**: Blocking works end to end. Deployable.

---

## Phase 6: User Story 4 - The admin page never shows what users keep (Priority: P1)

**Goal**: Everything the admin page loads holds counts, never list names, task titles or who shares with whom, and the administrator still has no access to other users' lists.

**Independent Test**: Spec US4. Lists and tasks with distinctive names as several users; as the administrator, load the admin page and search every answer for the names; try to open one of those lists and be refused.

### Tests for User Story 4

- [X] T034 [P] [US4] Write `apps/server/tests/integration/admin-access.test.ts` with the table in [contracts/access-layer.md](contracts/access-layer.md#tests): `GET /api/admin`, `PUT …/block` on another user and on the administrator, and `DELETE …/block`, as the administrator, a user, a blocked user (with a cookie from before the block) and no session; sign-in for each; opening another user's list after using the admin page; using an invitation the blocked user created (FR-019, SC-005).
- [X] T035 [P] [US4] Extend `apps/server/tests/integration/admin.test.ts`: with lists, tasks, My Day items and reminders made with distinctive names by several users, the text of the `GET /api/admin` answer contains none of the names, no list ID and no pair of users who share a list; the answers of `PUT` and `DELETE …/block` contain none either (FR-017, SC-004, US4 scenarios 1 and 3).
- [X] T036 [P] [US4] Extend `apps/server/tests/unit/access/routes.test.ts` (or the route declaration test it holds) so the new routes are listed with their access, and every `/api/admin` route is declared.
- [X] T037 [P] [US4] Extend `apps/web/tests/admin-page.test.tsx`: the page renders no link to a list (US4 scenario 2), and the number of lists is a single count.

### Implementation for User Story 4

- [X] T038 [US4] Check `apps/server/src/admin/users.ts`, `apps/server/src/admin/block.ts` and `apps/server/src/api/admin.ts` against T034 to T037, and fix what fails. No list action is called, and no query selects anything from `list`, `task`, `my_day_item` or `reminder` but counts and dates ([research R15](research.md#r15-privacy-of-the-answer-and-the-logs)).

**Checkpoint**: The privacy promise of AD-05 is tested. All P1 stories are done.

---

## Phase 7: User Story 5 - See how Muni is used (Priority: P2)

**Goal**: A page of its own for the administrator, Usage and health, below "Admin" in the profile menu, with users, active users, lists and tasks, tasks completed per day, use of features and devices by platform, as counts and small charts that a screen reader reads as lists ([research R16](research.md#r16-statistics-on-a-page-of-their-own-usage-and-health)).

**Independent Test**: Spec US5. Test data with known users, activity, lists, tasks completed on known days, shared lists, My Day items, reminders and sessions from different devices; open Usage and health from the profile menu, and every number on the page matches a count by hand, in both languages and themes and with a screen reader. An ordinary user has no menu entry and gets `403` from `GET /api/admin/usage`.

### Tests for User Story 5

- [X] T039 [P] [US5] Write `apps/server/tests/unit/auth/platform.test.ts` for `platformFrom(headers)` ([research R10](research.md#r10-the-platform-of-each-signed-in-device)): each `Sec-CH-UA-Platform` value; User-Agents of an iPhone, an iPad, Android Chrome, Windows, macOS, Linux and ChromeOS; the client hint wins over the User-Agent; no headers and an unknown User-Agent give `other`.
- [X] T040 [P] [US5] Write `apps/server/tests/unit/admin/stats.test.ts` for `readUsageStats` with an in-memory database and an injected clock, with each figure of [research R11](research.md#r11-what-each-figure-counts) against test data counted by hand (SC-011): users, active and blocked; active in the last 24 hours, 7 and 30 days at their boundaries; lists, open and completed tasks without deleted ones; completed per day across midnight and both daylight saving nights in `Europe/Oslo`, counting a task completed and then deleted and not one marked incomplete; sharing, My Day and reminders at their boundaries; devices by platform with a null platform as `other`, expired and unconfirmed sessions and blocked users left out; an installation with only the administrator gives 1 user and zeros.
- [X] T041 [P] [US5] Extend `apps/server/tests/integration/sign-in.test.ts`, `apps/server/tests/integration/admin.test.ts` and `apps/server/tests/integration/admin-access.test.ts` (T034, with the row for `GET /api/admin/usage` in [contracts/access-layer.md](contracts/access-layer.md#tests): 200, 403, 401, 401): a sign-in with an Android User-Agent stores `session.platform` `android` and leaves `user_agent` null; a session refreshed by a request with an iPhone User-Agent gets `ios`, or, if T043 found that the refresh hook has no request context, keeps the platform it was created with; the `stats` of `GET /api/admin/usage` match the test data and parse with `usageResponse`, with `Cache-Control: no-store`; `timeZone=Nowhere/Else` answers `400 invalid` and no `timeZone` means UTC; the answer's text holds none of the user names, email addresses, list names or task titles in the test data (FR-017, SC-004); a request more than 1 hour after `last_active_at` writes it, and one within the hour does not ([research R8](research.md#r8-last-active-at-most-once-an-hour-from-the-actor-middleware)); on an instance that cannot write, the request still answers.
- [X] T042 [P] [US5] Write `apps/web/tests/bar-chart.test.tsx`: a `<figure>` with its `<figcaption>`, a list of label and number, bars hidden from the screen reader and sized as a share of the largest value, zeros shown as empty tracks with "0", numbers formatted for the language. Write `apps/web/tests/usage-page.test.tsx`, with `GET /api/admin/usage` faked: the title "Usage and health"; the time zone sent in the query; every figure and share ("8 of 12"), "today" on the last day, the `<dl>` of lists and tasks; an installation with only the administrator shows 1 user and empty bars; "Loading…", the offline notice and loading when online again, "Try again" after a failure, and "This page is not available" on `403`; no link to a list; axe in both themes and languages (FR-022, FR-025 to FR-031, SC-012). Extend `apps/web/tests/profile-menu.test.tsx`: "Usage and health" right below "Admin", linking to `/admin/usage`, for the administrator only. Extend `apps/web/tests/fluent-icons.test.ts` for `dataUsage`. Extend `apps/web/tests/contrast.test.ts`: the bar's accent and border against the background for 3:1 in both themes.

### Implementation for User Story 5

- [X] T043 [US5] Create `apps/server/src/auth/platform.ts` with `platformFrom(headers)` as in [research R10](research.md#r10-the-platform-of-each-signed-in-device). In `apps/server/src/auth/auth.ts`:
  - extend the existing `databaseHooks.session.create.before` (which already clears `ipAddress` and `userAgent`, and gets T029's blocked check) to set `session.platform` from the request's headers;
  - add a new `databaseHooks.session.update.before` hook beside the existing `update.after` (`markActive`), which sets `session.platform` when the session is refreshed. The refresh happens inside `getSession`, so read the headers from the hook's context; if Better Auth passes no request context there, leave the data unchanged, so the platform is set only when the session is created, and say so in a comment.
- [X] T044 [US5] Create `apps/server/src/admin/stats.ts` with `readUsageStats(db, now, timeZone): UsageStats`, counting the figures of [research R11](research.md#r11-what-each-figure-counts), as aggregate queries that select only counts and dates, using the existing indexes named in [data-model.md](data-model.md#read-only-the-figures). Put each completed task on its local date in `timeZone` with `Intl.DateTimeFormat`, and give exactly 7 dates up to today, oldest first. Leave out deleted accounts everywhere; count `session.platform` null as `other`. Add `GET /api/admin/usage` to `apps/server/src/api/admin.ts` with `access: "admin"` ([contracts/admin-api.md](contracts/admin-api.md#get-apiadminusage)): check `timeZone` by constructing `Intl.DateTimeFormat` with it (missing means `UTC`, unknown answers `400 { "error": "invalid" }`), count inside one read transaction, answer `usageResponse` with `Cache-Control: no-store`, and log `{ outcome: "ok" }` only.
- [X] T045 [US5] In `apps/server/src/access/actor.ts`, for a confirmed actor whose `lastActiveAt` is more than 1 hour old, write `user.last_active_at = now` through the write gate and ignore `WriteNotAllowedError` ([contracts/access-layer.md](contracts/access-layer.md#the-actor)). Add `lastActiveAt` to what the middleware reads from `getSession` if it is not there yet.
- [X] T046 [P] [US5] Create `apps/web/src/components/bar-chart.tsx` ([research R13](research.md#r13-charts-without-a-chart-library), [contracts/screens.md](contracts/screens.md#figures)): a `<figure>` with a `<figcaption>`, a `<ul>` of rows with label, number as text and a bar `<div aria-hidden="true">`, horizontal or as columns. Add its styles to `apps/web/src/styles.css`: `--color-accent` bars on a `--color-surface` track with a `--color-border` outline, sized with the text so it follows the system text size.
- [X] T047 [US5] Create the Usage and health page ([contracts/screens.md](contracts/screens.md#the-usage-and-health-page)):
  - add `getUsage(timeZone)` to `apps/web/src/api.ts`, calling `GET /api/admin/usage?timeZone=…` and parsing with `usageResponse`;
  - create `apps/web/src/pages/usage-page.tsx`: the `<h1>` `usage.title`; load with the device's time zone from `Intl.DateTimeFormat().resolvedOptions().timeZone`, "Loading…" in a `role="status"` region, `usage.offline` while offline and a load when online again, `usage.loadFailed` with "Try again", and `admin.notAvailable` on `403`, as the admin page does; then the parts in [contracts/screens.md](contracts/screens.md#figures): the users chart with shares and "active, blocked" below, the `<dl>` of lists, open and completed tasks, the completed per day column chart with short weekday and date and "today", the features chart, and the devices chart with the total. Numbers with `Intl.NumberFormat`;
  - add the route `/admin/usage` inside `RequireSession` in `apps/web/src/app.tsx`, beside `/admin`;
  - add the Fluent UI System Icon `dataUsage` (24 regular, MIT) to `apps/web/src/components/fluent-icons.ts`, in the same form as the others, and "Usage and health" (`menu.usage`) with that icon right below "Admin" in `apps/web/src/components/profile-menu.tsx`, shown only when `me.isAdmin`.

**Checkpoint**: The Usage and health page shows how Muni is used. AD-07 is met, and feature 8 has a page for the health figures (AD-12).

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: The checks that span every story, then the main installation and real phones.

- [X] T048 [P] Extend `apps/server/tests/integration/logs.test.ts`: after opening the admin page and the Usage and health page, blocking, unblocking and a refused sign-in, the logs contain no name, email address or user ID of the users shown or blocked (FR-020, SC-009).
- [X] T049 [P] Write `apps/web/e2e/admin.spec.ts` (first run as part of T032 in US3): the administrator blocks a user who has a list page open in a second browser context; that context reaches the sign-in page within 5 seconds; signing in again there shows the blocked message; the administrator unblocks, the user signs in, and the list and its tasks are as before (US3, SC-002, SC-003).
- [X] T050 [P] Update `apps/web/README.md` and `apps/server/README.md` where they list pages, tables, routes or folders (the new `apps/server/src/admin/`).
- [X] T051 Run `pnpm lint && pnpm build && pnpm test`, `pnpm test:integration` and `pnpm test:e2e`, and fix what fails (quickstart section 1).
- ~~T052 Walk through section 2 of `specs/008-admin-page/quickstart.md` by hand with a built app and a screen reader, in both languages and themes. Set the browser's text size to 200% and check that the rows, the dialogs and the charts follow it without cut-off text or horizontal scrolling (FR-024). Check in the browser's developer tools that the block buttons, the dialog's buttons, the sort control and the menu entry "Usage and health" have a touch target of at least 44 by 44 pixels (UX-14), which axe does not check.~~ Not run: dropped by the project owner (2026-12-16).
- ~~T053 After the deploy, run section 3 of `specs/008-admin-page/quickstart.md` on the main installation: every user on the admin page and every figure on the Usage and health page, no list or task names, blocking and unblocking a test user on the Android phone and the iPhone, the page on a mobile connection within 2 seconds, and the Application Insights logs. Leave a row open if a phone is not available, and say so in `docs/roadmap.md`.~~ Not run: dropped by the project owner (2026-12-16).
- [X] T054 Update the status of feature 7 in `docs/roadmap.md` and the project status paragraph in `AGENTS.md` when the feature is deployed and checked, with the checks that are still open. Done 2026-12-16: deployed in release muniapp-2026-12-16_1116, with T052 and T053 dropped.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup, and blocks every story. Within it:
  - T002 and T003 before T005; T004 alone;
  - T006 before T007 and T010; T008 before T009.
- **User stories (Phases 3 to 7)**: depend on Phase 2.
- **Polish (Phase 8)**: depends on every story it checks.

### User Story Dependencies

- **US1 (P1)**: only Phase 2.
- **US2 (P1)**: US1's route, `users.ts` and row (T013 to T016). The server already answers `via` from T013; US2 tests it and shows it.
- **US3 (P1)**: US1's `readAdminUsers` (T013), the route file (T014) and the row (T015). Its server tasks (T026 to T031) do not need US2. T032 writes and runs the end-to-end test T049, so the 5-second sign-out is proven within the story.
- **US4 (P1)**: US1 and US3, since its access table covers the block routes.
- **US5 (P2)**: only Phase 2. It has its own route, page and menu entry, so it is independent of US1 to US4, apart from the files named below. T041 extends `admin-access.test.ts`, which T034 (US4) creates; if US5 comes first, create the file there.

### Within Each User Story

- Tests first, and they fail before the implementation.
- Server before the screens that use it.
- Translations (T004) are in Phase 2, so the translation test passes with every commit.
- `apps/server/src/auth/auth.ts` is changed by T010, T029 and T043, `apps/server/src/access/actor.ts` by T028 and T045, `apps/server/src/api/admin.ts` by T014, T027 and T044, and `apps/web/src/api.ts` by T015, T032 and T047: do these in order, not in parallel.

### Parallel Opportunities

- In Phase 2: T003 and T004 beside T002; T007 and T008 once T006 is done.
- In each story, every test task marked [P] together.
- In US3: T030 (invitations) and T031 (notifications) beside T026 to T029, since they touch other files.
- US5 (T039 to T047) beside US1 to US4, since its server figures and its page touch other files than theirs, except those named above.

---

## Parallel Example: Phase 2

```bash
Task: "T002 adminUser, adminResponse, usageStats, usageResponse in packages/shared/src/api/admin.ts"
Task: "T003 account_blocked in packages/shared/src/api/errors.ts"
Task: "T004 Translations in packages/shared/src/i18n/{nb,en}.json"
Task: "T006 Migration 0006 and schema in apps/server/drizzle/ and apps/server/src/db/schema.ts"
Task: "T008 user.block in apps/server/src/access/policy.ts"
```

## Parallel Example: User Story 3

```bash
Task: "T020 Blocking tests in apps/server/tests/integration/block.test.ts"
Task: "T021 Refused sign-in tests in apps/server/tests/integration/sign-in.test.ts and handoff.test.ts"
Task: "T022 Invitation tests in apps/server/tests/unit/sharing/invitations.test.ts and integration/invitations.test.ts"
Task: "T023 Sender skip test in apps/server/tests/unit/reminders/sender.test.ts"
Task: "T024 Actor test in apps/server/tests/unit/app.test.ts"
Task: "T025 Dialog and sign-in message tests in apps/web/tests/admin-page.test.tsx and sign-in-page.test.tsx"
```

## Parallel Example: User Story 5

```bash
Task: "T039 platformFrom tests in apps/server/tests/unit/auth/platform.test.ts"
Task: "T040 Figure tests in apps/server/tests/unit/admin/stats.test.ts"
Task: "T042 Chart tests in apps/web/tests/bar-chart.test.tsx"
Task: "T046 BarChart in apps/web/src/components/bar-chart.tsx"
```

---

## Implementation Strategy

### MVP First (User Stories 1 to 4)

1. Phase 1 and Phase 2. **Validate**: the shared and migration tests. Deploy: nothing visible changes.
2. US1: the users. **Validate**: the admin page on the main installation lists everyone with the right columns.
3. US2: new users and the way in.
4. US3 and US4: blocking, and the access and privacy tests. **Validate**: block and unblock a test user.
5. Deploy: the P1 stories, AD-02 to AD-05 and AC-14.

### Incremental Delivery

1. Setup and Foundational, then deploy.
2. US1 and US2, then deploy: the page lists users and how they got in.
3. US3 and US4, then deploy: blocking.
4. US5, then deploy: the Usage and health page, with its menu entry.
5. Polish: the main installation and phones.

Every push to `main` that changes what runs is deployed and released (AGENTS.md), so each step must pass every check before it is pushed. No commit needs an `Upgrade-Note:`: the migration runs at start, and there is no new variable or secret.

---

## Notes

- [P] tasks touch different files and do not depend on unfinished tasks.
- The admin page's answers hold counts of what users keep, never names, content, list IDs or member pairs (FR-017).
- Blocking deletes only sessions, devices and handoffs, which a new sign-in makes again; it never touches lists, memberships, tasks, My Day or reminders (FR-011).
- The administrator is never blocked, and both the sign-in hook and the actor middleware ignore `blocked_at` for them (FR-015, AC-11).
- No name, email address or user ID in logs (ADR-014).
