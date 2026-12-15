# Contract: sync changes for reminders (feature 6)

This changes [feature 3's sync contract](../../003-lists-and-tasks-offline/contracts/sync-api.md), [feature 4's live updates](../../004-sharing-and-real-time/contracts/live-updates.md) and [feature 5's sync changes](../../006-my-day/contracts/sync-api.md). Everything there stays. This feature adds two change types and one array in the pull. The schemas live in `packages/shared/src/api/sync.ts` (ADR-013).

## Change types

| Type | Fields | Access | Row key |
| --- | --- | --- | --- |
| `reminder.set` | `taskId` (UUID), `remindAt` (integer, milliseconds since 1970, ≥ 0) | `list.view` on the task's list as stored on the server | `reminder:<taskId>` |
| `reminder.remove` | `taskId` (UUID) | `reminder.update` (any signed-in user), own row only | `reminder:<taskId>` |

Both are added to `syncChange`, `syncChangeTypes` and `rowKeyOf`. `applyReminderChange(row, change, ctx)` in `packages/shared/src/lists/merge.ts` makes the row for the device's write and for the merge:

- `reminder.set`: `{ taskId, remindAt, outcome: null, outcomeAt: null, updatedAt: now, deletedAt: null }`;
- `reminder.remove`: the row with `deletedAt: now`, or no row when there was none.

### Answers

| Change | Situation | Outcome |
| --- | --- | --- |
| `reminder.set` | `remindAt` more than 5 years after the server's clock | `rejected`, `invalid` |
| `reminder.set` | The task does not exist | `rejected`, `not_found` |
| `reminder.set` | The user is not a member of the task's list | `rejected`, `forbidden`, without `current` |
| `reminder.set` | The list is deleted | `rejected`, `list_deleted` |
| `reminder.set` | The task is deleted | `rejected`, `task_deleted` |
| `reminder.set` | Otherwise, also a completed task and a time in the past | `applied`: the row is inserted or set again ([data-model.md](../data-model.md#writes)) |
| `reminder.remove` | Always | `applied`: the user's row is marked deleted, or nothing happens when there is none |

A rejection never carries a `current` row, as for `myDay.add`. The device removes its `reminders` row for the task (rule 17 in [local-store.md](local-store.md)).

The task row is never written by these changes. Its `version` and `updated_at` stay (FR-012).

## `GET /api/sync/pull`

The answer gains:

| Field | Type | Holds |
| --- | --- | --- |
| `reminders` | `ReminderRow[]`, default `[]` | The user's own reminders. On the first pull, those not deleted that are waiting or were settled in the last 30 days; later, those with `version > since` ([data-model.md](../data-model.md#the-pull-reminders)) |

`ReminderRow` is `{ taskId, remindAt, outcome, outcomeAt, updatedAt, deletedAt }`. It has no user ID and no claim.

## Live events

- A push with at least one applied `reminder.*` or `myDay.*` change calls `hub.notifyUser(actor.userId, version)` once, after the loop. `isMyDayChange` becomes `isPersonalChange`.
- A `reminder.*` change never adds the task's list to the push's touched lists. The other members get no event for it (FR-012, SC-005).
- The sender calls `hub.notifyUser(userId, version)` once per user whose reminders a batch settled, after the batch's transaction ([research R6](../research.md#r6-the-sender-a-timer-in-the-always-running-server-adr-026)).

## Logging

The push log keeps its counts by type and outcome, so `reminder.set:applied` and `reminder.remove:applied` appear as counts. It never logs task IDs, times, or which tasks have reminders (FR-034).
