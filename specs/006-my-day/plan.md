# Implementation Plan: My Day, suggestions and smart lists

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/006-my-day/spec.md`

## Summary

Give each user a personal My Day for today, and the smart lists Important and Planned, on the home page above their lists. All three gather tasks from every list and show which list each task is in, and a task completed in them is completed in its list.

- **My Day entries** ([R1](research.md#r1-a-my-day-entry-one-row-per-user-and-task-reused-across-days), [data-model.md](data-model.md)):
  - a new table, `my_day_item`, with one row per user and task, holding the device's local date the task was added for;
  - "cleared at midnight" is a date that is no longer today, so no job is needed (MD-05);
  - the row is reused when the task is added again, so the table does not grow by the day.
- **Sync** ([R2](research.md#r2-two-new-change-types-in-the-existing-push), [contracts/sync-api.md](contracts/sync-api.md)):
  - two change types, `myDay.add` and `myDay.remove`, through feature 3's push and outbox, so My Day works offline as the lists do (MD-09);
  - the pull gains the user's own rows.
- **Private** ([R3](research.md#r3-keeping-my-day-private-in-the-pull-and-on-the-live-stream), [R4](research.md#r4-access-adding-needs-membership-removing-needs-only-the-session)):
  - the rows are read only for their owner, and never written to the task;
  - a My Day push sends a live event to the user's own streams only, through a new `notifyUser`, never to the list's members (MD-06);
  - adding needs membership of the task's list; removing needs only a session.
- **Leaving a list** ([R5](research.md#r5-leaving-a-list-being-removed-and-deleting-the-account)): ending a membership marks the user's entries for that list deleted in the same transaction. Deleting the account deletes them.
- **Today** ([R6](research.md#r6-today-on-the-device-and-midnight)): a `useToday()` hook moves to the new date at local midnight, when the app comes to the front, and at a check once a minute.
- **Suggestions** ([R11](research.md#r11-suggestions-a-sheet-worked-out-on-the-device)): a "Suggestions" button on My Day opens a sheet of tasks from yesterday's My Day, tasks due today or earlier, and tasks added in the last 7 days, each added with one tap on its plus. It is worked out on the device, with no new data (MD-07, without tasks assigned to the user).
- **Smart lists** ([R7](research.md#r7-the-smart-lists-queries-on-the-device-no-data-of-their-own)): Important and Planned are queries on the device's copy, with Planned's groups from a pure function. They have no data of their own and no server work (UX-10).
- **Screens** ([R8](research.md#r8-pages-routes-and-going-back), [R9](research.md#r9-the-swipe-on-a-task-row), [contracts/screens.md](contracts/screens.md)):
  - three rows on the home page and three new pages, with the title large below the bar, and list names in grey secondary text as in To Do;
  - "Add to My Day" in the task's menu and on the task page;
  - a sun mark on tasks in My Day;
  - a swipe to the right on a task row, built on pointer events.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`)

**Primary Dependencies**: no new packages.

- **The swipe**: pointer events and `touch-action: pan-y`.
- **Dates**: `Intl.DateTimeFormat` for the My Day date, and `Intl.Collator` for Planned's order.
- **The sun icon**: added to `fluent-icons.ts` from Fluent UI System Icons (MIT), as the other icons were.
- **Existing**: Hono, better-sqlite3, Drizzle, Zod, pino, OpenTelemetry, React 19, React Router 7, React Aria Components, i18next, Dexie 4, dnd-kit.

**Storage**:

- **Server**: SQLite, migration `0004_my_day.sql`, which adds `my_day_item` with its index. All writes go through the write gate (ADR-022).
- **Device**: Dexie version 3 adds `myDay`.

**Testing**:

- **Unit (Vitest)**: the shared schemas and `applyMyDayChange`; the policy's new action; the hub's `notifyUser`; `plannedGroup`; `useToday`; the store rules 12–15; and the swipe's recognition.
- **Integration (Vitest)**: the push answers for every actor, the pull's own rows, no live event to other members, membership end, account deletion, the migration on a feature 4 database, and the log scan.
- **Component (Vitest, Testing Library)**: the home page, the three pages, `TaskItem`, the task page, and axe.
- **End to end (Playwright, Chromium)**: My Day across lists, offline and a second page, midnight with `page.clock`, and two users on a shared list.
- **By hand**: the main installation, an Android phone and an iPhone ([quickstart.md](quickstart.md)).

**Target Platform**: Linux container on Azure Container Apps, one replica always running (ADR-023); Safari on iOS 17+ and Chrome on Android 10+

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- The three pages open in under 1 second on a mid-range phone, also offline and with 1,000 open tasks (SC-008, SC-012): one scan of the device's tasks.
- A My Day change reaches the user's other open devices within 2 seconds (FR-024): one event to their own streams, then one pull.
- The new day shows within 1 minute of local midnight (FR-016, SC-006).

**Constraints**:

- **Privacy**:
  - no other user, the administrator included, can read a user's entries or learn of a change to them from a live event (MD-06);
  - no task IDs, titles or dates in logs (OB-02).
- **Access**: every change goes through `decide`; adding checks the task's list in the database.
- **Offline first**: everything in this feature works offline. Nothing needs a connection.
- **No new service**, process or job (constitution VII).
- **Old and new app versions side by side**: an older app ignores `myDay` in the pull and never sends a `myDay.*` change.

**Scale/Scope**: under 20 users per installation, a few thousand open tasks per device at most. 3 new pages and the suggestions sheet; the home page, the task page, the task row and `Page` are changed.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names MD-01 to MD-07, MD-09 and UX-10. UX-10 and MD-07 were moved from Should to Must in the requirements on 2026-12-14 before they were specified; MD-07's tasks assigned to the user wait for assignment. The plan relies on ADR-009, 010, 011, 012, 013, 014, 022 and 023, and goes against none. One change to the requirements' data model (section 10) is part of this plan: MyDayItem has one row per user and task, reused across days, and `sort_order` waits for MD-08 ([R1](research.md#r1-a-my-day-entry-one-row-per-user-and-task-reused-across-days)). That is a design detail, not a new decision, so no ADR is needed. |
| II. The server decides access | Pass | `myDay.add` goes through `withTask` and `decide(actor, "list.view")` with the task's list read from the database. `myDay.remove` goes through a new user action, `myDay.update`, and writes only the actor's rows. The pull reads only the actor's rows. Live events for My Day go only to the user's own streams, which narrows ADR-012's "members of the list" to the one user the data belongs to. The access tests cover owner, editor, non-member, removed member, administrator and no session ([contracts/access-layer.md](contracts/access-layer.md)). |
| III. Offline first | Pass | My Day changes are outbox changes, so they work offline and merge on pull (MD-09). Smart lists read the device's copy. Entries are kept with `deleted_at`, and the server sets `updated_at` and `version`. Concurrent changes are last write wins on the one row (CO-02). Deleting the account marks them deleted; the user row is anonymised, so they point to no person (ADR-011, feature 4). |
| IV. One contract | Pass | The change types, `MyDayRow`, the pull field, `rowKeyOf` and `applyMyDayChange` live in `packages/shared`. The server validates with them. The shared schema is changed first, then both sides. |
| V. Accessible | Pass | React Aria for every new control. The suggestions sheet is a React Aria dialog that traps and returns the focus. The swipe has a single-pointer alternative in the menu and on the task page (WCAG 2.5.1). Additions and removals are announced. Overdue dates are in text. Planned's groups are headings. axe runs on the new pages in both themes, and spec FR-028 states keyboard and screen reader use. |
| VI. Privacy and secrets | Pass | Entries are personal and never leave their owner (MD-06). The logs keep counts by change type only. No new secret or environment variable. |
| VII. Simple and cheap | Pass | One table in the same SQLite file, replicated by Litestream. No job: midnight is a date comparison on the device. No new process, service or package. |
| VIII. Two languages | Pass | Every new text comes from `packages/shared/src/i18n/{nb,en}.json`: the page titles, Planned's groups, the suggestion sections, the empty texts, the menu items, the toggle, the announcements and the screen reader names. The My Day date is formatted for the language. The translation test covers both. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build`, `pnpm test`, and in CI `pnpm test:integration` and `pnpm test:e2e`, must pass. The migration runs at start, so no `Upgrade-Note:` is needed. |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Changes**: `myDay.add` and `myDay.remove` in the push; `myDay` in the pull ([contracts/sync-api.md](contracts/sync-api.md)).
- **Access**: a new user action, `myDay.update`, and the hub's `notifyUser` ([contracts/access-layer.md](contracts/access-layer.md)).
- **A table**: `my_day_item`, synced only to its owner ([data-model.md](data-model.md)).
- **Device**: Dexie version 3 and rules 12–15 ([contracts/local-store.md](contracts/local-store.md)).
- **A requirements update**: section 10's MyDayItem row, to match R1.

## Project Structure

### Documentation (this feature)

```text
specs/006-my-day/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R11)
├── data-model.md        # Phase 1: my_day_item, the pull's myDay, Dexie v3, the derived views, suggestions
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── sync-api.md          # myDay.add, myDay.remove, the pull field, live recipients
│   ├── access-layer.md      # myDay.update, the checks, notifyUser, tests
│   ├── local-store.md       # Dexie v3, store functions, rules 12–15, queries
│   └── screens.md           # routes, home rows, pages, suggestions sheet, TaskItem, task page
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/sync.ts               # + myDay.add, myDay.remove, myDayRow, pull.myDay
├── lists/merge.ts            # + rowKeyOf for myDay, applyMyDayChange
└── i18n/{nb,en}.json         # My Day, Important, Planned, groups, menu, toggle, announcements

apps/server/src/
├── db/schema.ts              # + myDayItem
├── access/policy.ts          # + myDay.update
├── sync/
│   ├── apply.ts              # + myDay.add (withTask, list.view), myDay.remove (own row)
│   ├── push.ts               # myDay changes: notifyUser, not the task's list
│   ├── pull.ts               # + the user's own myDay rows, in the paging by version
│   └── rows.ts               # + toMyDayRow
├── live/hub.ts               # + notifyUser(userId, version)
├── sharing/
│   ├── versions.ts           # + VersionedWrites.endMyDay(userId, listId)
│   └── members.ts            # remove and leave end the user's entries for the list
└── account/delete.ts         # + delete the user's my_day_item rows

apps/server/drizzle/0004_my_day.sql
apps/server/tests/
├── unit/{access/policy,live/hub,sync/apply}.test.ts, unit/migration-0004.test.ts
└── integration/{my-day,sync-access,members,account-delete,logs}.test.ts

apps/web/src/
├── store/
│   ├── db.ts                 # Dexie version 3: myDay
│   ├── changes.ts            # + addToMyDay, removeFromMyDay
│   ├── pull.ts               # rules 12–15
│   └── queries.ts            # + useMyDay, useImportantTasks, usePlannedTasks, useSmartListCounts, useMyDayTaskIds, useSuggestions
├── lists/
│   ├── today.tsx             # TodayProvider (one timer for the app) and useToday()
│   └── planned.ts            # plannedGroup()
├── pages/
│   ├── home-page.tsx         # + the smart list rows
│   ├── my-day-page.tsx
│   ├── important-page.tsx
│   ├── planned-page.tsx
│   └── task-page.tsx         # + My Day toggle, back by ?from=
├── components/
│   ├── smart-list-row.tsx    # one-line row with icon, name and count
│   ├── smart-task-list.tsx   # TaskItem rows with list names, shared by the three pages
│   ├── suggestions-sheet.tsx # the Suggestions button and sheet
│   ├── page.tsx              # + titleBelowBar
│   ├── task-item.tsx         # + listName, suggestion mode, sun mark, menu item, swipe, ?from=
│   ├── swipe.ts              # pointer-event swipe recognition
│   └── fluent-icons.ts       # + weatherSunny, lightbulb
├── styles.css                # smart list colors, swipe, sun mark
└── app.tsx                   # + routes
apps/web/tests/*.test.tsx       # pages, suggestions, store, queries, today, planned, swipe, axe
apps/web/e2e/my-day.spec.ts     # across lists, suggestions, offline, midnight, two users

docs/requirements.md          # section 10: MyDayItem as in R1, and MD-07 (updated with this plan)
```

**Structure Decision**: the existing monorepo (ADR-013). No new server folder: My Day is a sync change, so it lives in `sync/`, with the membership-end rule beside the other membership writes in `sharing/`. On the device, the date helpers go in `lists/` next to `dates.ts`, and the swipe is a small module beside the component that uses it.

## Order of work

1. **Shared**: the change types, `myDayRow`, the pull field, `rowKeyOf`, `applyMyDayChange` and the translations, with their unit tests.
2. **Server** (US1, US2, US4): the migration and schema, `myDay.update` in the policy, the two handlers in `apply.ts`, the pull's rows, `notifyUser` and the push's recipient rule. Then the membership end and account deletion. Integration and access tests, including "no event to other members".
3. **Device store** (US4): Dexie version 3, the store functions, rules 12–15, `useToday` and the queries, with their tests.
4. **My Day screens** (US1, US2, US3): the home page row, the My Day page, the menu item, the task page toggle, the sun mark and back by `?from=`.
5. **Suggestions** (US7): `useSuggestions`, the sheet and the light bulb icon.
6. **Smart lists** (US5, US6): `plannedGroup`, the Important and Planned pages and their home page rows.
7. **The swipe**, last, tuned on a real Android phone (tasks Phase 10).
8. **End to end, main installation and phones**: Playwright, then quickstart sections 3 and 4, with 1,000 seeded open tasks for SC-012.
9. **Docs**: the roadmap's status, and AGENTS.md's project status. Section 10 of the requirements was updated with this plan.

## Complexity Tracking

No violations to justify. Three choices are worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| One row per user and task, reused across days | Adding the same task twice gives one entry (FR-025), and the table stays small without a clean-up job | One row per day keeps a history nobody asked for; a UUID per entry duplicates offline adds |
| A separate live path, `notifyUser`, for My Day | A My Day change must not send an event to the list's other members (MD-06) | Letting the push notify the task's list is simpler, but it reveals when a member plans their day |
| A swipe built on pointer events | MD-01 asks for one tap or swipe from the list, as in To Do | A gesture library is a new dependency for one gesture |
