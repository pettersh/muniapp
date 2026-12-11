# Quickstart: validate lists and tasks, working offline

How to prove feature 3 works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: a clone with `pnpm install` done, Node.js 22 or newer, and the fake Microsoft from feature 2 (`pnpm --filter @muni/server dev:fake-microsoft`).
- **For end-to-end tests**: Playwright's Chromium (`pnpm exec playwright install chromium`).
- **For phones**: an Android phone with Chrome, and an iPhone with iOS 17 or newer when one is available. A mid-range phone for the speed check (SC-004, SC-005).

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
```

**Expected**:

- **Shared**: the change and pull schemas accept and refuse what [data-model.md](data-model.md#validation) says, including names of 100 and 101 code points and titles of 255 and 256 (FR-006, FR-008).
- **Server** ([contracts/sync-api.md](contracts/sync-api.md)):
  - each change type is applied, and raises `version`;
  - a change sent twice is applied once (FR-030, SC-007);
  - two `task.update` changes to different fields both stay; to the same field, the later one wins (FR-032, SC-009);
  - changes to a deleted list or task are rejected with `list_deleted` or `task_deleted` and the current row (FR-034);
  - a first pull leaves out tasks completed more than 30 days ago; the completed endpoint returns them in pages (FR-010, FR-026);
  - the access tests pass for every new action, for owner, editor and non-member, and the route test finds no undeclared route ([contracts/access-layer.md](contracts/access-layer.md), FR-037, FR-039, SC-011);
  - the log scan finds no list name or task title after a run of changes (FR-041, SC-014).
- **Web app**:
  - the local store follows the rules in [contracts/local-store.md](contracts/local-store.md): a change and its outbox entry are written together; a pull keeps waiting changes on top; undo before sending removes the entry; another user's sign-in empties the database;
  - the sync engine, against a fake server: retries while offline, keeps the outbox on `401`, shows a message for each rejection reason;
  - axe finds no violations on the home, list, task and settings pages, in both languages and both themes; the contrast test passes for all 8 list colors (FR-043, SC-012);
  - the translation test finds every key in `nb` and `en` (FR-042, SC-013).
- **End to end (Chromium)**:
  - after one visit online, the app starts and shows the lists with the network off (FR-027, SC-004);
  - changes made offline reach the server within 10 seconds after the network returns (FR-029, SC-007);
  - two browser contexts as the same user: one goes offline and renames a task, the other completes it; after both sync, both show the new name and the task completed (FR-032, SC-009).

## 2. Local, by hand

```sh
pnpm dev
```

Open `http://localhost:5173`, sign in with the fake Microsoft, then:

1. Create "Groceries"; add "Milk", "Bread", "Eggs" with Enter between them, without leaving the keyboard (US1, SC-001, SC-002).
2. Complete "Milk" with one tap; open "Completed"; tap it again (US2, SC-003).
3. In the browser's developer tools, set the network to Offline. See the offline banner. Add, edit, move and delete tasks; see the waiting count in the banner and in settings. Set the network back, and see the count go to 0 (US3, NF-06, UX-07).
4. Delete a task and tap "Undo" within 5 seconds; turn "Confirm before deleting" off in settings and delete again (US5, TA-04, UX-08).
5. Sort by each order; drag a task with the mouse; move one with "Move up" from the keyboard (US5, US6, TA-05, UX-05).
6. Share the list as text; in a desktop browser without a share menu, see "Copied" (UX-06).

## 3. On the main installation

After the deploy:

1. Sign in on a laptop and on an Android phone with the same account. Make changes on the laptop, then bring the app to the foreground on the phone: the changes show within 5 seconds (US4, PWA-07, SC-008).
2. Put the phone in airplane mode, close the app, and open it from the home screen: the lists show at once (PWA-02, SC-004). Make changes, turn airplane mode off with the app open, and see them on the laptop after it comes to the foreground.
3. On the phone, delete a list while the laptop is offline with a change to a task in it. Bring the laptop online: it shows the "list was deleted" message, and the list is gone (FR-034).
4. Check Application Insights: the request logs and traces for `/api/sync/*` contain no list names or task titles (SC-014).

## 4. Real phones

- **Android, Chrome, installed on the home screen**: steps 1–3 above; the input field sits right above the keyboard (UX-02); TalkBack reads the check circle and star with their state, announces completing, deleting, undo and moving, and offers "Move up" and "Move down" (FR-043); with the largest system text size, nothing is cut off or overlaps; in grayscale, lists, completed tasks, the star and the sync state can still be told apart (FR-043).
- **Speed** on a mid-range phone: the home page shows the lists in under 2 seconds, online and in airplane mode; a list with 5,000 completed tasks opens in under 2 seconds (SC-004, SC-005). A seed script makes the 5,000 tasks: `pnpm --filter @muni/server seed:completed --list <id> --count 5000`, run locally against a copy of the database.
- **iPhone, when one is available**: the same, with VoiceOver; the input field follows the keyboard in Safari and in the installed app (R15).
