# Research: Reminders and push notifications

Decisions for feature 6, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). The decisions build on feature 3's sync ([003 research](../003-lists-and-tasks-offline/research.md)), feature 4's live updates and membership rules ([004 research](../004-sharing-and-real-time/research.md)), and feature 5's personal rows ([006 research](../006-my-day/research.md)).

The spec has no open questions. Its clarifications of 2026-12-15 settle NO-02 (joining by link sends nothing), how reminders are checked (a timer in the always-running server, [ADR-026](../../docs/adr/0026-reminders-checked-by-the-always-running-server.md)), and late reminders (sent if at most 1 hour late, otherwise missed). The questions below are how to build it.

## R1. A reminder: one row per user and task, like a My Day entry

**Decision**: The server keeps a table `reminder` with one row per user and task, keyed by `(user_id, task_id)` ([data-model.md](data-model.md#reminder)). The row holds:

- `remind_at`: the moment, in milliseconds since 1970 (UTC);
- `outcome` and `outcome_at`: what happened when the time came (`sent`, `missed` or `skipped`), or null while it waits;
- `claimed_at`: set by the sender just before it sends; never sent to the device;
- `updated_at`, `deleted_at` and `version`, as for every synced row (ADR-011).

Setting a reminder writes `remind_at`, clears `outcome`, `outcome_at`, `claimed_at` and `deleted_at`, and inserts the row if there is none. Removing it sets `deleted_at`.

**Rationale**:

- **"One reminder per user and task"** (FR-007) follows from the key, and two devices that set the same task's reminder offline write the same row: the last to reach the server wins (FR-027, CO-02).
- **Personal by construction** (FR-012): the row has the user in its key and is read only for that user, as `my_day_item` is (feature 5 R3).
- **One row is reused**, so a task whose reminder is set many times does not pile up rows.
- **`outcome` instead of only `sent_at`**: the task page must show whether the reminder was sent, missed (more than 1 hour late, FR-019) or not sent because the task was done or gone (FR-016). One field with three values says it, and `sent_at` alone cannot tell the last two apart.

**Alternatives considered**:

- **Section 10's Reminder as written** (`id, task_id, user_id, remind_at, sent_at`): a UUID per reminder lets two offline devices make two reminders for one task, and the merge would have to drop one. Section 10 is updated with this plan, as feature 5 did for MyDayItem.
- **A field on the task**: tasks are shared, so a reminder there would be every member's reminder (AC-04).
- **Several reminders per task**: Microsoft To Do has one; the spec has one.

## R2. Two new change types in the existing push

**Decision**: Reminder changes go through `POST /api/sync/push` and the outbox like every other change ([contracts/sync-api.md](contracts/sync-api.md)):

- `reminder.set { taskId, remindAt }`: `remindAt` is an integer in milliseconds, at most 5 years ahead of the server's clock;
- `reminder.remove { taskId }`.

The row key is `reminder:<taskId>`. The server rejects `reminder.set` for a task that does not exist (`not_found`), is deleted (`task_deleted`), is in a deleted list (`list_deleted`), or is in a list the user is not a member of (`forbidden`). `reminder.remove` always applies to the user's own row, and does nothing when there is none.

The server does **not** reject a `remindAt` in the past. A reminder set offline at 16:50 for 17:00 that reaches the server at 17:20 must still be sent (spec User Story 4, FR-019). The sender decides: at most 1 hour late, it is sent; later, it is marked missed. The screens never let the user pick a time that has passed (FR-008).

**Rationale**:

- **Offline for free** (FR-025, FR-029): the outbox, retries, rejections, the sync status count and the warning at sign-out already handle every change type. This is the answer to the roadmap's open question for feature 6.
- **One merge rule**: `applyReminderChange` in `packages/shared` is used by the device when it writes and when it puts waiting changes on top of a pull, as `applyMyDayChange` is.
- **Setting a reminder never writes the task** (FR-012), so the task's `version` and `updated_at` stay, and the other members' pulls are unchanged.

**Alternatives considered**:

- **A separate endpoint for reminders**: its own queue, retries and offline story on the device.
- **Rejecting a time in the past**: a reminder set offline just before its time would be lost on the way, which is the case FR-019 keeps.

## R3. Private, in the pull and on the live stream

**Decision**: As for My Day (feature 5 R3):

- **Pull**: a new array `reminders` with only the requesting user's rows, read by `user_id = actor`. A first pull sends rows that are not deleted, and either wait (`outcome` null) or were settled in the last 30 days, so the task page can show a recent past reminder. Later pulls send every row with `version > since`.
- **Live**: a push with an applied `reminder.*` change calls `hub.notifyUser(actor.userId, version)` and never adds the task's list to the touched lists. The sender's writes call `notifyUser` for each user whose reminders it settled, so an open device moves the bell to "Reminded at …" without waiting for the next sync.
- `isMyDayChange` in `apply.ts` becomes `isPersonalChange`, true for `myDay.*` and `reminder.*`.

**Rationale**: FR-012, FR-013 and SC-005. The only paths to another user would be a shared row or a live event; neither is written.

## R4. Access: setting needs membership, removing needs only the session

**Decision**:

- `reminder.set` is checked with `withTask(ctx, taskId, "list.view", …)`: the task's list is read from the database, the actor must be a member, and `decide(actor, "list.view")` must allow. A non-member gets `forbidden` without `current`.
- `reminder.remove` is checked with a new user action, `reminder.update`, which every signed-in user has. The write is limited to `user_id = actor`.
- The push subscription routes ([R9](#r9-push-subscriptions-tied-to-the-session)) are `signedIn`, and touch only the actor's own rows.

**Rationale**: the same as feature 5 R4. A user must not learn whether a task ID exists in someone else's list. A waiting removal must not get stuck in the outbox after the user lost access, and it touches only their own row.

## R5. Leaving a list, being removed, deleting a list, deleting the account

**Decision**:

- **A membership ends** (removed, left, or the account's memberships): in the same transaction and version, the user's reminders on that list's tasks are marked deleted. `VersionedWrites.endReminders(userId, listId)` sits beside `endMyDay`, and every caller of `endMyDay` calls both. If the user joins again, the reminders do not come back (spec edge case).
- **The account is deleted** (FR-032): every remaining reminder of the user is marked deleted (`endAllReminders`), and every push subscription of the user is deleted for good, since it is personal data the server no longer needs. Deleting the sessions already deletes the subscriptions ([R9](#r9-push-subscriptions-tied-to-the-session)); the explicit delete covers a subscription whose session row is somehow gone.
- **A task or list is deleted, or a task is completed**: the reminder stays. When its time comes, the sender settles it as `skipped` without sending (FR-016). A task marked incomplete again before the time is sent as set (spec User Story 3, scenario 3).
- **On the device**: when a list goes from the device (feature 4 rule 10), its tasks' reminders and their waiting changes go too (rule 18).

**Rationale**: FR-016, FR-032 and the spec's edge cases. Checking task, list and membership at send time is the rule that cannot miss: whatever happened before the time, the sender reads the state at the time.

## R6. The sender: a timer in the always-running server (ADR-026)

**Decision**: A `ReminderSender` in `apps/server/src/reminders/sender.ts`, started in `main.ts` after the server listens, and stopped on shutdown:

- **When**: a timer set to one second after each whole minute, so a reminder for 10:00 is sent at about 10:00:01. The timer is re-armed after each run, never overlapping: a run that takes longer than a minute delays the next.
- **Only with the lease**: each run starts with `gate.isOpen()`. An instance without the writer lease, or one that is draining, does nothing (ADR-022). A new instance that takes the lease picks up what fell due in the gap on its first run (FR-017, FR-019).
- **One run**:
  1. **Settle stale claims**: rows with `claimed_at` older than 10 minutes and no outcome are settled as `sent`. Sending had begun, so sending again could deliver twice (FR-017).
  2. **Select** due rows: `outcome IS NULL AND deleted_at IS NULL AND claimed_at IS NULL AND remind_at <= now`, oldest first, at most 200, through a partial index.
  3. **Decide and claim**, in one transaction through the write gate, with one version for the batch (`VersionedWrites`): for each row, read the task, its list and the user's membership. Gone, completed, or no longer a member → `skipped`. More than 1 hour late → `missed`. Otherwise set `claimed_at`.
  4. **Send** the claimed reminders to each of their users' devices ([R7](#r7-sending-web-push-with-a-limit-at-a-time)).
  5. **Record**, in one transaction, `outcome = sent`, `outcome_at = now` for every row this run claimed, whatever each device answered, and delete the subscriptions the push services called gone (FR-031). The update matches the row's `claimed_at` to the run's claim time, so a reminder the user set again while it was being sent, which cleared the claim, stays waiting for its new time.
  6. **Tell** the users' open devices with `notifyUser` (R3).
  7. Repeat from step 2 while rows are due, up to 50 seconds in one run.
- **Logging**: one line per run that did something, with counts only: due, sent, missed, skipped, devices tried, accepted, gone, failed, and the largest lateness in seconds (FR-034).

**Rationale**:

- **At most once per device** (FR-017): a reminder is claimed in the database before any request leaves, and a claimed row is never selected again. A crash between claim and record loses at most that batch's "sent" mark, which step 1 settles; it never sends twice.
- **Within 5 minutes** (FR-014, SC-001): a run every minute plus a batch that takes seconds. A deployment's gap is under a minute (feature 1, SC-006).
- **The database is the queue**: nothing in memory has to survive a restart, a deployment or a lease handover.
- **The write gate holds**: every write goes through `gate.run`, like every other writer. A draining instance's writes fail, and its claims are settled by the next instance.

**Alternatives considered**:

- **A timer that sleeps until the next reminder**: every set, change and removal from every device must reset it, and a missed reset is a missed reminder (ADR-026).
- **Retrying a device that failed**: a timeout does not tell whether the push service delivered, so a retry can deliver twice. One attempt per device, logged when it fails.
- **Recording each device's result**: a table of deliveries adds rows for every reminder and device and is needed by no requirement. The counts go to the log.

## R7. Sending web push, with a limit at a time

**Decision**: The server sends with the `web-push` package (MPL-2.0, used unmodified), which the constitution's technology table names. It signs each request with the installation's VAPID keys ([R10](#r10-the-vapid-keys-key-vault-and-the-deploy-command)) and encrypts the payload for the device (RFC 8291, `aes128gcm`).

- **A limit at a time**: at most 10 requests in flight, from a small pool in `apps/server/src/push/send.ts`, so a burst at 09:00 neither opens hundreds of connections nor hits a push service's rate limit. Each request times out after 10 seconds.
- **Lifetime** (`TTL`): for a reminder, 3,600 seconds minus how late it already is, at least 60; for a list notification, 3,600. A phone that is offline longer does not get it later (FR-019).
- **Urgency**: `high` for reminders, `normal` for list notifications, so a phone in battery saving wakes for a reminder.
- **Answers**: `201` is accepted. `404` and `410` mean the device is gone: its subscription is deleted (FR-031). `429`, `5xx`, a timeout or a network error are failures, counted in the log and not retried (R6). Any other `4xx` is counted as rejected.
- **Expected load**: under 20 users with a few devices each (section 12 of the requirements). A burst of 600 notifications at 09:00 takes 10–20 seconds with 10 in flight; 1,000 users would still fit within the 5 minutes.

**Rationale**: the burst and rate limits are the only scaling risk at Muni's size (feature 6 spec, edge cases). Sending is network-bound, so the event loop stays free for users.

**Alternatives considered**:

- **Writing the protocol by hand** (VAPID JWT and RFC 8291 encryption with `node:crypto`): about 200 lines of security-sensitive code that `web-push` already has, with tests.
- **A queue service**: the constitution forbids a new service (VII), and the database already is the queue.

## R8. The notification's content, language and privacy

**Decision**: The payload is JSON, encrypted for the device ([contracts/push-api.md](contracts/push-api.md#payload)):

| Kind | Title | Body | Opens |
| --- | --- | --- | --- |
| `reminder` | The task's title, as it is when sent | The list's name | `/lists/:listId/tasks/:taskId` |
| `listRemoved` | "Muni" | "You no longer have access to «name»" | `/` |
| `listDeleted` | "Muni" | "«name» was deleted by its owner" | `/` |

- **Language** (FR-036): the user's chosen language (`user.language`), and when it is empty, the language the device had when it turned notifications on (stored on the subscription). The texts come from `packages/shared/src/i18n/{nb,en}.json`, so the server and the app use the same files (NF-18).
- **Tag**: `reminder:<taskId>`, `list:<listId>`, so a second notification about the same thing replaces the first on the phone instead of stacking.
- **Privacy** (FR-033, FR-034): the payload is encrypted with the device's own keys, so the push services see only the length. The server never logs the payload, the endpoint, the keys, the task ID or the time. The endpoint is a secret address that lets anyone with it and the VAPID private key send to the device, so it is treated like a session token.

**Rationale**: the spec asks for the title and list name (FR-015), and the reminder must make sense on a locked screen without opening the app.

**Alternatives considered**: a payload with only the task ID, which the device fills in from its copy. The service worker would have to read IndexedDB before showing anything, and Safari limits how long a push event may run before it must show a notification. The title also arrives when the copy is old.

## R9. Push subscriptions, tied to the session

**Decision**: A table `push_subscription`, never synced ([data-model.md](data-model.md#push_subscription)), with:

- `endpoint` (unique), `p256dh` and `auth`, as the browser gives them;
- `user_id`, and `session_id` with a foreign key to `session` that deletes the subscription with the session (`ON DELETE CASCADE`; foreign keys are on, `db/client.ts`);
- `language`, the device's language when it subscribed;
- `vapid_key`: the first 16 characters of a SHA-256 of the public key the device subscribed with;
- `created_at` and `updated_at`.

Three routes, all `signedIn` ([contracts/push-api.md](contracts/push-api.md)):

- `GET /api/push`: the public key (or null when the server has none, FR-037), and how many of the user's devices have notifications on (FR-005);
- `PUT /api/push/subscription`: saves this device's subscription for the current session. An endpoint already saved, for this user or another, is moved to this session and user;
- `DELETE /api/push/subscription`: removes this device's subscription, by endpoint, only if it is the user's own.

The sender uses only subscriptions whose session has not expired and whose `vapid_key` matches the server's key.

On the device ([contracts/local-store.md](contracts/local-store.md#notifications-on-this-device)):

- turning notifications on asks for permission, subscribes, sends `PUT`, and stores `notifications: "on"` in the device's `meta`;
- turning them off unsubscribes, sends `DELETE`, and stores `"off"`;
- at each start, when `meta` says on and permission is still granted, the app sends `PUT` again with the current subscription. This refreshes changed keys, and ties it to the current session;
- signing out unsubscribes in the browser before the sign-out request, and the cascade removes the row when the session goes.

**Rationale**:

- **FR-030 without extra code**: signing out deletes the session; the cascade deletes the subscription. Signing out everywhere, an expired session and a deleted account do the same. A device that was offline when it signed out is covered as well, because the server deletes the session when it receives the request.
- **Another user on the same device** (FR-030): the browser's subscription belongs to the origin, not the user. The `meta` flag is in the device's database, which is deleted when another user signs in (feature 3 rule 7), so the new user's app never re-sends it. They must turn notifications on themselves, and `PUT` then moves the endpoint to them.
- **A changed VAPID key** (an operator replaced it): subscriptions made with the old key are skipped, and each device with notifications on subscribes again with the new key at its next start.

**Alternatives considered**:

- **Subscriptions tied only to the user**: a signed-out device would keep getting the user's reminders until someone deleted the row by hand.
- **Syncing subscriptions to the device**: they are per device, and no other device needs them.

## R10. The VAPID keys, Key Vault, and the deploy command

**Decision**:

- **Configuration** (FR-037, ADR-015): `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, both or neither, and `VAPID_SUBJECT`, which defaults to `APP_URL`. With neither key, the server runs with push turned off: `GET /api/push` gives `publicKey: null`, the settings page says notifications are not set up on this server, and the sender still settles due reminders, as `sent` with no device to send to. With only one, the server refuses to start and names the missing variable, never a value. `.env.example` already has the three; its comments are updated.
- **In Azure**: two Key Vault secrets, `VAPID-PUBLIC-KEY` and `VAPID-PRIVATE-KEY`. The deploy command's check 7 learns an **optional pair**: both present → referenced; both absent → deployed with push turned off and the next steps printed; only one → the deployment stops, naming the missing one. The template already maps any referenced secret name to an environment variable (`signInSecrets` in `container-app.bicep`), so Bicep does not change. The parameter keeps its name.
- **Making the keys**: `pnpm --filter @muni/server exec web-push generate-vapid-keys`, written up in [docs/deployment.md](../../docs/deployment.md) as step 7, "Turn on notifications", with the two `az keyvault secret set` commands.
- **The subject is the app's address**, never an email address, so no personal data goes to the push services. Apple requires a `mailto:` or `https:` subject; `APP_URL` is `https:` in Azure.
- **Upgrade note**: the commit that adds the deploy check carries an `Upgrade-Note:` saying that notifications stay off until the two secrets are set and the deploy command is run again. The update itself works without them.

**Rationale**: the keys are a secret like the sign-in secrets, and follow their path. An installation that has not set them must keep running (FR-037), as one without sign-in secrets does.

**Alternatives considered**:

- **The server makes its own keys and keeps them in the database**: no operator step, but a secret in the database and its backups, against ADR-015's rule that secrets come from configuration.
- **Required secrets**: every existing installation's next deployment would stop until the operator made keys.

## R11. The service worker: push and notification click

**Decision**: Keep Workbox's generated service worker (feature 3 R10) and add a small script to it with `workbox.importScripts: ["/push-sw.js"]`. The script is `apps/web/src/push-sw.ts`, built by Vite as its own entry to `dist/push-sw.js` without a hash. It handles three events ([contracts/service-worker.md](contracts/service-worker.md)):

- **`push`**: reads the payload and shows a notification with its title, body, tag, the app's icon and `data.url`. It always shows a notification, even for an empty or unreadable payload ("Muni" and a short text). Safari takes away the subscription of a site that receives a push without showing one.
- **`notificationclick`**: closes the notification. If a window of the app is open, it focuses that window and tells it to go to `data.url` through `postMessage`, and the app's router navigates. Otherwise, it opens a new window at `data.url`.
- **`pushsubscriptionchange`** (Firefox, some Chrome versions): subscribes again with the same key and sends `PUT /api/push/subscription`. The cookie goes with the request, and the server ties the subscription to the session as usual.

**Rationale**:

- **No change to how the app starts offline**: the precache, the navigation fallback and the update rule stay as feature 3 built them and tested them.
- **TypeScript and tests** for the push code, with a fake service worker scope in Vitest.

**Alternatives considered**:

- **`injectManifest` with a hand-written service worker**: the whole worker, its precache and its routes would be rewritten for three event handlers, with a risk to offline start.
- **A plain JavaScript file in `public/`**: no types and no build checks.

## R12. Turning notifications on, and what the device can do

**Decision**: `apps/web/src/notifications/support.ts` works out the device's state, in this order ([contracts/screens.md](contracts/screens.md#settings-notifications)):

| State | When | Shown |
| --- | --- | --- |
| `notConfigured` | `GET /api/push` gave no public key | "Notifications are not set up on this server" |
| `needsHomeScreen` | an iPhone or iPad (including iPadOS, which reports itself as a Mac with touch) without `PushManager`, or not running as an installed app | how to add Muni to the home screen, no button (FR-004) |
| `unsupported` | no service worker, `PushManager` or `Notification` | "This browser cannot show notifications" |
| `blocked` | `Notification.permission === "denied"` | how to allow them in the phone's or browser's settings, no button (FR-003) |
| `off` | otherwise, and not on | "Turn on notifications" |
| `on` | permission granted, a subscription, and `meta` says on | "Turn off notifications on this device" |

- **Asking** (FR-001, PWA-06): `Notification.requestPermission()` is called only in the button's press handler, the user gesture Safari requires. Nothing else calls it. A test fails if any other module calls it.
- **Online only** (FR-006): the button is disabled offline, with the reason next to it.
- **The other devices** (FR-005): `GET /api/push` gives the user's number of devices with notifications on. The answer is kept in `meta`, so the task page can say "Your other device shows reminders" offline, from the last answer.

**Rationale**: each state has one clear text and at most one action, and the user is never asked by surprise.

## R13. Picking a reminder: quick picks and a date-and-time dialog

**Decision**: A `ReminderPicker` component, used on the task page and as a chip in the new-task field ([contracts/screens.md](contracts/screens.md#reminder-picker)):

- **A menu** (React Aria `Menu` in a `Popover`) with:
  - "Later today (13:00)": the next whole hour at least 3 hours ahead; left out when that is after 23:00;
  - "Tomorrow (Wed 09:00)";
  - "Next week (Mon 09:00)": the next Monday, a week ahead when today is Monday;
  - "Pick a date and time".
- **The dialog** for "Pick a date and time": React Aria's `Calendar` and `TimeField`, which are typed into or stepped with the arrow keys, never dragged (FR-035). Save is disabled for a time that has passed.
- **Local time**: the chosen date and time are turned into a moment with `@internationalized/date` in the device's time zone (`getLocalTimeZone()`). A time that does not exist on the night summer time starts is refused by the field, and a time that happens twice when it ends gets the first (spec edge cases).
- **The times in the labels** come from `Intl.DateTimeFormat` in the user's language.
- **Quick pick times** are pure functions in `apps/web/src/reminders/times.ts`, tested across midnight, Mondays, month ends and the two summer time nights.

**Rationale**: To Do's quick picks (spec Assumptions), with a fully keyboard and screen reader usable dialog. No new package: `@internationalized/date` and React Aria are already used by the due date picker.

## R14. What the device shows

**Decision**: A reminder's display state is worked out on the device from the row and the outbox, by the pure function `reminderState(row, waiting, now)` in `apps/web/src/reminders/state.ts`:

| State | When | Task page | Task row |
| --- | --- | --- | --- |
| `pending` | not deleted, no outcome, time in the future | Bell, "Remind me at 10:00", date below; change or remove | Bell and "10:00" (or "Tue 10:00", or the date) |
| `waitingToSend` | a waiting `reminder.set` in the outbox, and the time has passed | "Not sent: this device was offline" (FR-028) | Nothing |
| `due` | no outcome, time passed, nothing waiting | "Reminder at 10:00" (being sent) | Nothing |
| `sent` | `outcome = sent` | "Reminded at 10:00" | Nothing |
| `missed` | `outcome = missed` | "Missed reminder at 10:00" (FR-019) | Nothing |
| `skipped` | `outcome = skipped` | Nothing; the task was done or gone at the time | Nothing |
| none | no row, or deleted | "Remind me" | Nothing |

The rows' bell reads the user's pending reminders once per page, as a map from task ID to time (`useReminderTimes()`), as feature 5 does for the sun mark. A list of 200 tasks makes one query, not 200 (feature 5 R6).

**Rationale**: the spec's task page and row texts (FR-010, FR-011, FR-019, FR-028) in one tested function.

## R15. Notifications when a list is taken away (NO-02)

**Decision**: `apps/server/src/push/list-notices.ts` sends the two list notifications after the transaction that caused them has committed:

- **Removed** (FR-020): the members route that removes a member sends `listRemoved` to the removed user.
- **Deleted** (FR-021): when a push applies `list.delete`, the handler reads, in the same transaction, the list's name and its other active members, and after the commit sends `listDeleted` to each. The owner who deleted it gets none.
- **Nothing** for leaving, transferring ownership, or the list handed over or deleted when an account is deleted (FR-022). An owner who deletes their account deletes only lists with no other members, so nobody is left to tell.
- **Joining** sends nothing (FR-024).

The notifications go through the same pool as reminders (R7), and are sent without waiting for the answer to the request: the owner's request returns at once.

**Rationale**: the notification is about a change that has happened, so it is sent only once that change is committed. A request that fails sends nothing.

## R16. Old app versions and the device's database

**Decision**:

- **Dexie version 4** adds the table `reminders`, keyed by `taskId`. The next pull fills it, so no upgrade function is needed.
- **The pull schema**: `reminders` is a new array with `default([])`. An older app ignores it.
- **The push schema**: an older server rejects a `reminder.*` change as `invalid`, and the device drops it with feature 3's rejection message. This only happens during a rollback.
- **An older app** never sends a `reminder.*` change, and nothing it does removes a reminder (spec edge case).

**Rationale**: devices on the old and new version must work side by side, as in feature 5 R10.

## R17. Testing the push chain without a phone

**Decision**:

- **Server**: a fake push service in the integration tests (`apps/server/tests/support/fake-push-service.ts`): a local HTTP server that answers like a real one (`201`, `404`, `410`, `429`, slow), and records each request's headers (`TTL`, `Urgency`, `Authorization: vapid …`) and body. The test makes its own device keys with `node:crypto`, and decrypts the body with `http_ece` (a development dependency, the library `web-push` itself uses), to prove the content arrives and is unreadable without the keys (FR-033). The sender's clock is injected, so tests move it.
- **Service worker**: unit tests of `push-sw.ts` with a fake `self`, `registration.showNotification` and `clients`.
- **Web**: `PushManager`, `Notification` and the service worker registration are faked in the component tests, for every state in R12.
- **End to end**: Playwright in Chromium for the reminder screens and offline reminders, with the browser's push API faked by an init script: a headless browser cannot reach a real push service.
- **By hand**: real notifications on an Android phone and an iPhone on the main installation ([quickstart.md](quickstart.md)).

**Rationale**: everything except the last hop to the phone runs in CI. The last hop is the push services' and the phones', and is checked by hand.
