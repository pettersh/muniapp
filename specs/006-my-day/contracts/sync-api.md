# Contract: sync changes for My Day (feature 5)

This changes [feature 3's sync contract](../../003-lists-and-tasks-offline/contracts/sync-api.md) and [feature 4's live updates](../../004-sharing-and-real-time/contracts/live-updates.md). Everything there stays. This feature adds two change types, one array in the pull, and one kind of live recipient. The schemas live in `packages/shared/src/api/sync.ts` (ADR-013).

## Change types

| Type | Fields | Access | Row key |
| --- | --- | --- | --- |
| `myDay.add` | `taskId` (UUID), `date` (`YYYY-MM-DD`, the `dueDate` rule) | `list.view` on the task's list as stored on the server | `myDay:<taskId>` |
| `myDay.remove` | `taskId` (UUID) | `myDay.update` (any signed-in user), own row only | `myDay:<taskId>` |

Both are added to `syncChange`, `syncChangeTypes` and `rowKeyOf`.

### Answers

| Change | Situation | Outcome |
| --- | --- | --- |
| `myDay.add` | The task does not exist | `rejected`, `not_found` |
| `myDay.add` | The user is not a member of the task's list | `rejected`, `forbidden`, without `current` |
| `myDay.add` | The list is deleted | `rejected`, `list_deleted` |
| `myDay.add` | The task is deleted | `rejected`, `task_deleted` |
| `myDay.add` | Otherwise, completed tasks included | `applied`: the row is inserted or revived ([data-model.md](../data-model.md#writes)) |
| `myDay.remove` | Always | `applied`: the user's row is marked deleted, or nothing happens when there is none |

A rejection of `myDay.add` never carries a `current` row: a non-member must learn nothing about the task, and a member's device gets the task's state from the pull. The device removes its `myDay` row for the task (rule 13 in [local-store.md](local-store.md)).

The task row is never written by these changes. Its `version` and `updated_at` stay (FR-014).

## `GET /api/sync/pull`

The answer gains:

| Field | Type | Holds |
| --- | --- | --- |
| `myDay` | `MyDayRow[]`, default `[]` | The user's own entries. On the first pull, those not deleted with `date` ≥ the server's UTC date − 2 days; later, those with `version > since` ([data-model.md](../data-model.md#the-pull-myday)) |

`MyDayRow` is `{ taskId, date, addedAt, updatedAt, deletedAt }`. It has no user ID, because it is always the requesting user's.

## Live events

A push with at least one applied `myDay.*` change calls `hub.notifyUser(actor.userId, version)` once, after the loop. It sends a `changed` event to that user's own open streams only, combined in the same 50 ms as other events.

A `myDay.*` change never adds the task's list to the push's touched lists. The other members of the list get no event for it (MD-06, FR-019).

A push with both task changes and My Day changes does both: the touched lists go to `notify`, and the user's own streams get one event, which `notify` would have sent them anyway.

## Logging

The push log keeps its counts by type and outcome, so `myDay.add:applied` and `myDay.remove:applied` appear as counts. It never logs task IDs, dates, or which tasks a user has in My Day (FR-030).
