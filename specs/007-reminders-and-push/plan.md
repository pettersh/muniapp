# Implementation Plan: Reminders and push notifications

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/007-reminders-and-push/spec.md`

## Summary

Let a user set a personal reminder on any task, and send it as web push to every device where they turned notifications on, at most 5 minutes late. Tell a user when the owner removes them from a list or deletes it.

- **Reminders** ([R1](research.md#r1-a-reminder-one-row-per-user-and-task-like-a-my-day-entry), [data-model.md](data-model.md#reminder)):
  - a new table, `reminder`, with one row per user and task, like `my_day_item`;
  - it holds the moment, and what happened when it came: sent, missed (more than 1 hour late) or skipped (the task was done or gone).
- **Sync** ([R2](research.md#r2-two-new-change-types-in-the-existing-push), [R3](research.md#r3-private-in-the-pull-and-on-the-live-stream), [contracts/sync-api.md](contracts/sync-api.md)):
  - two change types, `reminder.set` and `reminder.remove`, through feature 3's push and outbox, so reminders are set offline like any change. This answers the roadmap's open question for feature 6;
  - the pull gains the user's own rows;
  - live events go only to the user's own streams, as for My Day.
- **The sender** ([R6](research.md#r6-the-sender-a-timer-in-the-always-running-server-adr-026), ADR-026):
  - a timer in the server, one second after every whole minute, only on the instance holding the writer lease;
  - it claims each due reminder in the database before sending, so a reminder reaches each device at most once, also across restarts and deployments;
  - it checks the task, the list and the membership at the time, and sends reminders at most 1 hour late.
- **Sending** ([R7](research.md#r7-sending-web-push-with-a-limit-at-a-time), [R8](research.md#r8-the-notifications-content-language-and-privacy), [contracts/push-api.md](contracts/push-api.md)):
  - web push with the `web-push` package, at most 10 requests in flight, and a lifetime of at most 1 hour;
  - the payload holds the task's title and list name, encrypted for the device;
  - gone devices are deleted.
- **Devices** ([R9](research.md#r9-push-subscriptions-tied-to-the-session), [R12](research.md#r12-turning-notifications-on-and-what-the-device-can-do)):
  - a table, `push_subscription`, tied to the session, so signing out ends a device's notifications by itself;
  - the app asks for permission only from the settings button, and explains each state: not set up, needs the home screen (iPhone), unsupported, blocked, off, on.
- **Service worker** ([R11](research.md#r11-the-service-worker-push-and-notification-click), [contracts/service-worker.md](contracts/service-worker.md)): a small script imported into Workbox's generated worker shows each push, and opens the task when the notification is tapped.
- **Screens** ([R13](research.md#r13-picking-a-reminder-quick-picks-and-a-date-and-time-dialog), [R14](research.md#r14-what-the-device-shows), [contracts/screens.md](contracts/screens.md)): "Remind me" on the task page with To Do's quick picks and a date-and-time dialog; a chip in the new-task field; a bell and time on task rows; a "Notifications" card in settings.
- **NO-02** ([R15](research.md#r15-notifications-when-a-list-is-taken-away-no-02)): a notification to a removed member, and to the other members of a deleted list, sent after the change commits.
- **Keys** ([R10](research.md#r10-the-vapid-keys-key-vault-and-the-deploy-command), [contracts/deploy-command.md](contracts/deploy-command.md)): two Key Vault secrets, an optional pair in the deploy command's check 7. Without them, the installation runs with notifications off.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`)

**Primary Dependencies**:

- **New, server**: `web-push` (MPL-2.0, used unmodified, which an MIT project may do) for VAPID signing and payload encryption, named in the constitution's technology table. `@types/web-push` and `http_ece` (MIT, the library `web-push` uses) as development dependencies, the latter to decrypt payloads in tests.
- **No new web package**: the Push API, Notifications API and service worker messages are browser APIs. The date-and-time dialog uses React Aria's `Calendar` and `TimeField` and `@internationalized/date`, already used by the due date picker.
- **The bell icons**: `alert` and `alertOff` added to `fluent-icons.ts` from Fluent UI System Icons (MIT).
- **Existing**: Hono, better-sqlite3, Drizzle, Zod, pino, OpenTelemetry, Better Auth, React 19, React Router 7, React Aria Components, i18next, Dexie 4, vite-plugin-pwa with Workbox.

**Storage**:

- **Server**: SQLite, migration `0005_reminders.sql`, which adds `reminder` and `push_subscription` with their indexes. All writes go through the write gate (ADR-022).
- **Device**: Dexie version 4 adds `reminders`; two new `meta` values.
- **Configuration**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, already in `.env.example`; in Azure, two Key Vault secrets.

**Testing**:

- **Unit (Vitest)**: the shared schemas and `applyReminderChange`; the policy's new actions; the sender's decisions with an injected clock; the send pool; the payload texts and language; `reminderState`; the quick pick times; `notificationState`; the service worker script; the store rules 16–19.
- **Integration (Vitest)**: the push and pull answers for every actor; the sender with a fake push service, including decryption, lateness, claims, two senders, gone devices and 600 at once; the subscription routes and the session cascade; the list notifications; account deletion; the migration on a feature 5 database; the log scan.
- **Component (Vitest, Testing Library)**: the settings card, the task page row, the picker, the new-task chip, the row's bell, and axe.
- **Infra (bats)**: check 7's optional pair.
- **End to end (Playwright, Chromium)**: reminders on the task page and in the new-task field, offline reminders, a passed reminder still in the outbox, and turning notifications on and signing out, with the push API faked.
- **By hand**: the main installation, an Android phone and an iPhone ([quickstart.md](quickstart.md)).

**Target Platform**: Linux container on Azure Container Apps, one replica always running (ADR-023); Safari on iOS 17+ (push only from the home screen) and Chrome on Android 10+

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- A reminder arrives within 5 minutes of its time (NO-01, SC-001); normally within about a minute (ADR-026).
- 600 reminders due in the same minute are sent within 60 seconds, with at most 10 requests in flight (R7).
- The check every minute reads one partial index and does not lift the replica out of Container Apps' idle rate (ADR-023, SC-011).
- A reminder change reaches the user's other open devices within 2 seconds (FR-026).
- A list notification arrives within 1 minute (SC-006).

**Constraints**:

- **Privacy**:
  - no other user, the administrator included, can read a user's reminders, learn of a change to them, or get them (FR-012);
  - payloads are encrypted for the device (FR-033);
  - no titles, list names, task IDs, times, endpoints or keys in logs (FR-034).
- **Access**: every change goes through `decide`. The sender re-checks the membership at send time.
- **At most once per device** (FR-017), across restarts, deployments and lease handovers.
- **Offline first**: reminders work offline. Turning notifications on needs a connection, which the spec states (FR-006). Delivery needs the phone online, which NO-01 accepts.
- **No new service**, job or Azure resource (constitution VII, ADR-026).
- **Old and new app versions side by side**: an older app ignores `reminders` in the pull and never sends a `reminder.*` change.
- **Installations without the keys keep running**, with notifications off (FR-037).

**Scale/Scope**: under 20 users per installation, a few devices each. 2 server tables, 1 device table, 3 routes, 1 timer, 1 service worker script. The task page, the task row, the new-task field and the settings page are changed; no new pages.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names NO-01, NO-02, PWA-06 and HO-04. HO-04, OB-08 and NO-02 were changed on 2026-12-15 with ADR-026 before planning. The plan relies on ADR-001, 009, 010, 011, 012, 013, 014, 015, 021, 022, 023 and 026, and goes against none. ADR-005 is superseded by ADR-026; web push with VAPID keys is kept. One change to section 10 of the requirements is part of this plan: Reminder has one row per user and task with an outcome, and PushSubscription is tied to the session ([R1](research.md#r1-a-reminder-one-row-per-user-and-task-like-a-my-day-entry), [R9](research.md#r9-push-subscriptions-tied-to-the-session)). That is a design detail, not a new decision, so no ADR is needed. |
| II. The server decides access | Pass | `reminder.set` goes through `withTask` and `decide(actor, "list.view")` with the task's list read from the database. `reminder.remove` and the push routes go through new user actions, `reminder.update` and `push.update`, and touch only the actor's rows. The sender has no actor; it sends only to the reminder's owner and re-reads their membership at send time ([contracts/access-layer.md](contracts/access-layer.md#the-sender-and-the-list-notifications)). Live events for reminders go only to the user's own streams. The access tests cover owner, editor, non-member, removed member, administrator and no session. |
| III. Offline first | Pass | Reminder changes are outbox changes, so they work offline and merge on pull. Reminders are kept with `deleted_at`, and the server sets `updated_at` and `version`; concurrent changes are last write wins on the one row. Turning notifications on needs a connection: the spec states why (FR-006). `push_subscription` is not synced, so its rows are deleted rather than marked: ADR-011's rule is for synced rows. |
| IV. One contract | Pass | The change types, `ReminderRow`, the pull field, `rowKeyOf`, `applyReminderChange`, the push route bodies and the payload schema live in `packages/shared`. The server validates with them. The service worker, which has no imports, checks the payload's fields by hand against the same schema's fields. |
| V. Accessible | Pass | React Aria for every new control. The date and time are picked with `Calendar` and `TimeField`, typed or stepped with the arrow keys, never dragged. States and changes are announced. axe runs on the settings page, the task page and the picker in both themes and languages. Spec FR-035 and [contracts/screens.md](contracts/screens.md#keyboard-and-screen-reader) state keyboard and screen reader use. |
| VI. Privacy and secrets | Pass | Reminders and subscriptions are personal and never leave their owner. Payloads are encrypted for the device; the VAPID subject is the app's address, not an email. The VAPID private key is a Key Vault secret, set through configuration; `.env.example` already lists the variables, and its comments are updated. Logs keep counts only. |
| VII. Simple and cheap | Pass | No job and no new process: the timer runs inside the one replica, as ADR-026 decides. Two tables in the same SQLite file, replicated by Litestream. One new server package, which the technology table names. No Azure resource or Bicep change. |
| VIII. Two languages | Pass | Every new text comes from `packages/shared/src/i18n/{nb,en}.json`: the settings card, the task page row, the picker, the chip, the announcements, the screen reader names, and the notifications themselves, which the server writes in the user's language. The service worker's fallback text is put in at build time from the same files. The translation test covers both. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build`, `pnpm test`, and in CI `pnpm test:integration` and `pnpm test:e2e`, must pass. The migration runs at start. The commit that adds the deploy check carries an `Upgrade-Note:` about the optional Key Vault secrets ([contracts/deploy-command.md](contracts/deploy-command.md#release-note)). |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Changes**: `reminder.set` and `reminder.remove` in the push; `reminders` in the pull ([contracts/sync-api.md](contracts/sync-api.md)).
- **Routes**: `GET /api/push`, `PUT` and `DELETE /api/push/subscription` ([contracts/push-api.md](contracts/push-api.md)).
- **Access**: the user actions `reminder.update` and `push.update`; the sender's checks ([contracts/access-layer.md](contracts/access-layer.md)).
- **Tables**: `reminder`, synced only to its owner, and `push_subscription`, never synced ([data-model.md](data-model.md)).
- **Device**: Dexie version 4, rules 16–19, and the notification functions ([contracts/local-store.md](contracts/local-store.md)).
- **Service worker**: an imported push script ([contracts/service-worker.md](contracts/service-worker.md)).
- **Deploy**: an optional pair of secrets in check 7 ([contracts/deploy-command.md](contracts/deploy-command.md)).
- **A requirements update**: section 10's Reminder and PushSubscription rows, and the sync sentence, to match R1 and R9.

## Project Structure

### Documentation (this feature)

```text
specs/007-reminders-and-push/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R17)
├── data-model.md        # Phase 1: reminder, push_subscription, the pull's reminders, Dexie v4
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── sync-api.md          # reminder.set, reminder.remove, the pull field, live recipients
│   ├── push-api.md          # the subscription routes, the payload, requests to push services
│   ├── access-layer.md      # reminder.update, push.update, the sender's checks, tests
│   ├── local-store.md       # Dexie v4, store functions, rules 16–19, notification functions
│   ├── service-worker.md    # push, notificationclick, pushsubscriptionchange
│   ├── screens.md           # settings card, task page row, picker, chip, row bell
│   └── deploy-command.md    # VAPID variables, Key Vault secrets, check 7's optional pair
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/sync.ts               # + reminder.set, reminder.remove, reminderRow, pull.reminders
├── api/push.ts               # pushStatus, pushSubscriptionBody, pushUnsubscribeBody, pushPayload
├── lists/merge.ts            # + rowKeyOf for reminders, applyReminderChange
├── index.ts                  # + export push
└── i18n/{nb,en}.json         # settings card, reminder row, picker, chip, notifications, fallback

apps/server/src/
├── config.ts                 # + push: VAPID keys and subject
├── db/schema.ts              # + reminder, pushSubscription
├── access/
│   ├── actor.ts              # + SessionInfo.sessionId
│   └── policy.ts             # + reminder.update, push.update
├── sync/
│   ├── apply.ts              # + reminder.set (withTask, list.view), reminder.remove (own row); isPersonalChange
│   ├── push.ts               # personal changes to notifyUser; list.delete collects the members to tell
│   ├── pull.ts               # + the user's own reminders, in the paging by version
│   └── rows.ts               # + toReminderRow
├── reminders/
│   └── sender.ts             # ReminderSender: the timer, claims, decisions, outcomes
├── push/
│   ├── send.ts               # web-push with a pool of 10, TTL, urgency, answers
│   ├── payload.ts            # the texts in the user's language
│   ├── subscriptions.ts      # GET /api/push, PUT and DELETE /api/push/subscription; live subscriptions for a user
│   └── list-notices.ts       # listRemoved, listDeleted
├── sharing/
│   ├── versions.ts           # + VersionedWrites.endReminders, endAllReminders
│   └── members.ts            # remove and leave end the user's reminders; remove sends listRemoved
├── account/delete.ts         # + end the user's reminders, delete their subscriptions
├── app.ts                    # + registerPush routes
└── main.ts                   # + start and stop the ReminderSender

apps/server/drizzle/0005_reminders.sql
apps/server/tests/
├── unit/{access/policy,push/payload,push/send,reminders/sender,config}.test.ts, unit/migration-0005.test.ts
├── integration/{reminders,push,list-notices,sync-access,members,account-delete,logs}.test.ts
└── support/fake-push-service.ts

apps/web/src/
├── push-sw.ts                # the service worker's push script, built to dist/push-sw.js
├── notifications/
│   ├── support.ts            # notificationState
│   ├── subscribe.ts          # turnOn, turnOff, refreshSubscription, refreshPushStatus
│   └── navigate.ts           # muni:navigate messages from the service worker
├── reminders/
│   ├── times.ts              # quick pick times
│   ├── state.ts              # reminderState
│   └── format.ts             # the time on rows and on the task page
├── store/
│   ├── db.ts                 # Dexie version 4: reminders; meta notifications, push
│   ├── changes.ts            # + setReminder, removeReminder; createTask with remindAt
│   ├── pull.ts               # rules 16–19
│   └── queries.ts            # + useReminder, useReminderTimes
├── pages/
│   ├── settings-page.tsx     # + Notifications card; sign-out unsubscribes first
│   └── task-page.tsx         # + Remind me row and the message after saving
├── components/
│   ├── reminder-picker.tsx   # the menu and the date-and-time dialog
│   ├── notifications-card.tsx
│   ├── task-input.tsx        # + Remind me chip
│   ├── task-item.tsx         # + bell and time
│   └── fluent-icons.ts       # + alert, alertOff
├── app.tsx                   # + navigate listener, refreshSubscription at start
└── styles.css
apps/web/vite.config.ts         # + push-sw entry, workbox.importScripts, define for the fallback texts
apps/web/tests/*.test.tsx       # settings card, task page, picker, chip, row, state, times, support, push-sw, store, axe
apps/web/e2e/reminders.spec.ts

infra/lib/secrets.sh            # + the optional VAPID pair in check 7
infra/tests/secrets.bats        # + the four cases
.env.example                    # comments for the VAPID variables (ADR-026, subject default)
docs/deployment.md              # + step 7, Turn on notifications
docs/requirements.md            # section 10: Reminder and PushSubscription (updated with this plan)
```

**Structure Decision**: the existing monorepo (ADR-013). Reminders are a sync change, so their handlers live in `sync/` beside My Day's. The sender gets its own folder, `reminders/`, because it is the server's first piece of work that is not a request. Everything that talks to push services, and the routes for subscriptions, go in `push/`, used by both the sender and the list notifications. On the device, `notifications/` holds everything about the browser's push and permission APIs, and `reminders/` the pure functions the screens use.

## Order of work

1. **Shared**: the change types, `reminderRow`, the pull field, `rowKeyOf`, `applyReminderChange`, the push schemas and the translations, with their unit tests.
2. **Server, reminders as data** (US2, US3, US4): the migration and schema, `reminder.update` in the policy, the two handlers, the pull's rows, `isPersonalChange`, and the membership end and account deletion. Integration and access tests.
3. **Server, push** (US1): the configuration, `SessionInfo.sessionId`, the subscription table and routes with the session cascade, `send.ts` and `payload.ts`, with the fake push service.
4. **Server, the sender** (US2, US3): `ReminderSender` and its start in `main.ts`, with the tests for lateness, claims, two senders, the burst, and the log scan.
5. **Server, NO-02** (US5): the list notifications from the members route and `list.delete`.
6. **Deploy**: check 7's optional pair, its bats tests, `docs/deployment.md` step 7 and `.env.example`. Then add the two Key Vault secrets to the main installation before the deploy that turns notifications on.
7. **Device store** (US4): Dexie version 4, the store functions, rules 16–19, the queries and `reminderState`.
8. **Service worker and notifications** (US1): `push-sw.ts`, the Vite entry and `importScripts`, `notificationState`, `turnOn`, `turnOff`, `refreshSubscription`, the navigate listener, and the settings card.
9. **Reminder screens** (US2, US3): the picker, the task page row and its message, the new-task chip, and the row's bell.
10. **End to end, main installation and phones**: Playwright, then quickstart sections 3 and 4.
11. **Docs**: the roadmap's status, and AGENTS.md's project status. Section 10 of the requirements was updated with this plan.

## Complexity Tracking

No violations to justify. Four choices are worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| Claim each reminder in the database before sending | A reminder must reach each device at most once, across restarts, deployments and lease handovers (FR-017) | Sending from memory and marking afterwards sends again after a crash or a handover in between |
| A subscription tied to the session, deleted with it | Signing out must stop a device's notifications, also when another user signs in on it (FR-030) | A subscription tied only to the user keeps sending to a signed-out device |
| An optional pair of secrets in check 7 | Installations without the keys must keep deploying and running (FR-037) | Required secrets would stop every existing installation's next deployment |
| A script imported into Workbox's generated service worker | Push needs three event handlers in the service worker | Switching to a hand-written worker rewrites the precache and routes that make the app start offline |
