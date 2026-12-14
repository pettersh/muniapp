---

description: "Task list for feature 5, My Day, suggestions and smart lists"
---

# Tasks: My Day, suggestions and smart lists

**Input**: Design documents from `specs/006-my-day/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec requires access tests for every actor and a check that no other user learns of a user's My Day (FR-019, FR-020, SC-005), a log scan (FR-030), axe checks (SC-009), the translation test (SC-010), and timed checks for midnight and offline sync (SC-006, SC-007). [quickstart.md](quickstart.md) section 1 lists them.

**Organization**: Tasks are grouped by user story. Phase 2 holds what every story uses: the shared schemas, the table, the access action, the push and pull, the live path, the device's table and store functions, `useToday`, and the shared parts of the screens. US1, US2 and US3 are P1 and make My Day usable. US4 to US7 are P2.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US7 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared schemas, merge rules and translations
- `apps/server/src/`, `apps/server/drizzle/` and `apps/server/tests/{unit,integration,support}/` for the server
- `apps/web/src/`, `apps/web/tests/` and `apps/web/e2e/` for the web app

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Mark the feature as started, and add the two icons every later phase uses.

- [X] T001 [P] Set feature 5's Status to "In progress" in `docs/roadmap.md`, and update the project status paragraph in `AGENTS.md` to say feature 5 is being built.
- [X] T002 [P] Add the Fluent UI System Icons `weatherSunny` (24 regular) and `lightbulb` (24 regular), MIT, to `apps/web/src/components/fluent-icons.ts`, in the same form as the others, and extend `apps/web/tests/fluent-icons.test.ts` so both are checked ([research R8](research.md#r8-pages-routes-and-going-back), [R11](research.md#r11-suggestions-a-sheet-worked-out-on-the-device)).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The data, the sync, the access rules and the device's copy for My Day, and the screen parts the three pages share.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Shared contract

- [X] T003 Change `packages/shared/src/api/sync.ts` ([contracts/sync-api.md](contracts/sync-api.md)):
  - add `myDayAddChange` (`myDay.add`, `taskId` UUID, `date` with the shared `dueDate` rule, per `data-model.md` `my_day_item.date`) and `myDayRemoveChange` (`myDay.remove`, `taskId`), both strict, to `syncChange` and `syncChangeTypes`;
  - add `myDayRow` (`taskId`, `date`, `addedAt`, `updatedAt`, `deletedAt`, per [data-model.md](data-model.md#the-pull-myday)) and its type;
  - add `myDay: z.array(myDayRow).default([])` to `pullResponse`.

  Export the new names from `packages/shared/src/index.ts`.
- [X] T004 Change `packages/shared/src/lists/merge.ts`: `rowKeyOf` gives `myDay:<taskId>` for both new types, and add `applyMyDayChange(row, change, ctx)`. `myDay.add` makes or revives the row with `date`, `addedAt = updatedAt = now` and `deletedAt = null`. `myDay.remove` sets `deletedAt` and `updatedAt` on a row that exists. Other changes return the row unchanged (`data-model.md` `my_day_item.added_at`, `my_day_item.deleted_at`).
- [X] T005 [P] Extend `packages/shared/tests/api-schemas.test.ts` and `packages/shared/tests/merge.test.ts` for T003 and T004:
  - `myDay.add` with a valid date passes; `2026-13-01`, `14.12.2026` and an extra `userId` field fail;
  - a pull answer without `myDay` reads as `[]`;
  - `rowKeyOf` gives `myDay:<id>`;
  - `applyMyDayChange` adds, revives a deleted row with a new date, and removes.
- [X] T006 [P] Add every text of this feature to `packages/shared/src/i18n/nb.json` and `packages/shared/src/i18n/en.json`:
  - the names "My Day" / "Min dag", "Important" / "Viktig", "Planned" / "Planlagt";
  - the home page rows' screen reader text with a count;
  - the empty texts of FR-011, FR-038 and FR-046;
  - Planned's groups;
  - the suggestion sections, the "Suggestions" button and the sheet's heading and close icon;
  - "Add to My Day", "Remove from My Day", "Added to My Day", "In My Day";
  - "Add «title» to My Day";
  - the announcements "«title» added to My Day" and "«title» removed from My Day".

  The translation test in `packages/shared/tests/i18n.test.ts` must pass for both languages (FR-029, SC-010).

### Server

- [X] T007 Add the migration `apps/server/drizzle/0004_my_day.sql` and `myDayItem` in `apps/server/src/db/schema.ts`, with Drizzle's snapshot and journal in `apps/server/drizzle/meta/`. It has every column in [data-model.md](data-model.md#my_day_item) (`my_day_item.user_id` and `my_day_item.task_id` as the primary key with foreign keys, `my_day_item.date`, `my_day_item.added_at`, `my_day_item.updated_at`, `my_day_item.deleted_at`, `my_day_item.version`), and the index `my_day_item_user_version_idx`. Add `toMyDayRow` to `apps/server/src/sync/rows.ts`.
- [X] T008 [P] Write `apps/server/tests/unit/migration-0004.test.ts`, in the style of `migration-0003.test.ts`: the migration runs on a database at 0003 with data, and a second row with the same user and task is refused.
- [X] T009 [P] Add `myDay.update` to `userActions` in `apps/server/src/access/policy.ts`, allowed for every signed-in actor and refused without a session ([contracts/access-layer.md](contracts/access-layer.md#new-user-action)). Extend `apps/server/tests/unit/access/policy.test.ts` for each actor.
- [X] T010 [P] Add `notifyUser(userId, version)` to `LiveHub` in `apps/server/src/live/hub.ts`. It sends only to the streams whose `actor.userId` is the user, combined in the same 50 ms as `notify` ([contracts/access-layer.md](contracts/access-layer.md#live-events)). Extend `apps/server/tests/unit/live/hub.test.ts`:
  - another user's stream gets nothing;
  - both of the user's streams get one event;
  - a `notify` and a `notifyUser` within 50 ms give one event with the highest version.
- [X] T011 Handle the two change types in `apps/server/src/sync/apply.ts` ([contracts/sync-api.md](contracts/sync-api.md#answers), [research R4](research.md#r4-access-adding-needs-membership-removing-needs-only-the-session)):
  - `actionFor` gives `list.view` for `myDay.add` and `myDay.update` for `myDay.remove`;
  - `myDay.add` goes through `withTask(ctx, taskId, "list.view", …)`, then inserts or updates the actor's row with `date`, `added_at = now`, `deleted_at = null`, `updated_at = now` and `ctx.version()`. It never writes the task. Every rejection of `myDay.add`, including `list_deleted`, `task_deleted` and a role refusal from `withList`, is returned without `current`: strip it from the outcome ([contracts/sync-api.md](contracts/sync-api.md#answers));
  - `myDay.remove` checks `decide(actor, "myDay.update")`, then sets `deleted_at`, `updated_at` and a version on the actor's row when it exists and is not deleted. Otherwise it changes nothing and takes no version.

  Extend `apps/server/tests/unit/sync/apply.test.ts` for every row of the answer table.
- [X] T012 Change `apps/server/src/sync/push.ts` ([contracts/sync-api.md](contracts/sync-api.md#live-events)): an applied `myDay.*` change never adds a list to `touched`; it sets a flag. After the loop, when the flag is set, call `deps.hub?.notifyUser(actor.userId, currentVersion(db))`. The log line keeps counting by type and outcome only (FR-030).
- [X] T013 Change `apps/server/src/sync/pull.ts` to read the actor's own `my_day_item` rows into the page as a fourth kind of entry, sorted and paged by version with the others ([data-model.md](data-model.md#the-pull-myday)):
  - a first pull reads rows that are not deleted with `my_day_item.date` ≥ the server's UTC date − 2 days;
  - later pulls read rows with `version > since`;
  - always with `user_id = actor`.

  Extend `apps/server/tests/unit/sync/pull.test.ts`: the first-pull window, a page split at 500 rows that never splits one version, and never another user's rows.
- [X] T014 Add `endMyDay(userId, listId)` to `VersionedWrites` in `apps/server/src/sharing/versions.ts`. It marks the user's rows for that list's tasks deleted with the writer's version (`data-model.md` `my_day_item.deleted_at`, [research R5](research.md#r5-leaving-a-list-being-removed-and-deleting-the-account)). Call it wherever a membership ends:
  - remove and leave in `apps/server/src/sharing/members.ts`;
  - every ended membership in `apps/server/src/account/delete.ts`.

  `deleteAccount` then marks every remaining row of the user deleted, in the same version (`data-model.md` `my_day_item.deleted_at`, FR-027). No row is deleted outright (ADR-011).
- [X] T015 Write `apps/server/tests/integration/my-day.test.ts`, using the helpers in `apps/server/tests/support/sync.ts`, `sharing.ts` and `live.ts`:
  - add, add again from a second device (one row), remove, and add again;
  - the task's `version` and `updated_at` stay the same (FR-014);
  - the pull gives the user's rows and never another member's;
  - after a `myDay.add` push, the user's second stream gets `changed` and another member's stream gets nothing (FR-019, SC-005);
  - removal from the list marks the rows deleted, and rejoining does not bring them back (FR-021);
  - account deletion leaves every row of the user marked deleted (FR-027);
  - a task completed through `task.setCompleted` after a `myDay.add` reaches another member as a task change only, and their pull has no `myDay` rows (MD-06).
- [X] T016 [P] Extend `apps/server/tests/integration/sync-access.test.ts` with the table in [contracts/access-layer.md](contracts/access-layer.md#tests): `myDay.add` and `myDay.remove` for owner, editor, non-member, removed member, administrator and no session.

### Device

- [X] T017 Add Dexie version 3 with the `myDay` table to `apps/web/src/store/db.ts` ([data-model.md](data-model.md#device-dexie-version-3)), keyed by `MyDayRow.taskId` with an index on `MyDayRow.date`, and add it to `allTables()`. Extend `apps/web/tests/store-db.test.ts`: a version 2 database opens as version 3 with its rows kept.
- [X] T018 Add `addToMyDay(taskId)` and `removeFromMyDay(taskId)` to `apps/web/src/store/changes.ts` ([contracts/local-store.md](contracts/local-store.md#store-functions)). Each writes the row through `applyMyDayChange` and the outbox entry in one transaction (rule 1), with `date` from `todayIso()`.
- [X] T019 Change `apps/web/src/store/pull.ts` for rules 12 to 15 in [contracts/local-store.md](contracts/local-store.md#new-rules):
  - store `page.myDay` with waiting `myDay:<taskId>` changes on top;
  - a rejected `myDay.add` removes the row, with no message for `forbidden`, `task_deleted` and `list_deleted`; change the rejection message code in `apps/web/src/store/sync.ts` if needed;
  - `removeList` and `loseList` drop the list's tasks' `myDay` rows and their waiting changes;
  - extend `dropOldCompleted`, or add a step beside it, to trim rows dated before yesterday that have no outbox entry.
- [X] T020 [P] Extend `apps/web/tests/store-changes.test.ts` and `apps/web/tests/store-pull.test.ts` for T018 and T019: the write and outbox together; a waiting remove on top of a pulled add; a rejection; a lost list taking its rows; old rows trimmed while yesterday's and waiting ones stay.
- [X] T021 Create `apps/web/src/lists/today.tsx` with `TodayProvider` and `useToday()` ([research R6](research.md#r6-today-on-the-device-and-midnight)). The provider holds `todayIso()` as state, updated by one timer to the next local midnight plus one second, on `visibilitychange` and `focus`, and by a check once a minute; `useToday()` reads its context. Mount the provider once in `apps/web/src/app.tsx`, so the app has one timer, not one per row. Write `apps/web/tests/today.test.ts` with fake timers: the date moves at midnight, after a skipped timer within a minute, and at once when the page becomes visible.
- [X] T022 Add `useMyDayTaskIds(today)` (a `Set` of task IDs, read once per page) and `useMyDay(today)` to `apps/web/src/store/queries.ts`, as in [contracts/local-store.md](contracts/local-store.md#queries) and the My Day rows of [data-model.md](data-model.md#derived-on-the-device). Add the `SmartTask` type, and leave out tasks whose list is not on the device.

### Shared screen parts

- [X] T023 Add the option `titleBelowBar` to `apps/web/src/components/page.tsx` ([research R8](research.md#r8-pages-routes-and-going-back), FR-007, FR-039):
  - the bar holds the back arrow;
  - the `h1` sits below the bar, large (at most 24 px, as feature 3b FR-010), in a color passed by the page;
  - an optional subtitle follows the `h1` in secondary text.

  The list page keeps its title in the bar.
- [X] T024 Change `apps/web/src/components/task-item.tsx` ([contracts/screens.md](contracts/screens.md#taskitem)):
  - a `listName` prop shows the list's name below the title in the existing secondary text style, cut with an ellipsis, with the full name for screen readers (FR-008);
  - a `from` prop adds `?from=` to the task link;
  - an `inMyDay: boolean` prop decides whether the task's menu offers "Add to My Day" or "Remove from My Day", calling T018 and announcing the change. The row never queries My Day itself; `apps/web/src/pages/list-page.tsx`, `apps/web/src/components/sortable-tasks.tsx` and `apps/web/src/components/completed-section.tsx` read `useMyDayTaskIds(useToday())` once and pass `inMyDay` down.
- [X] T025 Create `apps/web/src/components/smart-task-list.tsx`: a `<ul>` of `TaskItem` with `listName` and `from`, without move controls or a drag handle, used by the My Day, Important and Planned pages.
- [X] T026 Add the three page colors to `apps/web/src/styles.css`: the light and dark values of `blue` (My Day), `red` (Important) and `teal` (Planned), from the list colors. Extend `apps/web/tests/contrast.test.ts` so the pages' title and control colors are checked in both themes (FR-012, FR-039).

**Checkpoint**: The server stores, syncs and protects My Day, and the device has the table, the store functions and the date hook. Nothing new is visible yet, so this can be pushed and deployed on its own.

---

## Phase 3: User Story 1 - Plan the day from several lists (Priority: P1) 🎯 MVP

**Goal**: The user adds tasks from any list to My Day, sees them together on the My Day page with their list names, and removes them again.

**Independent Test**: Spec US1. Add a task with the menu and another from the task page, check the sun marks, the count on the home page and the My Day page, then remove one.

### Tests for User Story 1

- [X] T027 [P] [US1] Write `apps/web/tests/my-day-page.test.tsx`:
  - the header with the title below the bar and today's date in both languages (FR-007);
  - newest added first, each with its list's name (FR-008);
  - a row opens its task with `?from=my-day`;
  - the empty text and no input field (FR-011, FR-040);
  - axe in both themes (SC-009).
- [X] T028 [P] [US1] Extend `apps/web/tests/home-page.test.tsx`: the My Day row above the lists, with its count, no number at 0, and the screen reader text (FR-006). Extend `apps/web/tests/task-page.test.tsx`: the My Day toggle adds and removes, with the pressed state and an announcement (FR-002), and the back arrow goes to `/my-day` with `?from=my-day`, to the list otherwise (FR-010). Extend `apps/web/tests/list-page.test.tsx`: the menu item adds and removes, and the sun mark shows with its name (FR-001, FR-004).

### Implementation for User Story 1

- [X] T029 [US1] Create `apps/web/src/components/smart-list-row.tsx`: a one-line link with an icon, a name and a right-aligned count in the style of `ListRow` (UX-19), with the count read as words. Add a `<ul>` of smart list rows above the lists in `apps/web/src/pages/home-page.tsx`, with My Day only for now, its count from `useSmartListCounts(today)` (add it to `apps/web/src/store/queries.ts` with `myDay` only), and the gap between the two groups ([contracts/screens.md](contracts/screens.md#home-page)).
- [X] T030 [US1] Create `apps/web/src/pages/my-day-page.tsx` with `Page` `titleBelowBar` in blue, the date from `Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" })` as the subtitle, `useMyDay(useToday())` open tasks in `SmartTaskList` with `from="my-day"`, and the empty text. Add the route `/my-day` to `apps/web/src/app.tsx`.
- [X] T031 [US1] Add the sun mark to `apps/web/src/components/task-item.tsx`: a small `weatherSunny` icon after the due date, named "In My Day", when its `inMyDay` prop is true and the row is not on the My Day page (FR-004).
- [X] T032 [US1] Change `apps/web/src/pages/task-page.tsx`:
  - above the due date, as in Microsoft To Do, add a React Aria `ToggleButton` with `weatherSunny` and "Add to My Day" / "Added to My Day", calling T018 and announcing;
  - the back arrow reads `from` from the URL and goes to `/my-day`, `/important` or `/planned` when it is one of those, and to the list otherwise ([contracts/screens.md](contracts/screens.md#routes)).

**Checkpoint**: My Day can be planned and seen. Deployable: the MVP of this feature.

---

## Phase 4: User Story 2 - Complete a task in either place (Priority: P1)

**Goal**: A task completed in My Day is completed in its list and the other way round, with a "Completed" section in My Day, and nothing about My Day reaches other members.

**Independent Test**: Spec US2. Complete in My Day and see it in the list, on a second device and on another member's device; make it incomplete in the list and see it back in My Day.

### Tests for User Story 2

- [X] T033 [P] [US2] Extend `apps/web/tests/my-day-page.test.tsx`: completing a task moves it to "Completed", which is collapsed by default and newest completed first, and making it incomplete brings it back (FR-009, FR-013). A completed task added to My Day shows in "Completed".

### Implementation for User Story 2

- [X] T034 [US2] Add the "Completed" section to `apps/web/src/pages/my-day-page.tsx` from `useMyDay(today).completed`: a disclosure collapsed by default with the count, in the style of `apps/web/src/components/completed-section.tsx`, showing the device's rows only ([contracts/screens.md](contracts/screens.md#my-day-page)).

**Checkpoint**: My Day and the lists stay in step, and My Day stays private.

---

## Phase 5: User Story 3 - A fresh start every day (Priority: P1)

**Goal**: My Day is empty after local midnight, open or closed, online or offline, and no task changes.

**Independent Test**: Spec US3. Move the clock past midnight with the app open and closed, and see My Day empty with the new date, and both tasks unchanged in their lists.

### Tests for User Story 3

- [X] T035 [P] [US3] Extend `apps/web/tests/my-day-page.test.tsx` with fake timers: at midnight the page shows the new date and no tasks within a minute, and the home page count drops to none; yesterday's task can be added again (FR-015 to FR-017).

### Implementation for User Story 3

- [X] T036 [US3] Pass `useToday()` into `useMyDayTaskIds` and the other queries in `apps/web/src/pages/list-page.tsx`, `apps/web/src/pages/task-page.tsx`, `apps/web/src/pages/home-page.tsx` and the My Day page, so every reader of "today" uses the one `TodayProvider`. `addToMyDay` reads `todayIso()` at the moment of the change, so an add just after midnight belongs to the new day ([research R6](research.md#r6-today-on-the-device-and-midnight)).

**Checkpoint**: My Day is a list for one day.

---

## Phase 6: User Story 4 - My Day without a connection, and on all my devices (Priority: P2)

**Goal**: My Day works offline, and follows the user between their own devices within 2 seconds.

**Independent Test**: Spec US4. Airplane mode, add, remove and complete, reload offline, reconnect, and see a second device follow.

### Tests for User Story 4

- [X] T037 [P] [US4] Write `apps/web/e2e/my-day.spec.ts` with the helpers in `apps/web/e2e/support.ts`:
  - offline: add, remove and complete in My Day, reload offline, and see the same My Day;
  - online again: a second page of the same user shows the change within 2 seconds without a reload (FR-022 to FR-024, SC-007);
  - the same task added on both pages offline shows once after sync (FR-025).
- [X] T038 [P] [US4] Extend `apps/web/tests/sync-engine.test.ts`: waiting `myDay.*` changes count in the sync status (FR-026), and a live `changed` event after a `myDay.*` push from another device starts a pull.

### Implementation for User Story 4

- [X] T039 [US4] Fix what T037 and T038 find. The offline path needs no new code beyond Phase 2, because My Day changes are outbox changes ([research R2](research.md#r2-two-new-change-types-in-the-existing-push)). Check that `signOutLocal` in `apps/web/src/store/owner.ts` removes the `myDay` table with the rest (FR-027).

**Checkpoint**: My Day works like the lists offline.

---

## Phase 7: User Story 5 - Everything important in one place (Priority: P2)

**Goal**: The Important page with every open starred task from every list, and its row on the home page.

**Independent Test**: Spec US5. Star tasks in two lists, open Important, complete and unstar there, and see another member's star arrive.

### Tests for User Story 5

- [X] T040 [P] [US5] Write `apps/web/tests/important-page.test.tsx`: the tasks and their order (lists in home page order, then `sortKey`); completing and unstarring take a task off the page; the empty text; the title below the bar in red; no input field; axe in both themes (FR-032 to FR-040). Extend `apps/web/tests/home-page.test.tsx` with the Important row and its count.

### Implementation for User Story 5

- [X] T041 [US5] Add `useImportantTasks()` to `apps/web/src/store/queries.ts`, and `important` to `useSmartListCounts` ([data-model.md](data-model.md#derived-on-the-device)).
- [X] T042 [US5] Create `apps/web/src/pages/important-page.tsx` with `Page` `titleBelowBar` in red, `SmartTaskList` with `from="important"`, and the empty text. Add the route `/important` to `apps/web/src/app.tsx`, and the Important row with the `star` icon to the home page's smart list rows.

**Checkpoint**: Important works across lists.

---

## Phase 8: User Story 6 - See what is due, and when (Priority: P2)

**Goal**: The Planned page with every open task that has a due date, in groups, and its row on the home page.

**Independent Test**: Spec US6. Due dates of yesterday, today, tomorrow, in five days and in a month, one task with no date; check the groups, change a date, and pass midnight.

### Tests for User Story 6

- [X] T043 [P] [US6] Write `apps/web/tests/planned.test.ts` for `plannedGroup(dueDate, today)`: every boundary in [data-model.md](data-model.md#derived-on-the-device), across a month end, a year end and a leap day.
- [X] T044 [P] [US6] Write `apps/web/tests/planned-page.test.tsx`: the groups in order with `h2` headings, empty groups left out, the order within a group, overdue in text, a changed due date moving the task, midnight moving the groups (fake timers), the empty text, the title below the bar in teal, axe in both themes (FR-033 to FR-040). Extend `apps/web/tests/home-page.test.tsx` with the Planned row.

### Implementation for User Story 6

- [X] T045 [P] [US6] Create `apps/web/src/lists/planned.ts` with `plannedGroup(dueDate, today)` and the `PlannedGroup` type, using `addDays` from `apps/web/src/lists/dates.ts`.
- [X] T046 [US6] Add `usePlannedTasks(today)` to `apps/web/src/store/queries.ts`, sorted within a group by due date, then by title with `Intl.Collator` in the user's language, and `planned` to `useSmartListCounts`.
- [X] T047 [US6] Create `apps/web/src/pages/planned-page.tsx` with `Page` `titleBelowBar` in teal, one section per group with an `h2` and a `SmartTaskList` with `from="planned"`, and the empty text. Add the route `/planned` to `apps/web/src/app.tsx`, and the Planned row with the `calendarLtr` icon to the home page's smart list rows.

**Checkpoint**: All three smart lists are on the home page.

---

## Phase 9: User Story 7 - Plan the day from suggestions (Priority: P2)

**Goal**: A "Suggestions" button on My Day opens a sheet of tasks to add with one tap.

**Independent Test**: Spec US7. Tasks from yesterday's My Day, due yesterday and today, added two and ten days ago, and one already in My Day; check the sections and add with the plus, online and offline.

### Tests for User Story 7

- [X] T048 [P] [US7] Extend `apps/web/tests/store-pull.test.ts` or add `apps/web/tests/suggestions.test.ts` for `useSuggestions(today)` ([data-model.md](data-model.md#suggestions)):
  - each task in the first section it fits;
  - tasks in today's My Day, completed and deleted ones left out;
  - "Recently added" capped at 20, newest first;
  - "From yesterday" by `myDay` rows dated yesterday;
  - the new day after midnight (FR-043, FR-048, SC-014).
- [X] T049 [P] [US7] Write `apps/web/tests/suggestions-sheet.test.tsx`:
  - the button on My Day, empty or not (FR-042);
  - the sheet's sections with `h3` headings, in order;
  - each row's circle, title, list name, due date and plus with its name (FR-044);
  - the plus adds, announces, keeps the sheet open, and moves the focus to the next plus (FR-045);
  - the circle completes;
  - the empty text (FR-046);
  - Escape and the close icon close it and return the focus to the button (FR-047);
  - axe in both themes.

### Implementation for User Story 7

- [X] T050 [US7] Add `useSuggestions(today)` and the `SuggestionSection` type to `apps/web/src/store/queries.ts`, as in [data-model.md](data-model.md#suggestions) and [research R11](research.md#r11-suggestions-a-sheet-worked-out-on-the-device).
- [X] T051 [US7] Add a `suggestion` mode to `apps/web/src/components/task-item.tsx`: the circle, the title, `listName`, the due date, and a plus icon button named "Add «title» to My Day" that calls `addToMyDay` and announces. No star, no menu, no swipe ([contracts/screens.md](contracts/screens.md#taskitem)).
- [X] T052 [US7] Create `apps/web/src/components/suggestions-sheet.tsx` ([contracts/screens.md](contracts/screens.md#suggestions-sheet)):
  - the "Suggestions" button with `lightbulb`, at the bottom of the My Day page, above the safe area;
  - a React Aria `Modal` and `Dialog` styled as a sheet from the bottom, with the `h2` heading and a close icon, the sections with `h3` headings, and the empty text;
  - the device's back button closes it through a history entry pushed on open, as the profile menu does.

  Add it to `apps/web/src/pages/my-day-page.tsx`, and the sheet's styles to `apps/web/src/styles.css`.

**Checkpoint**: The day can be planned from My Day itself.

---

## Phase 10: Swipe (US1, after the screens are in place)

**Purpose**: The swipe in MD-01. It comes after US1 to US7, because it is the one part that needs a real phone to tune, and every story already works with the menu.

- [X] T053 [P] [US1] Create `apps/web/src/components/swipe.ts` with the recognition in [research R9](research.md#r9-the-swipe-on-a-task-row): touch and pen only; ignore starts within 24 px of the screen's left edge; recognise past 10 px horizontally and twice the vertical movement; done past the smaller of 30% of the row and 80 px; spring back otherwise; off while a dnd-kit drag runs. Write `apps/web/tests/swipe.test.ts` with simulated pointer events, including a vertical scroll, a left-edge start and a short swipe.
- [X] T054 [US1] Use it in `apps/web/src/components/task-item.tsx` on incomplete rows in a list and on the smart list pages, not in the suggestions sheet: the row follows the finger with the sun icon behind it, `touch-action: pan-y` in `apps/web/src/styles.css`, toggles My Day with T018, announces, and calls `navigator.vibrate` where it exists. Try it on a real Android phone in a long sorted list before going on (quickstart section 4).

---

## Phase 11: Polish & Cross-Cutting Concerns

**Purpose**: The checks that span every story, then the main installation and real phones.

- [X] T055 [P] Extend `apps/server/tests/integration/logs.test.ts`: after `myDay.add` and `myDay.remove` pushes and pulls, the logs contain no task ID, task title, list name or date (FR-030).
- [X] T056 [P] Extend `apps/web/e2e/my-day.spec.ts` (T037) with:
  - add from the menu and from the task page, see both on My Day with their list names, and complete one there and in its list (US1, US2);
  - move the clock past midnight with `page.clock`, and see My Day empty and Planned regrouped within a minute (US3, SC-006);
  - from an empty My Day, add tasks from the suggestions (US7);
  - two users on a shared list: B never sees A's My Day, and A's star and due date show in B's Important and Planned (US2, US5, US6).
- [X] T057 [P] Update `apps/web/README.md` and `apps/server/README.md` where they list pages, tables or change types.
- [X] T058 [P] Add `apps/server/scripts/seed-open-tasks.ts`, in the style of `apps/server/scripts/seed-completed.ts`: 1,000 open tasks across 5 lists for a given user, 200 of them starred and 300 with due dates spread from last week to next month (SC-008, SC-012).
- [X] T059 Run `pnpm lint && pnpm build && pnpm test`, `pnpm test:integration` and `pnpm test:e2e`, and fix what fails (quickstart section 1).
- [X] T060 Walk through quickstart section 2 by hand with the fake Microsoft and a screen reader.
- [X] T061 After the deploy, run quickstart section 3 on the main installation: two of your own devices, privacy with a second user and the `/api/live` stream, midnight, and the Application Insights logs.
- [X] T062 Run quickstart section 4 on an Android phone, and on an iPhone when one is available, including the side-by-side comparison with Microsoft To Do. Seed 1,000 open tasks with T058 first, and time My Day, Important, Planned and a long list (SC-008, SC-012). Leave the iPhone rows open until then, and say so in the roadmap.
- [X] T063 [P] Update the status of feature 5 in `docs/roadmap.md` and `AGENTS.md`, and the "Not yet checked" notes, when the feature is deployed and checked.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies; T001 and T002 in parallel.
- **Foundational (Phase 2)**: depends on Setup, and blocks every story. Within it:
  - T003 before T004, and both before T005, T011 and T018;
  - T007 before T008, T011, T013 and T014; T009 before T011; T010 before T012; T011 before T012 and T015;
  - T013 and T014 before T015; T015 and T016 after the server tasks;
  - T017 before T018 and T019; T018 and T019 before T020; T021 before T022;
  - T022 before T024; T023 and T024 before T025.
- **User stories (Phases 3 to 9)**: depend on Phase 2.
- **Swipe (Phase 10)**: after US1, and best after every story, so it is tuned on pages that are done.
- **Polish (Phase 11)**: depends on every story it checks.

### User Story Dependencies

- **US1 (P1)**: only Phase 2.
- **US2 (P1)**: the My Day page from US1 (T030).
- **US3 (P1)**: the My Day page from US1 (T030); the date hook is in Phase 2.
- **US4 (P2)**: US1's screens to drive the end-to-end test.
- **US5 (P2)**: only Phase 2 and the home page's smart list rows from US1 (T029).
- **US6 (P2)**: as US5.
- **US7 (P2)**: the My Day page from US1 (T030).

### Within Each User Story

- Tests first, and they fail before the implementation.
- Queries before pages; pages before routes and home page rows.
- Translations (T006) are in Phase 2, so the translation test passes with every commit.

### Parallel Opportunities

- T001 and T002 together.
- In Phase 2: T005, T006, T008, T009, T010 and T016 once their inputs exist; the server tasks (T007–T016) and the device tasks (T017–T022) side by side.
- After US1: US5, US6 and US7 side by side. They share `apps/web/src/store/queries.ts`, `apps/web/src/app.tsx` and `apps/web/src/pages/home-page.tsx`, so merge those with care.

---

## Parallel Example: Phase 2

```bash
# Server and device side by side, once T003 and T004 are done:
Task: "T007 Migration 0004 and schema in apps/server/drizzle/ and apps/server/src/db/schema.ts"
Task: "T009 myDay.update in apps/server/src/access/policy.ts"
Task: "T010 notifyUser in apps/server/src/live/hub.ts"
Task: "T017 Dexie version 3 in apps/web/src/store/db.ts"
Task: "T021 TodayProvider and useToday in apps/web/src/lists/today.tsx"
```

## Parallel Example: User Stories 5, 6 and 7

```bash
Task: "T040 Important page tests in apps/web/tests/important-page.test.tsx"
Task: "T043 plannedGroup tests in apps/web/tests/planned.test.ts"
Task: "T044 Planned page tests in apps/web/tests/planned-page.test.tsx"
Task: "T048 useSuggestions tests in apps/web/tests/suggestions.test.ts"
Task: "T049 Suggestions sheet tests in apps/web/tests/suggestions-sheet.test.tsx"
```

---

## Implementation Strategy

### MVP First (User Stories 1 to 3)

1. Phase 1 and Phase 2. **Validate**: the server tests, including that another member gets no event. Deploy: nothing visible changes.
2. US1: plan the day. **Validate**: tasks from two lists in My Day.
3. US2 and US3: complete in either place, and midnight.
4. Deploy: My Day is usable with the menu and the task page.

### Incremental Delivery

1. Setup and Foundational, then deploy.
2. US1 to US3, then deploy: the MVP of My Day.
3. US4: the offline and second-device checks.
4. US5 and US6, then deploy: the smart lists.
5. US7, then deploy: suggestions.
6. The swipe, after trying it on a phone, then deploy.
7. Polish: the main installation and phones.

Every push to `main` that changes what runs is deployed and released (AGENTS.md), so each step must pass every check before it is pushed. No step needs an `Upgrade-Note:`: the migration runs at start.

---

## Notes

- [P] tasks touch different files and do not depend on unfinished tasks.
- My Day rows are only ever read or written for their own user, and a `myDay.*` change never notifies a list (MD-06, [contracts/access-layer.md](contracts/access-layer.md)).
- The task row is never written by a My Day change (FR-014).
- No task ID, title, list name or date in logs (ADR-014).
