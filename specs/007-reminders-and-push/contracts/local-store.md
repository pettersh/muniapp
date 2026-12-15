# Contract: the local copy for reminders and notifications (feature 6)

This changes [feature 3's](../../003-lists-and-tasks-offline/contracts/local-store.md), [feature 4's](../../004-sharing-and-real-time/contracts/local-store.md) and [feature 5's](../../006-my-day/contracts/local-store.md) local store contracts. Rules 1 to 15 stay. This feature adds a table, two `meta` values and four rules.

## Database: Dexie version 4

See [data-model.md](../data-model.md#device-dexie-version-4). `reminders` is added to `allTables()`, so every change and every pull page writes it in the same transaction as its outbox entry and the rest of the page (rule 1).

## Store functions

In `apps/web/src/store/changes.ts`, written like every other change (rule 1):

| Function | Change | Local write |
| --- | --- | --- |
| `setReminder(taskId, remindAt)` | `reminder.set { taskId, remindAt }` | Put the row from `applyReminderChange` |
| `removeReminder(taskId)` | `reminder.remove { taskId }` | Set `deletedAt: now` |
| `createTask(listId, title, { dueDate, remindAt })` | `task.create`, then `reminder.set` when `remindAt` is given | Both rows and both outbox entries in one transaction, the task's first (FR-009) |

`setReminder` refuses a `remindAt` that is not in the future on the device's clock, as the screens do (FR-008).

## New rules

16. **Pulling reminders.** For each `reminders` row in a pull page, store the server's row, then apply every outbox entry with the row key `reminder:<taskId>` on top, as in rule 4.
17. **Rejections.** A rejected `reminder.*` change removes the device's `reminders` row for the task. No message is shown when the reason is `forbidden`, `task_deleted` or `list_deleted`, as in rule 13. Other reasons get feature 3's rejection message with the task's title.
18. **Losing a list.** When a list goes from the device (deleted, left or removed: rules 4 and 10), the `reminders` rows of its tasks and their waiting `reminder.*` changes go in the same transaction.
19. **Old reminders.** After each pull and at start, with rules 6 and 15, remove `reminders` rows that are deleted, or settled more than 30 days ago, and have no outbox entry.

## Notifications on this device

In `apps/web/src/notifications/`:

| Function | Does |
| --- | --- |
| `notificationState()` | The device's state, as in [research R12](../research.md#r12-turning-notifications-on-and-what-the-device-can-do): `notConfigured`, `needsHomeScreen`, `unsupported`, `blocked`, `off` or `on` |
| `turnOn()` | Only from a button's press handler: `Notification.requestPermission()`, then `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`, then `PUT /api/push/subscription`, then `meta.notifications = "on"`. Needs a connection (FR-006) |
| `turnOff()` | `subscription.unsubscribe()`, `DELETE /api/push/subscription` (best effort when offline), `meta.notifications = "off"` |
| `refreshSubscription()` | At start and when the app comes online: when `meta.notifications` is `"on"` and permission is granted, send `PUT` with the current subscription; subscribe again first if the server's key differs from the one the subscription was made with |
| `refreshPushStatus()` | `GET /api/push`, stored in `meta.push`, when the settings page or the task page opens and the app is online |

Signing out calls `turnOff()`'s browser part (unsubscribe) before the sign-out request, without waiting for the server. The server deletes the row with the session ([research R9](../research.md#r9-push-subscriptions-tied-to-the-session)).

No module other than `turnOn()` calls `Notification.requestPermission()` (FR-001). A test reads the source to check it.

## Queries

In `apps/web/src/store/queries.ts`:

| Query | Gives |
| --- | --- |
| `useReminder(taskId)` | `{ row: ReminderRow \| undefined, waiting: boolean }`: the task's reminder and whether a `reminder.set` is in the outbox, for the task page |
| `useReminderTimes()` | `Map<string, number>` from task ID to `remindAt` for every `pending` reminder. Read once per page and passed to the rows, never one query per row (as `useMyDayTaskIds`) |

`reminderState(row, waiting, now)` in `apps/web/src/reminders/state.ts` turns them into the shown state ([data-model.md](../data-model.md#derived-on-the-device)). The task page re-reads `now` once a minute, and at the reminder's time, so a passed reminder changes from `pending` without a reload.

## Sync status

`reminder.*` changes are outbox entries, so they count among the changes waiting (FR-029) without a change to the status.
