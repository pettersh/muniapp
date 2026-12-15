---

description: "Task list for feature 6, reminders and push notifications"
---

# Tasks: Reminders and push notifications

**Input**: Design documents from `specs/007-reminders-and-push/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec requires access tests for every actor and a check that no other user learns of a user's reminders (FR-012, FR-013, SC-005), at most one notification per device (FR-017, SC-002), timing within 5 minutes (SC-001), a log scan (FR-034), axe checks (SC-009) and the translation test (SC-010). [quickstart.md](quickstart.md) section 1 lists them.

**Organization**: Tasks are grouped by user story. Phase 2 holds what every story uses: the shared schemas and translations, both tables, the access actions, the push and pull for reminders, the membership and account rules, the push configuration, sending and payloads, and the device's table, store functions and reminder state. US1, US2 and US3 are P1: turning notifications on, setting and getting a reminder, and changing or finishing first. US4 and US5 are P2.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US5 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared schemas, merge rules and translations
- `apps/server/src/`, `apps/server/drizzle/` and `apps/server/tests/{unit,integration,support}/` for the server
- `apps/web/src/`, `apps/web/tests/` and `apps/web/e2e/` for the web app
- `infra/` for the deploy command and its `bats` tests

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Mark the feature as started, add the packages and the icons later phases use.

- [X] T001 [P] Set feature 6's Status to "In progress" in `docs/roadmap.md`, and update the project status paragraph in `AGENTS.md` to say feature 6 is being built.
- [X] T002 [P] Add `web-push` to the dependencies, and `@types/web-push` and `http_ece` to the development dependencies, of `apps/server/package.json` with `pnpm --filter @muni/server add`, so `pnpm-lock.yaml` is updated ([research R7](research.md#r7-sending-web-push-with-a-limit-at-a-time), [R17](research.md#r17-testing-the-push-chain-without-a-phone)). Check their licenses are MIT.
- [X] T003 [P] Add the Fluent UI System Icons `alert` (24 regular) and `alertOff` (24 regular), MIT, to `apps/web/src/components/fluent-icons.ts`, in the same form as the others, and extend `apps/web/tests/fluent-icons.test.ts` so both are checked ([contracts/screens.md](contracts/screens.md#icons)).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Reminders as synced, private data on the server and the device; the push configuration; sending to push services. Nothing is visible yet.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Shared contract

- [X] T004 Change `packages/shared/src/api/sync.ts` ([contracts/sync-api.md](contracts/sync-api.md)):
  - add `reminderSetChange` (`reminder.set`, `taskId` UUID, `remindAt` a non-negative integer, per `data-model.md` `reminder.remind_at`) and `reminderRemoveChange` (`reminder.remove`, `taskId`), both strict, to `syncChange` and `syncChangeTypes`;
  - add `reminderOutcome` and `reminderRow` (`taskId`, `remindAt`, `outcome`, `outcomeAt`, `updatedAt`, `deletedAt`, per [data-model.md](data-model.md#the-pull-reminders), `reminder.outcome`, `reminder.outcome_at`) and their types;
  - add `reminders: z.array(reminderRow).default([])` to `pullResponse`.
- [X] T005 [P] Create `packages/shared/src/api/push.ts` with `pushStatus`, `pushSubscriptionBody`, `pushUnsubscribeBody` and `pushPayload`, exactly as in [contracts/push-api.md](contracts/push-api.md) (`push_subscription.endpoint`, `push_subscription.p256dh`, `push_subscription.auth`, `push_subscription.language` in [data-model.md](data-model.md#push_subscription)). Export the new names, and those of T004, from `packages/shared/src/index.ts`.
- [X] T006 Change `packages/shared/src/lists/merge.ts`: `rowKeyOf` gives `reminder:<taskId>` for both new types, and add `applyReminderChange(row, change, ctx)` as in [contracts/sync-api.md](contracts/sync-api.md#change-types). `reminder.set` makes the row with `outcome` and `outcomeAt` null and `deletedAt` null; `reminder.remove` sets `deletedAt` and `updatedAt` on a row that exists; other changes return the row unchanged.
- [X] T007 [P] Extend `packages/shared/tests/api-schemas.test.ts` and `packages/shared/tests/merge.test.ts` for T004 to T006:
  - `reminder.set` with an integer passes; a negative number, a string, a fraction and an extra `userId` fail;
  - a pull answer without `reminders` reads as `[]`;
  - `pushSubscriptionBody` refuses `http:` endpoints, endpoints over 2,048 characters, wrong key lengths and extra fields;
  - `rowKeyOf` gives `reminder:<id>`;
  - `applyReminderChange` sets, sets again after `sent` (clearing the outcome), and removes.
- [X] T008 [P] Add every text of this feature to `packages/shared/src/i18n/nb.json` and `packages/shared/src/i18n/en.json`, from [contracts/screens.md](contracts/screens.md) and [contracts/push-api.md](contracts/push-api.md#payload):
  - the settings card: heading, the six state texts, both buttons, "Turning on …", the offline reason, "on on N of your devices" (plural), and the three announcements;
  - the task page row in each state ("Remind me", "Remind me at {time}", "Reminder at {time}", "Being sent", "Not sent: this device was offline", "Reminded at {time}", "Missed reminder at {time}"), "Remove reminder", and the message after saving with its two device texts;
  - the picker: "Later today", "Tomorrow", "Next week", "Pick a date and time", "Pick a time later than now", "Cancel", "Save", "Reminder set for {when}", and "{date} at {time}";
  - the chip's name, and the row's screen reader text "Reminder {time}";
  - the notifications: `notification.title`, `notification.listRemoved`, `notification.listDeleted`, `notification.fallback`.

  The translation test in `packages/shared/tests/i18n.test.ts` must pass for both languages (FR-036, SC-010).

### Server: data and access

- [X] T009 Add the migration `apps/server/drizzle/0005_reminders.sql`, and `reminder` and `pushSubscription` in `apps/server/src/db/schema.ts`, with Drizzle's snapshot and journal in `apps/server/drizzle/meta/`:
  - `reminder` with every column in [data-model.md](data-model.md#reminder) (`reminder.user_id` and `reminder.task_id` as the primary key with foreign keys, `reminder.remind_at`, `reminder.outcome`, `reminder.outcome_at`, `reminder.claimed_at`, `reminder.updated_at`, `reminder.deleted_at`, `reminder.version`), the index `reminder_user_version_idx`, and the partial index `reminder_due_idx`;
  - `push_subscription` with every column in [data-model.md](data-model.md#push_subscription) (`push_subscription.id`, `push_subscription.user_id`, `push_subscription.session_id` with `ON DELETE CASCADE`, `push_subscription.endpoint` unique, `push_subscription.p256dh`, `push_subscription.auth`, `push_subscription.language`, `push_subscription.vapid_key`, `push_subscription.created_at`, `push_subscription.updated_at`) and `push_subscription_user_idx`.

  Add `toReminderRow` to `apps/server/src/sync/rows.ts`; it never includes `reminder.claimed_at`.
- [X] T010 [P] Write `apps/server/tests/unit/migration-0005.test.ts`, in the style of `migration-0004.test.ts`: the migration runs on a database at 0004 with data; a second reminder for the same user and task is refused; deleting a session deletes its subscriptions; the due index is used by the sender's query (`EXPLAIN QUERY PLAN`).
- [X] T011 [P] Add `reminder.update` and `push.update` to `userActions` in `apps/server/src/access/policy.ts`, allowed for every signed-in actor and refused without a session ([contracts/access-layer.md](contracts/access-layer.md#new-user-actions)). Extend `apps/server/tests/unit/access/policy.test.ts` for each actor.
- [X] T012 Handle the two change types in `apps/server/src/sync/apply.ts` ([contracts/sync-api.md](contracts/sync-api.md#answers), [research R4](research.md#r4-access-setting-needs-membership-removing-needs-only-the-session)):
  - `actionFor` gives `list.view` for `reminder.set` and `reminder.update` for `reminder.remove`;
  - `reminder.set` refuses a `remindAt` more than 5 years after `ctx.now` as `invalid`, then goes through `withTask(ctx, taskId, "list.view", …)`, then inserts or updates the actor's row as in [data-model.md](data-model.md#writes). It never writes the task. Every rejection is returned without `current`, as for `myDay.add`;
  - `reminder.remove` checks `decide(actor, "reminder.update")`, then sets `deleted_at`, `updated_at` and a version on the actor's row when it exists and is not deleted. Otherwise it changes nothing and takes no version;
  - rename `isMyDayChange` to `isPersonalChange`, true for `myDay.*` and `reminder.*`.

  Extend `apps/server/tests/unit/sync/apply.test.ts` for every row of the answer table.
- [X] T013 Change `apps/server/src/sync/push.ts` to use `isPersonalChange`: an applied `reminder.*` change never adds a list to `touched`, and sets the flag that calls `deps.hub?.notifyUser` ([contracts/sync-api.md](contracts/sync-api.md#live-events)). The log line keeps counting by type and outcome only (FR-034).
- [X] T014 Change `apps/server/src/sync/pull.ts` to read the actor's own `reminder` rows into the page as a fifth kind of entry, sorted and paged by version with the others, as `my_day_item` is ([data-model.md](data-model.md#the-pull-reminders)): a first pull reads rows that are not deleted and are waiting or settled in the last 30 days (`reminder.outcome`, `reminder.outcome_at`); later pulls read rows with `version > since`; always with `user_id = actor`. Extend `apps/server/tests/unit/sync/pull.test.ts`: the first-pull window, paging, never another user's rows, never `claimed_at`.
- [X] T015 Add `endReminders(userId, listId)` and `endAllReminders(userId)` to `VersionedWrites` in `apps/server/src/sharing/versions.ts`, beside `endMyDay` ([research R5](research.md#r5-leaving-a-list-being-removed-deleting-a-list-deleting-the-account), `data-model.md` `reminder.deleted_at`). Call `endReminders` wherever `endMyDay` is called, in `apps/server/src/sharing/members.ts` and `apps/server/src/account/delete.ts`. In `deleteAccount`, also call `endAllReminders` and delete every `push_subscription` row of the user (FR-032).
- [X] T016 Write `apps/server/tests/integration/reminders.test.ts`, using the helpers in `apps/server/tests/support/sync.ts`, `sharing.ts` and `live.ts`:
  - set, set again from a second device (one row), set a time in the past (applied), remove, and set again;
  - the task's `version` and `updated_at` stay the same (FR-012);
  - a push with only `task.*` changes, as an older app sends, and that app's pull leave the user's reminder rows unchanged (spec edge case "a device on an older version of the app");
  - the pull gives the user's rows without `claimed_at`, and never another member's;
  - after a `reminder.set` push, the user's second stream gets `changed` and another member's stream gets nothing (SC-005);
  - removal from the list marks the reminders deleted, and rejoining does not bring them back;
  - account deletion leaves every reminder of the user marked deleted and no subscription of theirs (FR-032).
- [X] T017 [P] Extend `apps/server/tests/integration/sync-access.test.ts` with the reminder columns of the table in [contracts/access-layer.md](contracts/access-layer.md#tests): `reminder.set` and `reminder.remove` for owner, editor, non-member, removed member, administrator and no session.

### Server: push configuration and sending

- [X] T018 Add the VAPID variables to `apps/server/src/config.ts` as in [contracts/deploy-command.md](contracts/deploy-command.md#environment-variables): `config.push` is `configured` with both keys and the subject (default `APP_URL`), or `not_configured` with neither; one key alone, or a key that does not parse as base64url of the right length, throws a `ConfigError` naming the variable, never the value. `main.ts` logs `push is turned off: VAPID keys missing` once when not configured. Update the comments of the three variables in `.env.example` (ADR-026, the subject's default) and leave `VAPID_SUBJECT=` empty. Extend `apps/server/tests/unit/config.test.ts`.
- [X] T019 Add `sessionId` to `SessionInfo` in `apps/server/src/access/actor.ts`, from the session Better Auth returns, and set it to null where the session is `none`. Extend the actor tests in `apps/server/tests/unit/access/` (or `apps/server/tests/unit/app.test.ts`, where the middleware is tested) so a confirmed session carries its ID.
- [X] T020 [P] Create `apps/server/src/push/payload.ts` ([research R8](research.md#r8-the-notifications-content-language-and-privacy), [contracts/push-api.md](contracts/push-api.md#payload)): `reminderPayload(task, listName, language)`, `listRemovedPayload(list, language)` and `listDeletedPayload(list, language)`, each giving a `PushPayload` with the texts from `translations` in `@muni/shared`, and `payloadLanguage(user.language, subscription.language)` (`push_subscription.language`). Write `apps/server/tests/unit/push/payload.test.ts`: each kind in both languages, the tags and URLs, and the language rule (FR-036).
- [X] T021 Create `apps/server/src/push/send.ts` ([research R7](research.md#r7-sending-web-push-with-a-limit-at-a-time), [contracts/push-api.md](contracts/push-api.md#requests-to-the-push-services)):
  - `PushSender` built from `config.push`, with `send(subscriptions, payload, { ttl, urgency })` that sends one request per subscription through `web-push` with the VAPID details, a 10-second timeout, and a pool of at most 10 requests in flight for the whole server;
  - each result is `accepted`, `gone`, `failed` or `rejected` as in the answer table; `gone` subscriptions are returned for deletion;
  - `liveSubscriptionsFor(db, userIds, vapidKey, now)` in `apps/server/src/push/subscriptions.ts` reads the subscriptions whose session exists and has not expired and whose `push_subscription.vapid_key` matches;
  - `vapidKeyFingerprint(publicKey)` gives the first 16 characters of the base64url SHA-256 (`push_subscription.vapid_key`);
  - when `config.push` is `not_configured`, `send` sends nothing and returns no results.

  Nothing in these files logs an endpoint, key or payload (FR-034).
- [X] T022 Create `apps/server/tests/support/fake-push-service.ts` ([research R17](research.md#r17-testing-the-push-chain-without-a-phone)): a local HTTP server whose endpoints answer `201`, `404`, `410`, `429`, `500` or slowly, chosen per endpoint path, recording each request's headers and body, with a helper that makes device keys with `node:crypto` and decrypts a body with `http_ece`. Write `apps/server/tests/unit/push/send.test.ts` against it: the headers `TTL`, `Urgency` and a VAPID `Authorization`; the body decrypts to the payload and does not contain the title in plain text (FR-033); `404` and `410` give `gone`; `429`, `500` and a timeout give `failed`, with no second request; never more than 10 requests in flight.

### Device

- [X] T023 Add Dexie version 4 with the `reminders` table to `apps/web/src/store/db.ts` ([data-model.md](data-model.md#device-dexie-version-4)), keyed by `ReminderRow.taskId`, and add it to `allTables()`. Add `notifications` and `push` to `MetaValues` as in [data-model.md](data-model.md#new-meta-values) (`meta.notifications`, `meta.push`). Extend `apps/web/tests/store-db.test.ts`: a version 3 database opens as version 4 with its rows kept.
- [X] T024 Add `setReminder(taskId, remindAt)` and `removeReminder(taskId)` to `apps/web/src/store/changes.ts`, and let `createTask` take `remindAt` and write `task.create` then `reminder.set` in one transaction ([contracts/local-store.md](contracts/local-store.md#store-functions)). `setReminder` refuses a time that is not in the future.
- [X] T025 Change `apps/web/src/store/pull.ts` for rules 16 to 19 in [contracts/local-store.md](contracts/local-store.md#new-rules): store `page.reminders` with waiting `reminder:<taskId>` changes on top; a rejected `reminder.*` change removes the row, with no message for `forbidden`, `task_deleted` and `list_deleted` (change the message code in `apps/web/src/store/sync.ts` if needed); `removeList` and `loseList` drop the list's tasks' reminders and their waiting changes; trim deleted rows and rows settled more than 30 days ago that have no outbox entry, beside `dropOldMyDay`.
- [X] T026 [P] Extend `apps/web/tests/store-changes.test.ts` and `apps/web/tests/store-pull.test.ts` for T024 and T025: the write and outbox together; a new task with a reminder gives two outbox entries in order; a waiting remove on top of a pulled set; a rejection; a lost list taking its reminders; old rows trimmed while waiting ones stay.
- [X] T027 [P] Create `apps/web/src/reminders/state.ts` with `reminderState(row, waiting, now)` as in [data-model.md](data-model.md#derived-on-the-device), and `apps/web/src/reminders/format.ts` with the row's time (today, within 6 days, later) and the task page's day and time, in the user's language with `Intl.DateTimeFormat` ([contracts/screens.md](contracts/screens.md#task-row)). Write `apps/web/tests/reminder-state.test.ts` for every state and every format case, in both languages.
- [X] T028 Add `useReminder(taskId)` and `useReminderTimes()` to `apps/web/src/store/queries.ts` ([contracts/local-store.md](contracts/local-store.md#queries)). `useReminderTimes` gives the pending reminders whose task is on the device, read once per page.

**Checkpoint**: The server stores, syncs and protects reminders, and can send to push services. The device has the table and store functions. Nothing new is visible and nothing is sent yet, so this can be pushed and deployed on its own.

---

## Phase 3: User Story 1 - Turn notifications on (Priority: P1) 🎯 MVP

**Goal**: The user turns notifications on or off on each device, from a button in Settings, and the app explains every state. The installation's keys are set up through the deploy command.

**Independent Test**: Spec US1. On Android, open Settings without being asked, tap the button, allow, see "on"; deny instead and see the explanation; on an iPhone in Safari, see the home screen text.

### Tests for User Story 1

- [X] T029 [P] [US1] Write `apps/server/tests/integration/push.test.ts` for the routes in [contracts/push-api.md](contracts/push-api.md): `GET /api/push` with and without keys and its device count; `PUT` saves, moves an endpoint from another session and from another user, and answers `409 not_configured` without keys; `DELETE` deletes the user's own and answers `204` for another user's without deleting it; signing out deletes the session's subscriptions; every route answers `401` without a session and refuses a cross-origin request.
- [X] T030 [P] [US1] Write `apps/web/tests/notifications-support.test.ts` with `PushManager`, `Notification`, the service worker registration and `navigator.userAgent` faked: `notificationState` gives each state in [research R12](research.md#r12-turning-notifications-on-and-what-the-device-can-do), including iPadOS reporting itself as a Mac with touch; `turnOn` asks, subscribes, sends `PUT` and sets `meta.notifications` (`data-model.md` `meta.notifications`); `turnOff` unsubscribes and sends `DELETE`; `refreshSubscription` sends `PUT` only when `meta` says on, and subscribes again when the server's key changed. Add a test that reads every file in `apps/web/src/` and fails if `requestPermission` appears outside `apps/web/src/notifications/subscribe.ts` (FR-001, SC-007).
- [X] T031 [P] [US1] Write `apps/web/tests/push-sw.test.ts` as in [contracts/service-worker.md](contracts/service-worker.md#tests).
- [X] T032 [P] [US1] Write `apps/web/tests/notifications-card.test.tsx`: the settings card in each state with its text and button, the button disabled offline with its reason, "Turning on …" while asking, the other devices line, and the announcements (FR-002 to FR-004, FR-006); axe in both themes and languages (SC-009). Extend `apps/web/tests/settings-page.test.tsx`: the card sits between "Lists" and "Sync", and signing out unsubscribes before the sign-out request.
- [X] T033 [P] [US1] Extend `infra/tests/secrets.bats` with the four cases of check 7's optional pair in [contracts/deploy-command.md](contracts/deploy-command.md#check-7-an-optional-pair).

### Implementation for User Story 1

- [X] T034 [US1] Add the routes to `apps/server/src/push/subscriptions.ts` (created in T021), registered as `registerPush` in `apps/server/src/app.ts` ([contracts/push-api.md](contracts/push-api.md), [contracts/access-layer.md](contracts/access-layer.md#checks)): `GET /api/push`, `PUT /api/push/subscription` and `DELETE /api/push/subscription`, each with `protectedRoute` `signedIn` and `decide(actor, "push.update")`, writing through the gate. `PUT` stores the request's `sessionId` (T019), the body's keys and language, and `vapidKeyFingerprint` of the server's key ([data-model.md](data-model.md#writes-1)). Log the outcome only.
- [X] T035 [US1] Create `apps/web/src/push-sw.ts` as in [contracts/service-worker.md](contracts/service-worker.md), with no imports. In `apps/web/vite.config.ts`, build it as a second entry to `dist/push-sw.js` without a hash, add `workbox.importScripts: ["/push-sw.js"]`, keep it out of the precache, and put the two `notification.fallback` texts in with `define` from the translation files.
- [X] T036 [US1] Create `apps/web/src/notifications/support.ts` (`notificationState`) and `apps/web/src/notifications/subscribe.ts` (`turnOn`, `turnOff`, `refreshSubscription`, `refreshPushStatus`), as in [contracts/local-store.md](contracts/local-store.md#notifications-on-this-device). Add `GET`, `PUT` and `DELETE` calls for the push routes beside the other API calls, parsed with the shared schemas.
- [X] T037 [US1] Create `apps/web/src/notifications/navigate.ts`, which listens for `muni:navigate` messages from the service worker and navigates with the router to paths starting with `/`. In `apps/web/src/app.tsx`, mount it, and call `refreshSubscription()` once at start and when the app comes online.
- [X] T038 [US1] Create `apps/web/src/components/notifications-card.tsx` as in [contracts/screens.md](contracts/screens.md#settings-notifications), and add it to `apps/web/src/pages/settings-page.tsx` between "Lists" and "Sync". The button's press handler calls `turnOn()` or `turnOff()`. Change `signOut` in the same page to unsubscribe in the browser before the sign-out request, without waiting for the server.
- [X] T039 [US1] Change `infra/lib/secrets.sh` for check 7's optional pair, and `infra/deploy.sh` to print the push next steps after a deployment without them ([contracts/deploy-command.md](contracts/deploy-command.md#check-7-an-optional-pair)). Add step "7. Turn on notifications" to `docs/deployment.md` with the key command, the two `az keyvault secret set` commands, and the warning about new keys.

**Checkpoint**: Devices can turn notifications on, and the installation's keys are set up. The commit with T039 carries the `Upgrade-Note:` in [contracts/deploy-command.md](contracts/deploy-command.md#release-note). Before it is deployed to the main installation, add the two Key Vault secrets. Deployable: nothing is sent yet, but turning on works.

---

## Phase 4: User Story 2 - Set a reminder and get it (Priority: P1)

**Goal**: The user sets a reminder from the task page or the new-task field, sees it as a bell on the row, and gets a notification at its time on every device with notifications on.

**Independent Test**: Spec US2. With notifications on, set a reminder two minutes ahead, lock the phone; it arrives no earlier than its time and at most 5 minutes after, opens the task, and reaches the user's second device and no other member's.

### Tests for User Story 2

- [X] T040 [P] [US2] Write `apps/server/tests/unit/reminders/sender.test.ts` for `ReminderSender` with an injected clock, an in-memory database and a fake `PushSender` ([research R6](research.md#r6-the-sender-a-timer-in-the-always-running-server-adr-026)): a run with the gate closed does nothing; a due reminder is claimed, sent to its owner's live subscriptions and settled `sent` (`reminder.claimed_at`, `reminder.outcome`, `reminder.outcome_at`); 59 minutes late it is sent with a `TTL` near 60, 61 minutes late it is `missed` without sending (FR-019); a claim older than 10 minutes is settled `sent` and never sent; a reminder set again while being sent stays waiting; the timer fires one second after each whole minute and never overlaps; `notifyUser` is called once per user.
- [X] T041 [P] [US2] Extend `apps/server/tests/integration/reminders.test.ts` with the sender against the fake push service: a reminder reaches each of the owner's two devices once, decrypts to the title and list name, and nothing reaches another member (FR-014, FR-015, SC-005); two senders on one database send each reminder once (FR-017); 600 reminders due in one minute are all sent within 60 seconds with at most 10 in flight; a subscription whose session was signed out or expired gets nothing (FR-030); a device whose endpoint answers `410` has its subscription deleted, and the owner's other device still gets the reminder (FR-031); without VAPID keys, due reminders are settled with no request (FR-037).
- [X] T042 [P] [US2] Write `apps/web/tests/reminder-times.test.ts` for the quick pick times in [research R13](research.md#r13-picking-a-reminder-quick-picks-and-a-date-and-time-dialog): "Later today" at the next whole hour at least 3 hours ahead and left out when the computed time would be after 23:00, "Tomorrow" at 09:00, "Next week" on the next Monday at 09:00 (a week ahead on a Monday), across midnight, a month end and both summer time nights in `Europe/Oslo`.
- [X] T043 [P] [US2] Write `apps/web/tests/reminder-picker.test.tsx` and extend `apps/web/tests/task-page.test.tsx`: the menu with each item's time; the dialog with the calendar and time field, Save disabled for a passed time, keyboard only; choosing sets the reminder and announces it; the task page row in the `none`, `pending`, `due` and `sent` states; the message after saving on a device without notifications, with the button and the device texts (FR-005, FR-008, FR-010); axe on the task page and the open picker (SC-009).
- [X] T044 [P] [US2] Extend `apps/web/tests/list-page.test.tsx`, `apps/web/tests/my-day-page.test.tsx`, `apps/web/tests/important-page.test.tsx` and `apps/web/tests/planned-page.test.tsx`: a task with a pending reminder shows the bell and time on its row, with the screen reader text; a task with a sent reminder shows none (FR-011). Extend the new-task field's tests in `apps/web/tests/list-page.test.tsx`: the "Remind me" chip sets a reminder on the new task, shows the time, and is cleared after adding (FR-009).

### Implementation for User Story 2

- [X] T045 [US2] Create `apps/server/src/reminders/sender.ts` with `ReminderSender` as in [research R6](research.md#r6-the-sender-a-timer-in-the-always-running-server-adr-026) steps 1 to 7, using `VersionedWrites` for each batch, `activeRole` for the membership, `liveSubscriptionsFor`, `reminderPayload` and `PushSender` (T020, T021), and deleting `gone` subscriptions. Log one line per run that did something, with the counts in [research R6](research.md#r6-the-sender-a-timer-in-the-always-running-server-adr-026) only. Start it in `apps/server/src/main.ts` after the server listens, with `backup.gate`, the database, `config.push` and `liveHub`, and stop it in `shutdown`.
- [X] T046 [P] [US2] Create `apps/web/src/reminders/times.ts` with the quick pick times, using `@internationalized/date` and `getLocalTimeZone()`.
- [X] T047 [US2] Create `apps/web/src/components/reminder-picker.tsx` as in [contracts/screens.md](contracts/screens.md#reminder-picker): the menu with the quick picks from T046, and the dialog with `Calendar` and `TimeField`, turning the local date and time into a moment with the earlier of two times and refusing a time that does not exist.
- [X] T048 [US2] Change `apps/web/src/pages/task-page.tsx`: a "Remind me" row between "Add to My Day" and the due date, using `useReminder`, `reminderState` and the picker, as in [contracts/screens.md](contracts/screens.md#task-page-remind-me); after saving on a device whose `notificationState()` is not `on`, show the message with the button that calls `turnOn()` (T036), and the other devices text from `meta.push` (`data-model.md` `meta.push`), refreshed with `refreshPushStatus()` when online. Re-read `now` once a minute and at the reminder's time.
- [X] T049 [US2] Change `apps/web/src/components/task-item.tsx` to take a `remindAt` prop and show the bell and time after the list name and due date, with the screen reader text ([contracts/screens.md](contracts/screens.md#task-row)). Read `useReminderTimes()` once in `apps/web/src/pages/list-page.tsx`, `apps/web/src/components/sortable-tasks.tsx`, `apps/web/src/components/completed-section.tsx`, `apps/web/src/components/smart-task-list.tsx` and `apps/web/src/components/suggestions-sheet.tsx`, and pass it down. Leave `shareText` in `apps/web/src/lists/share-text.ts` taking titles only, so reminders never go into the list as text (FR-012).
- [X] T050 [US2] Change `apps/web/src/components/task-input.tsx`: a "Remind me" chip next to "Set due date" that opens the picker, holds the time, passes `remindAt` to `createTask`, and is cleared after adding ([contracts/screens.md](contracts/screens.md#new-task-field-remind-me-chip)).

**Checkpoint**: Reminders are set and sent. Deployable: the MVP of this feature, with US1.

---

## Phase 5: User Story 3 - Change or remove a reminder, or finish first (Priority: P1)

**Goal**: A changed reminder is sent at its new time only, a removed one never, and none for a task that is done, deleted or no longer the user's.

**Independent Test**: Spec US3. Reminders a few minutes ahead on four tasks: complete one, delete one, move one, remove one; only the moved one arrives, at its new time.

### Tests for User Story 3

- [X] T051 [P] [US3] Extend `apps/server/tests/unit/reminders/sender.test.ts`: completed, task deleted, list deleted and no longer a member each settle `skipped` with no request (FR-016, SC-002); a task completed and then marked incomplete before the time is sent; a reminder whose time passed while its task was completed is not sent after the task is marked incomplete.
- [X] T052 [P] [US3] Extend `apps/server/tests/integration/reminders.test.ts`: a removed member gets no reminder for a task in the list, set before the removal and due after it; a reminder changed from 10:05 to 10:10 is sent at 10:10 only; a removed reminder is never sent; two members' reminders on the same task each reach only their owner (US3 scenario 6).
- [X] T053 [P] [US3] Extend `apps/web/tests/task-page.test.tsx`: changing the time through the picker, removing with the close icon (announced), and the `skipped` and `missed` states ([contracts/screens.md](contracts/screens.md#task-page-remind-me)); a reminder changed on another device shows the new time after a pull.

### Implementation for User Story 3

- [X] T054 [US3] Complete the task page row in `apps/web/src/pages/task-page.tsx` for changing (the row opens the picker with the current time), removing (the close icon calls `removeReminder` and announces it), and the `missed` and `skipped` states, as in [contracts/screens.md](contracts/screens.md#task-page-remind-me). Check `apps/server/src/reminders/sender.ts` against T051 and T052, and fix what fails.

**Checkpoint**: Reminders follow what happens to their tasks.

---

## Phase 6: User Story 4 - Reminders set without a connection (Priority: P2)

**Goal**: Reminders are set, changed and removed offline like any change, reach the server when the connection returns, and the task page says when one did not get there in time.

**Independent Test**: Spec US4. Airplane mode; set, change and remove reminders on three tasks; see them at once and in the sync status; reconnect before their time, and only the expected one arrives; a second device shows the same.

### Tests for User Story 4

- [X] T055 [P] [US4] Extend `apps/web/tests/offline.test.tsx`: with the device offline, setting, changing and removing reminders show at once and count among the changes waiting (FR-025, FR-029); a reminder whose time passes while its `reminder.set` is still waiting shows "Not sent: this device was offline" (FR-028).
- [X] T056 [P] [US4] Write `apps/web/e2e/reminders.spec.ts`, with the browser's push API faked by an init script in `apps/web/e2e/support.ts`:
  - offline: set, change and remove reminders, reload offline, reconnect, and see a second page of the same user follow within 2 seconds (US4, SC-008);
  - with `page.clock`, move past a reminder that is still waiting offline, and see the `waitingToSend` text (FR-028).

### Implementation for User Story 4

- [X] T057 [US4] Show the `waitingToSend` state on the task page in `apps/web/src/pages/task-page.tsx` from `useReminder`'s `waiting` flag. Check that the outbox count in `apps/web/src/store/sync-status.ts` includes `reminder.*` changes, and fix what T055 and T056 find.

**Checkpoint**: Reminders work offline like the rest of Muni.

---

## Phase 7: User Story 5 - Told when a list is taken away (Priority: P2)

**Goal**: A member removed by the owner, and the other members of a list the owner deletes, get a notification.

**Independent Test**: Spec US5. Remove a member with their app closed and see the notification on their devices; delete a shared list and see it on every other member's devices and not the owner's; leave a list and see nothing.

### Tests for User Story 5

- [X] T058 [P] [US5] Write `apps/server/tests/integration/list-notices.test.ts` against the fake push service: removing a member sends `listRemoved` to that member's devices only, with the list's name in their language (FR-020); deleting a shared list through `list.delete` sends `listDeleted` to each other member and not the owner (FR-021); leaving, transferring ownership, joining through a link, and deleting an account send nothing (FR-022, FR-024); a device whose endpoint answers `410` has its subscription deleted (FR-031); a removal that fails sends nothing; the request answers without waiting for the push services.

### Implementation for User Story 5

- [X] T059 [US5] Create `apps/server/src/push/list-notices.ts` with `sendListRemoved` and `sendListDeleted`, using `liveSubscriptionsFor`, the payloads from T020 and `PushSender`, deleting the subscriptions the push services call `gone` through the gate (FR-031), and logging counts only ([research R15](research.md#r15-notifications-when-a-list-is-taken-away-no-02)).
- [X] T060 [US5] Change `apps/server/src/sharing/members.ts`: after the remove transaction commits with outcome `removed`, call `sendListRemoved` for the removed user without awaiting it. Change `apps/server/src/sync/push.ts`: when `list.delete` is applied, read the list's name and its other active members inside the same transaction, and after the loop call `sendListDeleted` for them without awaiting it. Pass the `PushSender` to both through `apps/server/src/app.ts`.

**Checkpoint**: NO-02 is met for the MVP.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: The checks that span every story, then the main installation and real phones.

- [X] T061 [P] Extend `apps/server/tests/integration/logs.test.ts`: after reminder pushes and pulls, a sender run, subscription routes and list notifications, the logs contain no task ID, title, list name, time, endpoint or key (FR-034).
- [X] T062 [P] Extend `apps/web/e2e/reminders.spec.ts` (T056) with: set a reminder with "Tomorrow" and with "Pick a date and time", see it on the task page and as a bell on the row, change it and remove it (US2, US3); add a task with the "Remind me" chip (FR-009); turn notifications on in settings with the fake push API, see the subscription saved, sign out, and see it gone (US1, FR-030).
- [X] T063 [P] Update `apps/web/README.md` and `apps/server/README.md` where they list pages, tables, routes, change types or environment variables.
- [X] T064 Run `pnpm lint && pnpm build && pnpm test`, `pnpm test:integration` and `pnpm test:e2e`, and fix what fails (quickstart section 1). Check that `dist/sw.js` starts with `importScripts("/push-sw.js")` and that `dist/push-sw.js` has no `import`.
- [ ] T065 Walk through section 2 of `specs/007-reminders-and-push/quickstart.md` by hand with a built app, VAPID keys in `.env`, and a screen reader. Check in the browser's developer tools that every new icon control (the reminder row's close icon, the new-task chip, the settings card's button) has a touch target of at least 44 by 44 pixels (UX-14), and that the bell follows UX-15 (FR-035); axe does not check these.
- [ ] T066 Before the deploy that turns notifications on, add the two Key Vault secrets to the main installation ([contracts/deploy-command.md](contracts/deploy-command.md#making-the-keys)). After it, run section 3 of `specs/007-reminders-and-push/quickstart.md`: the deploy log, two of your own devices, privacy with a second user, NO-02, a deployment at a reminder's minute, the Application Insights logs, and the cost after a week.
- [ ] T067 Run section 4 of `specs/007-reminders-and-push/quickstart.md` on an Android phone and an iPhone with Muni on the home screen. Leave a row open if a phone is not available, and say so in `docs/roadmap.md`.
- [ ] T068 [P] Update the status of feature 6 in `docs/roadmap.md` and `AGENTS.md`, and the "Not yet checked" notes, when the feature is deployed and checked.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies; T001, T002 and T003 in parallel.
- **Foundational (Phase 2)**: depends on Setup, and blocks every story. Within it:
  - T004 and T005 before T006, and all three before T007, T012, T020 and T024;
  - T009 before T010, T012, T014, T015 and T021; T011 before T012; T012 before T013 and T016;
  - T014 and T015 before T016; T016 and T017 after the server data tasks;
  - T005 and T008 before T020; T018 before T021; T020 and T021 before T022;
  - T023 before T024 and T025; T024 and T025 before T026; T027 and T028 after T023.
- **User stories (Phases 3 to 7)**: depend on Phase 2.
- **Polish (Phase 8)**: depends on every story it checks. T066 needs the Key Vault secrets before the deploy.

### User Story Dependencies

- **US1 (P1)**: only Phase 2. T019 (session ID) is needed by T034.
- **US2 (P1)**: Phase 2, and T036 from US1: T043 and T048 use `turnOn()`, `notificationState()` and `refreshPushStatus()` for the message after saving. Reminders are sent only to devices that turned notifications on, so US2's end-to-end value needs US1; its server tests use the fake push service and do not.
- **US3 (P1)**: the sender and task page row from US2 (T045, T048).
- **US4 (P2)**: the task page row from US2 (T048).
- **US5 (P2)**: only Phase 2 (sending and payloads). Independent of US1 to US4 on the server; a device needs US1 to show it.

### Within Each User Story

- Tests first, and they fail before the implementation.
- Server routes and the sender before the screens that use them.
- Translations (T008) are in Phase 2, so the translation test passes with every commit.

### Parallel Opportunities

- T001, T002 and T003 together.
- In Phase 2: T005, T007, T008, T010, T011, T017, T020, T026 and T027 once their inputs exist; the server tasks (T009–T022) and the device tasks (T023–T028) side by side.
- US1's server routes (T034) and the deploy check (T039) beside its web tasks (T035–T038).
- After Phase 2: US5 (T058–T060) beside US1 and US2, since it touches only server files other stories do not (apart from `apps/server/src/sync/push.ts` and `apps/server/src/app.ts`, which T013 and T034 also change: merge with care).

---

## Parallel Example: Phase 2

```bash
# Server and device side by side, once T004 to T006 are done:
Task: "T009 Migration 0005 and schema in apps/server/drizzle/ and apps/server/src/db/schema.ts"
Task: "T011 reminder.update and push.update in apps/server/src/access/policy.ts"
Task: "T018 VAPID configuration in apps/server/src/config.ts"
Task: "T020 Payloads in apps/server/src/push/payload.ts"
Task: "T023 Dexie version 4 in apps/web/src/store/db.ts"
Task: "T027 reminderState and formats in apps/web/src/reminders/"
```

## Parallel Example: User Story 1

```bash
Task: "T029 Push route tests in apps/server/tests/integration/push.test.ts"
Task: "T030 Notification support tests in apps/web/tests/notifications-support.test.ts"
Task: "T031 Service worker tests in apps/web/tests/push-sw.test.ts"
Task: "T032 Settings card tests in apps/web/tests/notifications-card.test.tsx"
Task: "T033 Check 7 bats tests in infra/tests/secrets.bats"
```

---

## Implementation Strategy

### MVP First (User Stories 1 to 3)

1. Phase 1 and Phase 2. **Validate**: the server tests, including that another member gets no event and the fake push service decrypts a payload. Deploy: nothing visible changes.
2. US1: turn notifications on. **Validate**: settings on a phone, and the deploy check. Add the Key Vault secrets, then deploy.
3. US2 and US3: set, get, change and finish first. **Validate**: a real reminder on a phone.
4. Deploy: reminders work end to end.

### Incremental Delivery

1. Setup and Foundational, then deploy.
2. US1, then add the Key Vault secrets and deploy (with the `Upgrade-Note:`).
3. US2 and US3, then deploy: the MVP of reminders.
4. US4: the offline checks.
5. US5, then deploy: NO-02.
6. Polish: the main installation and phones.

Every push to `main` that changes what runs is deployed and released (AGENTS.md), so each step must pass every check before it is pushed. Only the commit with T039 needs an `Upgrade-Note:`; the migration runs at start.

---

## Notes

- [P] tasks touch different files and do not depend on unfinished tasks.
- Reminders and subscriptions are only ever read or written for their own user, and a `reminder.*` change never notifies a list ([contracts/access-layer.md](contracts/access-layer.md)).
- The task row is never written by a reminder change (FR-012).
- A reminder is claimed in the database before it is sent, and never sent twice to a device (FR-017).
- Only `apps/web/src/notifications/subscribe.ts` calls `Notification.requestPermission()` (FR-001).
- No task ID, title, list name, time, endpoint or key in logs (ADR-014).
