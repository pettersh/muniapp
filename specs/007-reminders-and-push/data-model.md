# Data model: Reminders and push notifications

Feature 6 adds two tables on the server and one on the device. `reminder` is synced to its owner's devices, like `my_day_item`. `push_subscription` stays on the server. Notifications are not stored.

The tables from earlier features are in [feature 3's](../003-lists-and-tasks-offline/data-model.md), [feature 4's](../004-sharing-and-real-time/data-model.md) and [feature 5's](../006-my-day/data-model.md) data models. Times are milliseconds since 1970, as in those features. Both tables come in migration `0005_reminders.sql`.

## `reminder`

One user's reminder on one task ([research R1](research.md#r1-a-reminder-one-row-per-user-and-task-like-a-my-day-entry)).

| Column | Type | Rule |
| --- | --- | --- |
| `user_id` | text, not null, FK `user.id` | The owner. Part of the primary key. |
| `task_id` | text, not null, FK `task.id` | The task. Part of the primary key. |
| `remind_at` | integer, not null | The moment to remind, chosen in the device's local time. Any value from 0 to 5 years after the server's clock; a past value is accepted (research R2). |
| `outcome` | text, null | `sent`, `missed` or `skipped`, set by the sender when the time comes. Null while the reminder waits. |
| `outcome_at` | integer, null | When the outcome was set. |
| `claimed_at` | integer, null | Set by the sender just before it sends (research R6). Server only: never in the pull. |
| `updated_at` | integer, not null | Set by the server on every write (ADR-011). |
| `deleted_at` | integer, null | Set when the reminder is removed, or the user's membership of the task's list ends, or the account is deleted. Cleared when a reminder is set again. |
| `version` | integer, not null | From the sync counter, as for every synced row. |

- **Primary key**: `(user_id, task_id)`. One reminder per user and task (FR-007). Setting it from two devices writes the same row (FR-027).
- **Indexes**:
  - `reminder_user_version_idx` on `(user_id, version)`, for the pull;
  - `reminder_due_idx` on `(remind_at)` `WHERE outcome IS NULL AND deleted_at IS NULL AND claimed_at IS NULL`, so the sender's check every minute reads only waiting reminders.

### Writes

| Event | Effect | Version |
| --- | --- | --- |
| `reminder.set { taskId, remindAt }` applied | Insert, or update the row: `remind_at`, `outcome = null`, `outcome_at = null`, `claimed_at = null`, `deleted_at = null` | New |
| `reminder.remove { taskId }` applied | When the row exists and is not deleted: `deleted_at = now` | New; none when there was nothing to remove |
| The sender: task gone, completed, list deleted, or no longer a member | `outcome = skipped`, `outcome_at = now` | One per batch |
| The sender: more than 1 hour late | `outcome = missed`, `outcome_at = now` | One per batch |
| The sender: claimed | `claimed_at = now` | One per batch |
| The sender: sent | `outcome = sent`, `outcome_at = now`, only where `claimed_at` is still this run's claim time | One per batch |
| The sender: claimed more than 10 minutes ago, no outcome | `outcome = sent`, `outcome_at = now` (research R6, step 1) | One per run |
| A membership ends: removed, left, or the account's memberships | `deleted_at = now` on the user's rows for the list's tasks that are not deleted | The membership's version, in the same transaction |
| The account is deleted | Every row of the user that is not deleted gets `deleted_at = now` | The account deletion's version |
| A task or list is deleted | No change; the sender skips it when its time comes | – |

Setting or removing a reminder never writes the `task` row (FR-012).

### States

| State | Columns | Next |
| --- | --- | --- |
| Waiting | `outcome` null, `claimed_at` null, `deleted_at` null | Claimed, skipped or missed when `remind_at` has passed; set again or removed by the user |
| Claimed | `outcome` null, `claimed_at` set | Sent, after the devices have been tried; or sent by step 1 after 10 minutes |
| Sent, missed or skipped | `outcome` set | Waiting, when the user sets a reminder again |
| Removed | `deleted_at` set | Waiting, when the user sets a reminder again |

Setting a reminder again, while it waits or after it was sent, clears the claim and the outcome. A reminder that is claimed when the user changes it is still sent at the old time by the run that claimed it. The new time is waiting, and is sent when it comes.

## `push_subscription`

One device where a user has turned notifications on ([research R9](research.md#r9-push-subscriptions-tied-to-the-session)). Never synced, never in an answer, never logged.

| Column | Type | Rule |
| --- | --- | --- |
| `id` | text, primary key | A UUID made by the server. |
| `user_id` | text, not null, FK `user.id` | Whose notifications the device shows. |
| `session_id` | text, not null, FK `session.id`, `ON DELETE CASCADE` | The session that turned them on. Signing out, signing out everywhere, an expired and removed session, or a deleted account deletes the row (FR-030, FR-032). |
| `endpoint` | text, not null, unique | The push service's address for the device, `https:` only, at most 2,048 characters. A secret: never logged. |
| `p256dh` | text, not null | The device's public key, base64url. |
| `auth` | text, not null | The device's authentication secret, base64url. |
| `language` | text, not null | `nb` or `en`: the device's language when it subscribed, used when the user has chosen none (FR-036). |
| `vapid_key` | text, not null | The first 16 characters of a base64url SHA-256 of the public key the device subscribed with. Rows with another key are skipped (research R9). |
| `created_at` | integer, not null | |
| `updated_at` | integer, not null | Set on every `PUT`. |

- **Indexes**: the unique `endpoint`; `push_subscription_user_idx` on `user_id`.
- **The sender uses a row** only when its session exists and has not expired, and its `vapid_key` matches the server's key.

### Writes

| Event | Effect |
| --- | --- |
| `PUT /api/push/subscription` | Insert, or, for an endpoint already saved by any user, update every column to this user, session, keys and language |
| `DELETE /api/push/subscription` | Delete the row with this endpoint, when it is the user's own |
| A push service answers `404` or `410` | Delete the row (FR-031) |
| The session is deleted | Deleted by the foreign key |
| The account is deleted | Every row of the user is deleted, besides the cascade |

Rows are deleted for good, not marked deleted: they are not synced, so no device needs to learn of the deletion (ADR-011 applies to synced rows), and the endpoint is personal data the server no longer needs (NF-13).

## The pull: `reminders`

`GET /api/sync/pull` gains an array of the user's own reminders ([contracts/sync-api.md](contracts/sync-api.md#get-apisyncpull)):

```ts
export const reminderOutcome = z.enum(["sent", "missed", "skipped"]);
export const reminderRow = z.object({
  taskId: z.string(),
  remindAt: z.number(),
  outcome: reminderOutcome.nullable(),
  outcomeAt: z.number().nullable(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
});
// pullResponse: reminders: z.array(reminderRow).default([])
```

- **First pull** (`since = 0`): rows that are not deleted, and either waiting or settled in the last 30 days.
- **Later pulls**: every row of the user with `version > since`, deleted or not.
- **Never** another user's rows, and never `claimed_at`.

The rows take part in the pull's paging by version like the other rows. A page never splits the rows of one version.

## Device: Dexie version 4

```ts
this.version(4).stores({
  lists: "id, createdAt",
  memberships: "[listId+userId], listId",
  tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
  outbox: "++seq, rowKey",
  meta: "key",
  people: "id",
  myDay: "taskId, date",
  reminders: "taskId",
});
```

| Table | Holds |
| --- | --- |
| `reminders` | `ReminderRow` from the pull, keyed by `taskId`, with the user's waiting `reminder.*` changes on top. The copy belongs to one user (rule 7), so `userId` is not stored. |

Versions 1 to 3 stay as written. The upgrade adds the table only, and the next pull fills it.

### New `meta` values

| Key | Value | Rule |
| --- | --- | --- |
| `notifications` | `"on"` or `"off"` | Whether the user turned notifications on **on this device**. Absent means off. Deleted with the copy when another user signs in (rule 7), so it never passes to another user (FR-030). |
| `push` | `{ publicKey: string \| null, devices: number, at: number }` | The last `GET /api/push`, so the task page can say offline whether another device has notifications on (FR-005). |

## Derived on the device

`reminderState(row, waiting, now)` ([research R14](research.md#r14-what-the-device-shows)):

| State | Rule |
| --- | --- |
| `none` | No row, or `deletedAt` set |
| `pending` | `outcome` null and `remindAt > now` |
| `waitingToSend` | A waiting `reminder.set` for the task in the outbox, and `remindAt <= now` |
| `due` | `outcome` null, `remindAt <= now`, nothing waiting |
| `sent`, `missed`, `skipped` | `outcome` |

`useReminderTimes()` gives a map from task ID to `remindAt` for the user's `pending` reminders whose task is on the device. The rows show a bell from it (FR-011).
