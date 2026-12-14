# Research: My Day, suggestions and smart lists

Decisions for feature 5, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). The decisions build on feature 3's sync ([003 research](../003-lists-and-tasks-offline/research.md)), feature 3b's screens ([005 research](../005-ux-update/research.md)) and feature 4's live updates ([004 research](../004-sharing-and-real-time/research.md)).

The spec has no open questions; its clarifications of 2026-12-14 settle the time zone (each device's own local date), the input field (none on My Day, Important or Planned), and the suggestions (MD-07 without tasks assigned to the user). The questions below are how to build it.

## R1. A My Day entry: one row per user and task, reused across days

**Decision**: The server keeps a table `my_day_item` with one row per user and task, keyed by `(user_id, task_id)`. The row holds the local `date` the task was last added for, `added_at`, `updated_at`, `deleted_at` and `version`. Adding a task sets `date` and `added_at` and clears `deleted_at`, inserting the row if there is none. Removing it sets `deleted_at`. A task is in today's My Day on a device when its row is not deleted and its `date` is the device's local date ([data-model.md](data-model.md#my_day_item)).

**Rationale**:

- **"Adding the same task twice gives one entry" (FR-025) follows from the key.** Two devices that add the same task offline write the same row, and the last one to reach the server wins, as for every field (CO-02).
- **"Cleared at midnight" needs no job** (MD-05, FR-015, section 10 of the requirements). An entry with yesterday's date is simply not today's.
- **The table cannot grow without bound.** It holds at most one row per task the user has ever put in My Day, so no clean-up job is needed. This answers the spec's open point on old entries: they are overwritten, not piled up, and marked deleted with the account (FR-027).
- **Sync works as for memberships**, which also have a composite key and are kept with `deleted_at` (ADR-011).

**Alternatives considered**:

- **One row per user, task and date**, as the requirements' MyDayItem reads: a history of every day nobody asked for, which grows by the day and holds more personal data than needed.
- **A UUID per entry**: two devices adding the same task offline would make two rows, and the merge would have to find and drop the duplicate.
- **A `sort_order` field now**: reordering My Day is MD-08 (Should). The order is `added_at` until then; the column comes with MD-08. Section 10 of the requirements is updated to say so.

## R2. Two new change types in the existing push

**Decision**: My Day changes go through `POST /api/sync/push` and the outbox like every other change, as two new change types:

- `myDay.add { taskId, date }`: `date` is the device's local date (`YYYY-MM-DD`), checked by the shared `dueDate` field rule;
- `myDay.remove { taskId }`.

Their outbox row key is `myDay:<taskId>`, so the pull merges a waiting change on top of the server's row, as for lists and tasks (feature 3 R4). The server rejects `myDay.add` for a task that does not exist (`not_found`), is deleted (`task_deleted`) or is in a list the user is not a member of (`forbidden`). `myDay.remove` is always applied to the user's own row, and is applied with no effect when there is no row ([contracts/sync-api.md](contracts/sync-api.md)).

The server does not compare `date` with its own clock: the spec lets a device with a wrong clock show its own wrong day, and a date in the past is never shown.

**Rationale**:

- **Offline for free** (MD-09, FR-022, FR-026): the outbox, retries, rejections, the sync status count and the "changes waiting" warning at sign-out already handle every change type.
- **One merge rule**: `applyMyDayChange` in `packages/shared` is used by the device when it writes and when it puts waiting changes on top of a pull.

**Alternatives considered**:

- **A separate endpoint for My Day**: it would need its own queue and retries on the device, and its own offline story.
- **A field on the task**: tasks are shared, so a field on them would show every member's My Day (MD-06).

## R3. Keeping My Day private, in the pull and on the live stream

**Decision**:

- **Pull**: the pull gets a new array `myDay` with only the requesting user's own rows, read by `user_id = actor`. No other answer ever contains a `my_day_item` row. On a first pull, only rows that are not deleted and whose `date` is at least two days before the server's UTC date are sent. A device's local date is never more than one day behind UTC (UTC−12 to UTC+14), so this covers the device's yesterday, which the suggestions need ([R11](#r11-suggestions-a-sheet-worked-out-on-the-device)), in every time zone.
- **Live**: today, `push` reports every list a change touched to the live hub, and a change with a `taskId` touches the task's list. A `myDay.*` change must not do that: it would send the other members a `changed` event, and its timing would tell them something about the user's My Day. Instead, a push with an applied `myDay.*` change calls the hub's new `notifyUser(userId, version)`, which sends only to the user's own streams ([contracts/sync-api.md](contracts/sync-api.md#live-events)).
- **Task rows unchanged**: adding or removing a My Day entry never writes the task, so the task's `version` and `updated_at` do not move, and the other members' pulls do not change (FR-014).

**Rationale**: MD-06 and FR-019. The only path to another user would be a shared row or a live event; neither is written.

**Alternatives considered**:

- **Letting the push notify the task's list as before**: the event has no content, but other members would see an event they cannot explain, and the spec says live updates do not reveal My Day.
- **Checking `decide(actor, "list.view")` for the user's own streams**: not needed. The recipient is the user who made the change, and the hub compares the stream's own user ID, which is the access rule for personal data ([contracts/access-layer.md](contracts/access-layer.md)).

## R4. Access: adding needs membership, removing needs only the session

**Decision**:

- `myDay.add` is checked with `decide(actor, "list.view", { listId: <the task's list in the database> })`, the same as `list.setTaskSort`, which also writes only the user's own data about a list.
- `myDay.remove` is checked with a new user action, `myDay.update`, which any signed-in user has. The write is limited to `user_id = actor`.

**Rationale**:

- A user must not be able to learn whether a task ID exists in someone else's list. Adding is refused as `forbidden` for a non-member, whatever the task is, as `withTask` already does.
- Removing must work after the user lost access, so a waiting removal never gets stuck in the outbox. It only touches the user's own row, so it reveals nothing.

**Alternatives considered**: a list action for removing. It would be refused after the user left the list, and the device would then show a rejection for something the user cannot see any more.

## R5. Leaving a list, being removed, and deleting the account

**Decision**:

- **A membership ends** (remove, leave, or the account's memberships ending): in the same transaction and with the same version, the user's `my_day_item` rows for that list's tasks are marked deleted. If the user joins the list again, the entries do not come back (spec edge case).
- **The account is deleted**: every remaining `my_day_item` row of the user is marked deleted, in the account deletion's version (FR-027, AC-05). The rows are kept, as ADR-011 says. The user row is anonymised by feature 4, so what is left points to no person. Removing old deleted rows for good is an open question for all tables, in the roadmap.
- **A list or task is deleted**: the entries stay. The device does not show an entry whose task is missing or deleted, and the user cannot join a deleted list again.
- **On the device**: when a list goes from the device (deleted, left or removed, feature 4 rule 10), its tasks' My Day rows and their waiting changes go too.

**Rationale**: FR-021 and the spec's edge cases. Marking the rows in the transaction that ends the membership keeps one place for the rule, and the ended membership and the rows reach the user's devices in the same pull.

## R6. "Today" on the device, and midnight

**Decision**: A hook `useToday()` gives the device's local date as `YYYY-MM-DD` (from the existing `todayIso()`) and changes it:

- with a timer set to the next local midnight, plus one second;
- when the page becomes visible or gets focus;
- and with a check once a minute, for a timer that a sleeping phone or a clock or time zone change made late.

One `TodayProvider` in `app.tsx` owns the timer, the listeners and the once-a-minute check, and `useToday()` reads its context. A page with many task rows therefore has one timer, not one per row.

Every My Day and Planned query takes `today` as an argument, so a new day re-runs the query. Whether tasks are in today's My Day is read once per page, as a set of task IDs (`useMyDayTaskIds(today)`), and passed to the rows. A list of 200 tasks makes one database query for it, not 200 (SC-008, SC-012). The My Day count on the home page, the My Day page, the sun mark in the lists and the task page all use them (FR-015, FR-016).

**Rationale**:

- **No job anywhere**: the server never decides what "today" is, which is clarification 1.
- **Within a minute** (FR-016, SC-006): the timer is exact while the page runs. The once-a-minute check and the visibility event cover a phone that slept, which delays timers.

**Alternatives considered**: a timer only. Browsers throttle and pause timers in the background, and a time zone change does not fire one.

## R7. The smart lists: queries on the device, no data of their own

**Decision**: Important and Planned are live queries on the device's copy (`useImportantTasks`, `usePlannedTasks`), like `useLists`. They read every task in the user's lists that is not completed and not deleted, then filter:

- **Important**: `important` is true. Order: the lists in their home page order, then each list's own order (`sortKey`), so a task keeps its neighbours.
- **Planned**: `dueDate` is set. Grouped by the pure function `plannedGroup(dueDate, today)` in `apps/web/src/lists/planned.ts`:
  - "Earlier": before today;
  - "Today";
  - "Tomorrow";
  - "This week": from the day after tomorrow up to 6 days after today;
  - "Later".

  Within a group, the order is by due date, then by title in the user's language (`Intl.Collator`).

No new data, no change type and no server work (FR-036). A smart list follows other members' changes because the tasks do (FR-037).

**Rationale**:

- **Fast enough without an index** (SC-012): with under 20 users and a few thousand open tasks on a device, one scan of `tasks` takes a few milliseconds. `important` is a boolean, which IndexedDB cannot index anyway.
- **Offline for free** (FR-037).

**Alternatives considered**:

- **Important ordered by when the star was set**: the task has no such time, and adding one changes the shared task row.
- **An index on `dueDate`**: not needed at this size, and every index makes every task write slower.

## R8. Pages, routes and going back

**Decision**:

- **Routes**: `/my-day`, `/important` and `/planned`, each a page with the back arrow to `/` (UX-17).
- **Opening a task**: a task opened from a smart list opens `/lists/:listId/tasks/:taskId?from=my-day` (or `important`, `planned`). The task page's back arrow goes to the page named by `from` when it is one of the three, and to the list otherwise. Because the place is in the URL, it survives a reload and the device's back button (FR-010, FR-034).
- **The home page** gets three smart list rows above the lists, in the one-line style of `ListRow` (UX-19), with the counts from `useSmartListCounts(today)`.
- **The task rows on the new pages** reuse `TaskItem` with a new `listName` prop. It shows the list's name below the title in the existing secondary text style (grey, 13–14 px), with the due date, as Microsoft To Do does (MD-03, FR-008). It has no move controls and no drag handle.
- **The page header**: the bar holds only the back arrow. The title is a large `h1` below the bar in the page's color, at feature 3b's list title size (at most 24 px), and on My Day the date follows in secondary text (FR-007, FR-039). This is a variant of `Page`, `titleBelowBar`, used by the three pages only; a list page keeps its title in the bar (feature 3b FR-027).
- **The page colors** (FR-012, FR-039) are three fixed colors, chosen from the existing list colors so they already meet the contrast test in both themes: blue for My Day, red for Important and teal for Planned. `contrast.test.ts` checks them.
- **Icons**: the Fluent "weather sunny" icon (MIT) is added to `fluent-icons.ts` for My Day. `star` and `calendarLtr` are already there.

**Rationale**:

- **No new page structure**: the new pages are lists of `TaskItem` with a heading, like the list page without its input field (FR-040) and without sorting.
- **The URL decides where back goes**, as for every other page (feature 3b R7).

**Alternatives considered**:

- **Nested routes** such as `/my-day/tasks/:taskId`: the task page and its tests would need a second route for the same page.
- **Router state** for where back goes: it is lost on a reload, and the installed app reloads often.

## R9. The swipe on a task row

**Decision**: A horizontal swipe to the right on a task's row in a list toggles My Day (FR-001). It is built on pointer events in `TaskItem`, without a new package:

- **Start**: a touch or pen pointer down on the row, outside the controls. A swipe that starts within 24 px of the screen's left edge is ignored, so Safari's own "back" swipe still works in the browser.
- **Recognised**: when the pointer has moved more than 10 px horizontally and twice as far horizontally as vertically. The row then follows the finger, with the sun icon showing behind it.
- **Done**: when it is released past 30% of the row's width, or past 80 px, whichever is smaller. Anything less springs back and does nothing.
- **Scrolling**: the row has `touch-action: pan-y`, so the browser still scrolls vertically and leaves horizontal movement to the app.
- **Drag to reorder**: dnd-kit's touch sensor starts a drag only after a 200 ms press with less than 6 px of movement. A swipe moves more than 6 px at once, so the two do not collide. A drag that has started turns the swipe off.
- **Feedback**: the screen reader announcement, the sun mark on the row, and a short vibration where the device has one (`navigator.vibrate`, Android).
- **The alternative** (FR-005, WCAG 2.5.1): "Add to My Day" or "Remove from My Day" in the task's menu, and on the task page. With a screen reader on, the reader's own gestures take over the swipe.

**Rationale**:

- **To Do's direction**: Microsoft To Do adds a task to My Day with a swipe to the right on Android.
- **No conflict with the existing gestures**: dragging, scrolling and Safari's edge "back" swipe all keep working.

**Alternatives considered**:

- **A gesture library**: a new dependency for one gesture. Pointer events are in every browser in NF-01.
- **A swipe to the left**: it is To Do's "delete", and it is left free so that a later swipe to delete does not surprise anyone.
- **Swiping on the My Day page too**: FR-003 asks for removal from the row on the My Day page. The task's menu there has "Remove from My Day", and the same swipe works there, so the gesture means the same thing everywhere.

## R10. Old app versions and the device's database

**Decision**:

- **Dexie version 3** adds the table `myDay` keyed by `taskId`, with an index on `date`. The next pull fills it, so no upgrade function is needed.
- **The pull schema**: `myDay` is a new array with `default([])`, so a new app reading an older server's answer (a test, or a rollback) still works. An older app ignores the field, because the pull's Zod object drops unknown keys.
- **The device trims old rows**: rows whose `date` is before yesterday and that have no waiting change are removed after each sync, like tasks completed more than 30 days ago (rule 6).

**Rationale**: devices on the old and new version must work side by side (spec edge case). An older app never sends a `myDay.*` change, and nothing it does removes an entry.

## R11. Suggestions: a sheet worked out on the device

**Decision**: The "Suggestions" button at the bottom of the My Day page opens a React Aria `Modal` with a `Dialog`, styled as a sheet from the bottom of the screen. Its content is one live query, `useSuggestions(today)`, on the device's copy. It reads the incomplete, not deleted tasks in the user's lists that are not in today's My Day, and puts each task in the first section it fits ([data-model.md](data-model.md#suggestions)):

1. **From yesterday**: the task's `myDay` row has `deletedAt === null` and `date === addDays(today, -1)`. Most recently added first.
2. **Due today or earlier**: `dueDate <= today`. By due date, then title.
3. **Recently added**: `createdAt >= now - 7 days`. Newest first, at most 20.

Each row is a `TaskItem` with `listName` and a new `suggestion` mode: the circle, the title, the list name, the due date, and a plus button ("Add «title» to My Day") in place of the star and the menu. The plus calls `addToMyDay`, so the task leaves the sheet through the live query and appears in My Day behind it.

**Rationale**:

- **No new data** (FR-048): yesterday's entries are on the device (rule 15 keeps them), and due dates and `createdAt` are on every task.
- **The sheet is a dialog**, so React Aria traps the focus, closes on Escape, and returns the focus to the button (FR-047). The device's back button closes it through a history entry pushed when it opens, the same way the profile menu closes (feature 3b FR-004).
- **The light bulb**: the Fluent "lightbulb" icon (MIT) is added to `fluent-icons.ts`; `add` is already there.
- **"Recently added" is capped at 20**: a shopping list gets many new tasks a week, and the sheet is for picking a few.

**Alternatives considered**:

- **Suggestions from the server**: the server would have to know "today" and "yesterday" for the device, which clarification 1 leaves to the device, and it would not work offline.
- **A section for upcoming tasks**, as To Do has: Planned already shows them, and the spec keeps the three sections that MD-07 and the screenshots ask for.
- **A page instead of a sheet**: the user would lose sight of My Day, and the sheet is how To Do does it.
