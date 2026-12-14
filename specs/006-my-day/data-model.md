# Data model: My Day, suggestions and smart lists

Feature 5 adds one table on the server and one on the device. The suggestions and the smart lists Important and Planned add no data: they are views of the tasks ([research R7](research.md#r7-the-smart-lists-queries-on-the-device-no-data-of-their-own)).

The tables from earlier features are in [feature 3's data model](../003-lists-and-tasks-offline/data-model.md) and [feature 4's data model](../004-sharing-and-real-time/data-model.md). Times are milliseconds since 1970, as in those features.

## `my_day_item`

One task in one user's My Day ([research R1](research.md#r1-a-my-day-entry-one-row-per-user-and-task-reused-across-days)). Migration `0004_my_day.sql`.

| Column | Type | Rule |
| --- | --- | --- |
| `user_id` | text, not null, FK `user.id` | The owner of the entry. Part of the primary key. |
| `task_id` | text, not null, FK `task.id` | The task. Part of the primary key. |
| `date` | text, not null | The device's local date the task was added for, `YYYY-MM-DD` (the shared `dueDate` rule). |
| `added_at` | integer, not null | The server's time when the last `myDay.add` was applied. Gives the order on the My Day page, newest first (FR-008). |
| `updated_at` | integer, not null | Set by the server on every write (ADR-011). |
| `deleted_at` | integer, null | Set when the task is removed from My Day, or the user's membership of the task's list ends. Cleared when the task is added again. |
| `version` | integer, not null | From the sync counter, as for lists, memberships and tasks. |

- **Primary key**: `(user_id, task_id)`. Adding the same task twice writes the same row (FR-025).
- **Index**: `my_day_item_user_version_idx` on `(user_id, version)`, for the pull.
- **No `sort_order` yet**: it comes with MD-08, reordering My Day. Section 10 of the requirements is updated to say so.

### Writes

| Event | Effect | Version |
| --- | --- | --- |
| `myDay.add { taskId, date }` applied | Insert, or update the existing row: `date`, `added_at = now`, `deleted_at = null` | New |
| `myDay.remove { taskId }` applied | When the row exists and is not deleted: `deleted_at = now` | New; none when there was nothing to remove |
| A membership ends: removed, left, or the account's memberships | `deleted_at = now` on the user's rows for the list's tasks that are not deleted | The membership's version, in the same transaction |
| The account is deleted | Every row of the user that is not deleted gets `deleted_at = now`; the user row is anonymised (feature 4) | The account deletion's version |
| A task or list is deleted | No change; the device does not show an entry whose task is missing or deleted | – |

Adding or removing an entry never writes the `task` row (FR-014).

### States

An entry, on a device whose local date is `today`:

| State | Shown in My Day |
| --- | --- |
| `deleted_at` null, `date = today`, task on the device and not deleted | Yes: among the open tasks, or in "Completed" when the task is completed |
| `deleted_at` null, `date ≠ today` | No. The entry is from another day: "cleared" (MD-05) |
| `deleted_at` set | No |
| The task is not on the device (list left, deleted, or the task deleted) | No (FR-021) |

## The pull: `myDay`

`GET /api/sync/pull` gains an array of the user's own rows ([contracts/sync-api.md](contracts/sync-api.md#get-apisyncpull)):

```ts
export const myDayRow = z.object({
  taskId: z.string(),
  date: z.string(),
  addedAt: z.number(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
});
// pullResponse: myDay: z.array(myDayRow).default([])
```

- **First pull** (`since = 0`): rows that are not deleted and whose `date` is at least the server's UTC date minus two days, so the device's yesterday is included in every time zone ([research R3](research.md#r3-keeping-my-day-private-in-the-pull-and-on-the-live-stream)).
- **Later pulls**: every row of the user with `version > since`, deleted or not.
- **Never** another user's rows.

The rows take part in the pull's paging by version like the other rows. A page never splits the rows of one version.

## Device: Dexie version 3

```ts
this.version(3).stores({
  lists: "id, createdAt",
  memberships: "[listId+userId], listId",
  tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
  outbox: "++seq, rowKey",
  meta: "key",
  people: "id",
  myDay: "taskId, date",
});
```

| Table | Holds |
| --- | --- |
| `myDay` | `MyDayRow` from the pull, keyed by `taskId`, with the user's waiting `myDay.*` changes on top. The copy belongs to one user (rule 7), so `userId` is not stored. |

Versions 1 and 2 stay as written. The upgrade adds the table only, and the next pull fills it.

## Derived on the device

| View | Tasks | Order |
| --- | --- | --- |
| **My Day**, open | `myDay` rows with `deletedAt === null` and `date === today`, whose task is on the device, not deleted and not completed | `addedAt`, newest first |
| **My Day**, "Completed" | The same, with the task completed | `completedAt`, newest first |
| **Important** | Tasks not completed and not deleted, with `important` | The lists' home page order, then `sortKey` |
| **Planned** | Tasks not completed and not deleted, with `dueDate` | Grouped by `plannedGroup(dueDate, today)`, then by `dueDate`, then by title |

`plannedGroup`:

| Group | `dueDate` |
| --- | --- |
| `earlier` | `< today` |
| `today` | `= today` |
| `tomorrow` | `= today + 1` |
| `thisWeek` | `today + 2` to `today + 6` |
| `later` | `> today + 6` |

The home page counts are the number of open tasks in each of the three views.

## Suggestions

`useSuggestions(today)` ([research R11](research.md#r11-suggestions-a-sheet-worked-out-on-the-device)) reads tasks that are not completed, not deleted, in a list on the device, and not in today's My Day. Each task goes in the first section it fits:

| Section | Rule | Order | Limit |
| --- | --- | --- | --- |
| `fromYesterday` | `myDay` row with `deletedAt === null` and `date === today − 1` | `addedAt`, newest first | None |
| `due` | `dueDate <= today` | `dueDate`, then title | None |
| `recent` | `createdAt >= now − 7 days` | `createdAt`, newest first | 20 |

Sections with no tasks are left out. Nothing is stored.
