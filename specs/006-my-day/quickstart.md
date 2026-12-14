# Quickstart: validate My Day, suggestions and smart lists

How to prove feature 5 works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: as in feature 4. The fake Microsoft (`pnpm --filter @muni/server dev:fake-microsoft`) signs in several test users, so two browsers can act as two members of a shared list.
- **For end-to-end tests**: Playwright's Chromium. The midnight tests use Playwright's clock (`page.clock`).
- **For phones**: an Android phone, and an iPhone when one is available, signed in as the same user as a laptop; and a second user who shares a list with them.

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
```

**Expected**:

- **Shared**:
  - the `myDay.add` and `myDay.remove` schemas accept and refuse what [contracts/sync-api.md](contracts/sync-api.md) says, and are strict;
  - `applyMyDayChange` makes, revives and removes a row;
  - `rowKeyOf` gives `myDay:<taskId>`;
  - the pull schema reads an answer without `myDay` as `[]`.
- **Server** ([contracts/sync-api.md](contracts/sync-api.md), [contracts/access-layer.md](contracts/access-layer.md)):
  - `myDay.add` and `myDay.remove` follow the answer table, for every actor in the access table;
  - the task's `version` and `updated_at` are unchanged (FR-014);
  - adding the same task from two devices gives one row (FR-025);
  - the pull returns only the user's own rows; the first pull leaves out deleted and old rows;
  - another member's pull never contains the user's rows, and their live stream gets no event after a `myDay.*` push, while the user's other stream does (FR-019, SC-005);
  - removal, leaving and rejoining mark the rows deleted, and they do not come back (FR-021);
  - account deletion leaves every row of the user marked deleted (FR-027);
  - the migration `0004` runs on a copy of a feature 4 database;
  - the log scan finds no task IDs or titles in the `sync push` lines (FR-030).
- **Web, store**:
  - adding and removing write the row and the outbox entry together;
  - pulls merge waiting changes on top (rule 12);
  - rejections remove the row (rule 13);
  - losing a list removes its rows (rule 14);
  - old rows are trimmed (rule 15).
- **Web, queries and dates**:
  - `plannedGroup` for every boundary in [data-model.md](data-model.md#derived-on-the-device), across a month and a year end;
  - `useSuggestions` puts each task in the first section it fits, leaves out tasks in today's My Day, completed and deleted ones, caps "Recently added" at 20, and moves to the new day at midnight (FR-043, SC-014);
  - `useToday` moves to the next day at midnight with fake timers, and on `visibilitychange`;
  - My Day shows only today's entries;
  - Important and Planned leave out completed, deleted and other-list tasks.
- **Web, screens**:
  - the home page rows and counts;
  - the three pages, their empty texts, and no input field (FR-040);
  - the menu item, the task page toggle, the sun mark and the announcements;
  - the suggestions sheet: its sections, the plus, the empty text, the focus trap, and closing with Escape and the close icon (FR-042 to FR-047);
  - the list name in secondary text, and the titles below the bar on the three pages (FR-007, FR-008, FR-039);
  - back from a task opened in a smart list returns to it;
  - the swipe with simulated pointer events, including a vertical scroll that does not swipe and a start at the left edge that is ignored;
  - axe on the three pages in both themes and languages (SC-009);
  - every new text in both languages (SC-010).
- **End to end** (`apps/web/e2e/my-day.spec.ts`):
  - add from the menu and from the task page, see both on My Day with their list names, and complete one there and see it completed in its list (US1, US2);
  - from an empty My Day, add tasks from the suggestions without leaving the page; the next day, an unfinished one is under "From yesterday" (US7);
  - offline: add, remove and complete, reload offline, then reconnect and see a second page of the same user follow within 2 seconds (US4, SC-007);
  - move the clock past midnight and see My Day empty and Planned regrouped within a minute, with no task changed (US3, SC-006);
  - two users on a shared list: B never sees A's My Day, and A's star and due date show in B's Important and Planned (US2, US5, US6).

## 2. Local walkthrough

Run the app with `pnpm dev` and the fake Microsoft, then:

1. Create "Groceries" and "Home" with a few tasks. Add one task from each to My Day: one with the menu, one from the task page. The home page shows "2" on My Day (US1).
2. Open My Day: today's date, both tasks, newest first, each with its list's name. Open one, go back, and land on My Day (FR-010).
3. Complete a task on My Day. It moves to "Completed" there, and to "Completed" in its list. Make it incomplete in the list, and it is back in My Day (US2).
4. Star two tasks and give three tasks due dates of yesterday, tomorrow and next month. Check Important, and Planned's groups "Earlier", "Tomorrow" and "Later" (US5, US6).
5. On an empty My Day, open "Suggestions": the task due yesterday is under "Due today or earlier", and the tasks just made are under "Recently added". Add two with the plus, and close the sheet (US7).
6. With a screen reader (NVDA or VoiceOver on a laptop): reach every new control by keyboard, and hear the names and announcements in [contracts/screens.md](contracts/screens.md#keyboard-and-screen-reader).

## 3. Main installation

After the deploy:

1. **Two of your own devices**: add and remove tasks in My Day on the phone, and see the laptop follow within 2 seconds (FR-024).
2. **Privacy**: with a second user who shares a list, add one of its tasks to your My Day. On the other user's device, nothing shows it, and no "changed" event arrives (browser developer tools, the `/api/live` stream) (SC-005).
3. **Midnight**: leave the app open over midnight on one device, and closed on another. In the morning, My Day is empty on both, and Planned has moved its groups (US3).
4. **Logs**: in Application Insights, the `sync push` lines show `myDay.add` and `myDay.remove` as counts only, with no task IDs or titles (FR-030).

## 4. Phones

On an Android phone, and an iPhone when one is available:

| Check | Expected | Spec |
| --- | --- | --- |
| Swipe a task to the right in a list | It is added to My Day, the sun mark shows, the phone vibrates (Android) | FR-001, SC-001 |
| Swipe it again | It is removed, and stays in the list | FR-003 |
| Scroll a long list up and down | No task is swiped by mistake | R9 |
| Long-press and drag a task | It is moved, not swiped | R9 |
| In Safari (not installed), swipe from the screen's left edge | Safari goes back; no task is swiped | R9 |
| Plan a day: five tasks from three lists | Under 1 minute | SC-003 |
| From an empty My Day, add five tasks from the suggestions | Under 30 seconds, without leaving My Day | SC-013 |
| The suggestions sheet, with the device's back button | It closes; the page stays on My Day | FR-047 |
| Compare My Day side by side with Microsoft To Do | The header, the rows with grey list names, and the suggestions look alike, apart from the photo background | FR-007, FR-008 |
| My Day, Important, Planned and a long list open, after seeding 1,000 open tasks with `apps/server/scripts/seed-open-tasks.ts` | Under 1 second, also in airplane mode | SC-008, SC-012 |
| TalkBack, and VoiceOver on the iPhone | The menu item and task page button add and remove; announcements are heard | FR-005, FR-028 |
| Largest text size | Rows wrap, the list name is cut with an ellipsis, nothing overlaps | FR-028 |
