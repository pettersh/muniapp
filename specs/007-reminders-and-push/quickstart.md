# Quickstart: validate reminders and push notifications

How to prove feature 6 works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: as in feature 5, with the fake Microsoft (`pnpm --filter @muni/server dev:fake-microsoft`) for several test users.
- **VAPID keys for local runs**: `pnpm --filter @muni/server exec web-push generate-vapid-keys --json`, put in `.env` as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
- **A built app for real notifications**: the development server has no service worker ([feature 3 research R10](../003-lists-and-tasks-offline/research.md)), so push needs `pnpm build` and the server serving `apps/web/dist` on `http://localhost:8080`, which browsers treat as secure.
- **For phones**: an Android phone with Chrome, and an iPhone with iOS 16.4 or newer and Muni added to the home screen, both signed in as the same user as a laptop; and a second user who shares a list with them.

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
```

**Expected**:

- **Shared**:
  - `reminder.set` and `reminder.remove` accept and refuse what [contracts/sync-api.md](contracts/sync-api.md) says, and are strict;
  - `applyReminderChange` sets, sets again (clearing the outcome) and removes a row;
  - `rowKeyOf` gives `reminder:<taskId>`;
  - the pull schema reads an answer without `reminders` as `[]`;
  - the push routes' bodies and the payload schema ([contracts/push-api.md](contracts/push-api.md)).
- **Server, sync and access** ([contracts/access-layer.md](contracts/access-layer.md)):
  - `reminder.set` and `reminder.remove` follow the answer table for every actor in the access table;
  - the task's `version` and `updated_at` are unchanged;
  - setting the same task's reminder from two devices gives one row (FR-027);
  - the pull returns only the user's own rows, never `claimed_at`; another member's pull and live stream get nothing (SC-005);
  - removal, leaving and rejoining mark the reminders deleted, and they do not come back; account deletion marks them all deleted and deletes the subscriptions (FR-032);
  - the migration `0005` runs on a copy of a feature 5 database.
- **Server, the sender** (with the fake push service and an injected clock, [research R17](research.md#r17-testing-the-push-chain-without-a-phone)):
  - a reminder is sent at its minute, to every live subscription of its owner and to nobody else, with `TTL` and `Urgency` as in the contract, and its body decrypts with the device's keys to the title and list name (FR-014, FR-015, FR-033);
  - completed, deleted, list deleted, and no longer a member: `skipped`, nothing sent (FR-016, SC-002);
  - 59 minutes late: sent with a `TTL` of about 60 seconds; 61 minutes late: `missed`, nothing sent (FR-019);
  - a reminder set again while being sent stays waiting for its new time;
  - a run with the gate closed does nothing; a claim older than 10 minutes is settled as `sent` and never sent again; two senders on one database send each reminder once (FR-017);
  - `404` and `410` delete the subscription; `429`, `5xx` and a timeout are counted and not retried (FR-031);
  - 600 reminders due in one minute are all sent within 60 seconds with at most 10 requests in flight;
  - a subscription whose session was deleted (signed out) or expired gets nothing (FR-030);
  - with no VAPID keys, the server starts, `GET /api/push` gives `publicKey: null`, and due reminders are settled without requests (FR-037);
  - the language is the user's, else the subscription's (FR-036);
  - the log scan finds no titles, list names, task IDs, endpoints, keys or times in the `sync push`, `reminders` and `push` lines (FR-034).
- **Server, list notifications**: removing a member sends `listRemoved` to them only; deleting a shared list sends `listDeleted` to the other members only; leaving, transferring and joining send nothing (FR-020 to FR-024).
- **Infra**: the `bats` tests for check 7's optional pair ([contracts/deploy-command.md](contracts/deploy-command.md)).
- **Web, store**: setting and removing write the row and the outbox entry together; a new task with a reminder writes both changes in order; rules 16 to 19.
- **Web, logic**: `reminderState` for every row in [data-model.md](data-model.md#derived-on-the-device); the quick pick times across midnight, a Monday, a month end and both summer time nights; `notificationState` for every state in [research R12](research.md#r12-turning-notifications-on-and-what-the-device-can-do), with `PushManager`, `Notification` and the registration faked.
- **Web, service worker**: `push-sw.test.ts` as in [contracts/service-worker.md](contracts/service-worker.md#tests).
- **Web, screens**:
  - the settings card in each state, the button disabled offline, and the announcement (FR-002 to FR-004, FR-006);
  - no call to `Notification.requestPermission()` outside `turnOn()` (FR-001, SC-007);
  - the task page row in each reminder state, the picker's menu and dialog, the remove icon, and the message after saving on a device without notifications (FR-005, FR-008, FR-010, FR-019, FR-028);
  - the row's bell and time in a list, My Day, Important, Planned and the suggestions (FR-011);
  - the new-task chip (FR-009);
  - axe on the settings page, the task page with a reminder and the open picker, in both themes and languages (SC-009);
  - every new text in both languages (SC-010).
- **End to end** (`apps/web/e2e/reminders.spec.ts`, with the push API faked by an init script):
  - set a reminder with "Tomorrow" and with "Pick a date and time", see it on the task page and as a bell on the row; change it; remove it (US2, US3);
  - add a task with the "Remind me" chip (FR-009);
  - offline: set, change and remove reminders, reload offline, reconnect, and see a second page of the same user follow within 2 seconds (US4, SC-008);
  - move the clock past a reminder that is waiting offline, and see "Not sent: this device was offline" (FR-028);
  - turn notifications on in settings with the fake push API, see the subscription saved, sign out, and see it gone (US1, FR-030).

## 2. Local walkthrough

Build the app, set the VAPID keys, start the server on port 8080, and sign in in Chrome on the laptop:

1. Open Settings. Check that Chrome has not asked about notifications. Tap "Turn on notifications", allow, and see "on" (US1).
2. Open a task, tap "Remind me", pick a time two minutes ahead. Close the tab. The notification arrives at the minute with the task's title and list name; clicking it opens the task (US2).
3. Set a reminder two minutes ahead, then complete the task. Nothing arrives (US3).
4. Stop the server, let a reminder's time pass, and start the server within the hour: the reminder arrives at once (FR-019).
5. With a screen reader (NVDA or VoiceOver on a laptop): turn notifications on, set a reminder with the dialog using only the keyboard, and hear the names and announcements in [contracts/screens.md](contracts/screens.md#keyboard-and-screen-reader).

## 3. Main installation

Before the deploy, add the two Key Vault secrets ([contracts/deploy-command.md](contracts/deploy-command.md#making-the-keys)). After it:

1. **Deploy check**: the deploy command's log says `check 7: push secrets found`.
2. **Two of your own devices**: turn notifications on on both. Set a reminder on the phone; at its time, both show it (FR-014). Set a reminder on the laptop and see the bell on the phone within 2 seconds (FR-026).
3. **Privacy**: with a second user who shares a list, set a reminder on one of its tasks. The other user sees no bell, and gets nothing at its time (SC-005).
4. **NO-02**: remove the second user from a shared list with their app closed: their phone shows "You no longer have access to …" within a minute. Delete a shared list: the other member's phone shows "… was deleted by its owner" (SC-006).
5. **A deployment at the minute**: set a reminder two minutes ahead and push a deploy so that the handover falls on its minute. It arrives once, as soon as the new revision holds the lease (FR-017).
6. **Logs**: in Application Insights, the `reminders` and `push` lines hold counts only, with no titles, list names, endpoints or times; the largest lateness is under 5 minutes (FR-034, SC-001).
7. **Cost**: after a week with reminders in use, the replica's CPU and received traffic still look as in feature 1's T075 row, so the check every minute keeps it idle (SC-011).

## 4. Phones

On an Android phone, and an iPhone with Muni on the home screen:

| Check | Expected | Spec |
| --- | --- | --- |
| Fresh install, open every page | The phone never asks about notifications | FR-001, SC-007 |
| Settings, "Turn on notifications" | The phone asks once; after "Allow", the card says on; at most 2 taps | FR-002, SC-004 |
| Deny instead (a second phone or after resetting the site's permission) | The card explains how to allow them in settings | FR-003 |
| iPhone, Muni open in Safari | The card explains adding to the home screen; no button | FR-004 |
| Set a reminder 2 minutes ahead with "Pick a date and time", lock the phone | It arrives at most 5 minutes late, never early, with title and list name | FR-014, SC-001 |
| "Tomorrow" from the task page | 2 taps | SC-003 |
| Tap the notification with Muni closed, and with Muni open on another page | Muni opens on the task | FR-015 |
| Airplane mode at the reminder's time, connection back within the hour | It arrives when the phone is online | Spec edge cases |
| Airplane mode for more than an hour past the time | It does not arrive | FR-019 |
| Reminder set offline, connection back before the time | It arrives on time | US4 |
| Sign out, then wait for a reminder set before | Nothing arrives on this phone | FR-030 |
| TalkBack, and VoiceOver on the iPhone | Turning on, setting a reminder with the dialog, and removing it all work | FR-035 |
| Largest text size | The picker's time fields and the task page row wrap, nothing overlaps | FR-035 |
| Norwegian language on the phone, no language chosen in Muni | The list notifications are in Norwegian | FR-036 |
