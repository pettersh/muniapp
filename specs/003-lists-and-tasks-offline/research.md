# Research: Lists and tasks, working offline

Decisions for feature 3, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). The decisions build on feature 2's access layer, write gate and web app ([002 research](../002-sign-in-and-access/research.md)).

## R1. How changes travel: a change log pushed in order, and a pull by version

**Decision**: The app keeps an **outbox** of changes on the device. Each change has an ID made on the device (UUID), a type and only the fields it changes. The app sends the outbox in order with `POST /api/sync/push`, in batches of up to 100 changes. The server applies the changes one at a time, in order, and answers with one result per change: `applied` or `rejected`, with a reason and the row as it now is on the server. The app fetches what has changed with `GET /api/sync/pull?since=<version>`, which returns every row whose version is higher, in pages of up to 500 rows ([contracts/sync-api.md](contracts/sync-api.md)).

**Rationale**:

- Sending only the changed fields, and applying them in the order they reach the server, gives **per-field last write wins** (FR-032, CO-02) without any timestamps on fields: the change that arrives last sets each field it names, and fields it does not name are left alone.
- The order does not depend on the device's clock (edge case "The device's clock is wrong").
- One push endpoint and one pull endpoint keep the server small. Every change still goes through the access layer, one change at a time (R6).

**Alternatives considered**:

- **One REST endpoint per action** (`POST /api/lists`, `PATCH /api/tasks/:id` and so on): the queue would have to replay many kinds of requests, and keeping their order and making each one safe to repeat would be spread over many routes.
- **Sending whole rows with a device timestamp**: whole-row last write wins, which the clarification rejected, and it depends on device clocks.
- **CRDTs**: rejected in ADR-011 as more than few users need.

## R2. The sync cursor: a server version number instead of `updated_at`

**Decision**: Every synced row (`list`, `membership`, `task`) has a `version` column: an integer from one counter in the database, raised by one on every write of a synced row. The app stores the highest version it has seen, and pulls rows with a higher one. `updated_at` is still set by the server on every write, as ADR-011 says, and is shown and logged as before.

**Rationale**: Two writes in the same millisecond have the same `updated_at`, and a pull that compares timestamps can then miss one of them. A counter in the same transaction as the write never repeats and never goes back, even if the server's clock is adjusted. This is the way ADR-011's "fetch everything changed since the last sync" is carried out; the decision itself is unchanged, so no new ADR is needed.

**Alternatives considered**: `updated_at` with a tie-breaker on ID (more complex queries, and still wrong when the clock moves back); SQLite's `rowid` (changes are updates, not new rows).

## R3. Each change is applied once

**Decision**: The server records each applied change in `applied_change` (user ID, change ID, result, time). A change that has already been applied gets the stored result back and is not applied again (FR-030). Rows older than 30 days are removed when the server starts and once a day.

**Rationale**: When the connection breaks after the server applied a batch but before the answer arrived, the app sends the same batch again. Some changes are safe to repeat (setting a title), but others are not (moving a task between two others, undo after delete). Recording the IDs makes every change safe.

**Alternatives considered**: Making each change type safe to repeat on its own: possible for most, but fragile, and every new change type must be checked again.

## R4. Keeping the user's changes on top of what the server sends

**Decision**: The app writes each change to its local copy at once (FR-028), and adds it to the outbox in the same local transaction. When a pull brings a row that has changes still waiting in the outbox, the app stores the server's row and applies the waiting changes on top again. When the server rejects a change, its answer includes the row as it is on the server (or that it is deleted). The app stores that row, applies any later waiting changes for the same row, and shows the message (FR-034).

**Rationale**: The user always sees their own changes, also those not yet sent, and the copy ends up equal to the server once the outbox is empty. No second "server copy" of each row is needed.

**Alternatives considered**: Keeping a separate copy of the server's rows and computing what to show from both: more storage and more code for the same result.

## R5. The local copy and the outbox: Dexie

**Decision**: Dexie 4.4 with `dexie-react-hooks` (ADR-010), in one database named `muni`, with the tables `lists`, `memberships`, `tasks`, `outbox`, `meta` ([contracts/local-store.md](contracts/local-store.md)). Screens read with `useLiveQuery`, so every tab updates when the copy changes, also after a sync done by another tab.

- **Who owns the copy**: `meta` holds the user ID. When `GET /api/me` returns another user, or the user signs out, the database is deleted before anything else is read or sent (FR-035).
- **Signing out** with changes waiting asks first (FR-035). Signing out on all devices does the same.
- **Starting offline**: `meta` keeps the last `me`, so the app can show the lists when `/api/me` cannot be reached. Feature 2's `RequireSession` today shows nothing when the status is `offline`; it will show the app when a stored user exists.
- **Storage that runs out**: a failed local write (`QuotaExceededError` and others) shows "not saved" (FR-036), and the change is not added to the outbox.
- **Keeping the data**: the app asks for persistent storage (`navigator.storage.persist()`). Safari may remove a website's data after 7 days without use, but not the data of an app added to the home screen. The spec's edge case covers what happens if data is removed anyway.

**Alternatives considered**: Raw IndexedDB (more code, no live queries); the Cache API or `localStorage` (not a database, and `localStorage` blocks and is small).

## R6. Access checks for each change

**Decision**: The push route is declared `signedIn`. Each change in the batch is then checked with the access layer's `decide()` with a new `MembershipLookup` that reads the `membership` table ([contracts/access-layer.md](contracts/access-layer.md)). Change types map to the actions in the role table:

| Change | Action |
| --- | --- |
| `list.create` | `list.create` (new user action: any signed-in user) |
| `list.update` (name) | `list.update` |
| `list.delete` | `list.delete` (owner only) |
| `list.setTaskSort` | `list.view` (a personal choice of any member) |
| `task.create` | `task.create` |
| `task.update` (title, due date, important, order) | `task.update` |
| `task.setCompleted` | `task.complete` |
| `task.delete`, `task.restore` | `task.delete` |
| `settings.update` | `profile.update` |

A refused change is `rejected` with the reason `forbidden`, and the batch goes on. The pull returns only rows of lists where the user has a membership. The route for older completed tasks is declared with `{ list: "list.view" }`. The access tests are extended to every new action for owner, editor and non-member (FR-039).

**Rationale**: SV-03 requires one layer for every request. A batch holds changes to several lists, so the check must be made per change, with the same `decide()` the routes use.

## R7. Order of tasks: fractional keys

**Decision**: A task's place in the manual order is a text key (`sort_key`) made with `fractional-indexing` 4: moving a task gives it a key between its new neighbours, and no other task changes (FR-017, data model in section 10 of the requirements). A new task gets a key after the last task. Two tasks with the same key, which can happen when two devices move tasks at the same time, are ordered by ID, so all devices show the same order.

**Alternatives considered**: An integer position (a move rewrites many rows, and moves from two devices conflict); a linked list (one lost change breaks the chain).

## R8. Completed tasks: 30 days on the device, older ones from the server

**Decision**:

- The first pull on a device sends all incomplete tasks and the tasks completed in the last 30 days. Later pulls send every changed row. The app drops tasks that have been completed for more than 30 days after each pull and when it starts (FR-026).
- "30 days" is counted from `completed_at`, which the device sets when the user completes the task. The server stores it, but moves a time in the future back to the server's time.
- `GET /api/lists/:listId/completed?before=<cursor>&limit=50` returns older completed tasks, newest first, with a cursor made from `completed_at` and the ID. The app shows them below the ones from the device, and does not store them.
- Making an old completed task incomplete again is an ordinary `task.setCompleted` change, so the task comes back into the copy.
- The pull also returns, for each list, the number of completed tasks on the server, which the section heading shows "as of the last sync" (FR-010).

**Rationale**: The clarification chose 30 days to save storage. The server already has every task, so older ones are one query away when online.

## R9. Rendering the "Completed" section in batches

**Decision**: The section is collapsed by default. When opened, it reads the device's completed tasks for the list 50 at a time, newest first, from the index `[listId+completedAt]`. More are added when the user nears the end of the list (an `IntersectionObserver`), and a "Show more" button does the same for keyboard and screen reader users. When the device's tasks run out, and the app is online, the same happens with pages from the server (R8). Offline, the section ends with "Older completed tasks need a connection".

**Rationale**: UX-09 and SC-005 (5,000 completed tasks, under 2 seconds). Only what is shown is read and drawn.

**Alternatives considered**: A virtual list library: more than needed when tasks are added in pages and the section starts collapsed.

## R10. Starting offline: a service worker from `vite-plugin-pwa`

**Decision**: `vite-plugin-pwa` 2.0 with `generateSW` (Workbox 7.4). It precaches the built app (HTML, scripts, styles, icons, translations) and answers every navigation with the cached `index.html`, except `/api/*`, `/health` and `/manifest.webmanifest`. API calls are never cached by the service worker: data comes from Dexie. The plugin does not generate the manifest; feature 2's `public/manifest.webmanifest` stays until feature 8. A new version waits until every tab of the app is closed, and then takes over on the next start (Workbox's default). The message about an update (PWA-09) is a Should and comes later.

**Rationale**: PWA-02 and FR-027. `generateSW` needs no service worker code of our own.

**Alternatives considered**: `injectManifest` with our own service worker (needed only for push in feature 6, and the switch can be made then); taking over at once with `skipWaiting` (a page could run old code against new files).

## R11. When the app syncs

**Decision**: The sync runs:

- when the app starts and when it comes to the foreground (`visibilitychange`), as a push then a pull (PWA-07, FR-031);
- when the browser reports the connection back (`online` event);
- 500 ms after the last local change, so a burst of typing is sent as one batch;
- after a failure while the app is open: again after 2, 4, 8 … seconds, at most every 60 seconds, until the server answers.

Only one tab syncs at a time, with the Web Locks API (`navigator.locks`, Safari 15.4 and Chrome 69 and newer). Nothing syncs in the background (NF-05).

**Offline**: the app counts itself as offline when a request fails before reaching the server, or when the server answers `502`, `503` or `504` (edge case "The server cannot be reached"). The first request that succeeds clears it. `navigator.onLine` is used only as a hint to try now.

**Rationale**: SC-007 (changes sent within 10 seconds after the connection returns) and SC-008 (changes shown within 5 seconds of opening the app). Live updates while the app stays open come with real-time in feature 4.

## R12. Session expiry and changing users

**Decision**: A `401` from push or pull stops the sync, keeps the outbox, and sends the user to sign in, as feature 2 does today. After sign-in, `GET /api/me` decides: the same user ID keeps the copy and sends the outbox; another user ID deletes the local database first (FR-035). The outbox is never sent while the user is unknown.

## R13. Drag and drop with a keyboard alternative

**Decision**: `@dnd-kit/core` 6.3 and `@dnd-kit/sortable` 10 (ADR-010, constitution V), with the pointer, touch and keyboard sensors. Dragging starts from a handle, after a short press on touch screens, so scrolling still works. Each task's menu also has "Move up" and "Move down", and dnd-kit's screen reader announcements are given texts in both languages. After a move, a live region says the new place ("Moved to place 3 of 12").

**Alternatives considered**: `@dnd-kit/react` 0.5 (not yet 1.0); React Aria's own drag and drop (good keyboard support, but ADR-010 names dnd-kit, and the menu gives a simpler keyboard path either way).

## R14. List colors

**Decision**: A fixed set of 8 colors, each with a light and a dark variant. The list stores the color's name (`blue`, `green` …), not a value, so the variants can be tuned later without changing data. A new list gets the next color after the one used by the user's newest list (FR-002). The existing contrast test is extended: each variant must have 4.5:1 against the background, for the title, and 3:1 for buttons and the plus button (WCAG 2.1 AA 1.4.3 and 1.4.11). Text on a colored button uses the color that passes 4.5:1.

## R15. The input field above the keyboard

**Decision**: The input field is fixed at the bottom of the list screen. On Android, `interactive-widget=resizes-content` in the viewport tag makes Chrome shrink the page when the keyboard opens. On iPhone, Safari does not shrink the page, so the field follows the `visualViewport` resize and scroll events. The due date shortcut opens a small menu with "Today", "Tomorrow" and "Pick a date" (React Aria `DatePicker` with the user's language).

## R16. Due dates

**Decision**: A due date is stored as `YYYY-MM-DD` text, with no time zone. "Today" and "overdue" use the device's calendar date (FR-012). Sorting by due date puts tasks without a date last, and then sorts by the manual order. Alphabetical sorting uses `Intl.Collator` with the language in use.

## R17. Sharing as text

**Decision**: The list's name, a blank line, and one incomplete task per line, in the order shown. `navigator.share({ text })` where it exists (Safari on iPhone and Chrome on Android). Otherwise `navigator.clipboard.writeText`, and a message that the text was copied (FR-025).

## R18. The "Confirm before deleting" setting

**Decision**: A new column `confirm_delete` on `user`, default true. The app changes it with a `settings.update` change in the outbox, so it works offline, and the pull returns the user's settings each time. `GET /api/me` also returns it (FR-014).

## R19. Testing

**Decision**:

- **Shared (Vitest)**: change and pull schemas, text limits, the per-field merge, sort keys.
- **Server unit and integration (Vitest)**: applying each change type, rejections, idempotency, per-field conflicts, pull paging and the 30-day filter, older completed tasks, the access tests for every new action, and a log scan for list names and task titles.
- **Web (Vitest, `fake-indexeddb` 6, Testing Library, `vitest-axe`)**: the local store and outbox, the sync engine against a fake server (offline, retries, rejections, `401`, another user), and every new page with axe in both themes.
- **End to end (Playwright with Chromium, new `pnpm test:e2e`, run in CI)**: starting offline, changes made offline reaching the server, and two browser contexts changing the same task. Playwright runs on the build and the local server; it needs no new service.
- **By hand**: real phones (quickstart), for the keyboard on iPhone, VoiceOver and TalkBack, and speed on a mid-range phone.

**Rationale**: The service worker and the browser's offline state can only be tested in a real browser. The rest is faster to test without one.
