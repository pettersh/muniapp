# Data model: Lists and tasks, working offline

Feature 3 adds lists, memberships and tasks on the server, a record of applied changes, and one setting on the user. On the device it adds a local copy and an outbox ([contracts/local-store.md](contracts/local-store.md)). It follows section 10 of the requirements and ADR-011: IDs are UUIDs made in the app, the server sets `updated_at`, and deleted rows are kept with `deleted_at`.

Times are stored as milliseconds since 1970 (`integer`, `timestamp_ms`), as in feature 2. All writes go through the write gate (ADR-022).

## Server tables (SQLite, migration `0002_lists_and_tasks.sql`)

### `list`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | text, primary key | UUID from the app |
| `name` | text, not null | Trimmed, 1–100 code points (FR-006) |
| `color` | text, not null | One of the 8 color names ([research R14](research.md#r14-list-colors)) |
| `created_at` | integer, not null | Server time when created |
| `updated_at` | integer, not null | Server time of the last change |
| `deleted_at` | integer | Set when the owner deletes the list (FR-004). Never cleared in this feature |
| `version` | integer, not null | From the sync counter ([R2](research.md#r2-the-sync-cursor-a-server-version-number-instead-of-updated_at)) |

Index: `list_version_idx (version)`.

### `membership`

| Column | Type | Rules |
| --- | --- | --- |
| `list_id` | text, not null, → `list.id` | |
| `user_id` | text, not null, → `user.id` | |
| `role` | text, not null | `owner` or `editor`. Exactly one `owner` per list |
| `task_sort` | text, not null, default `manual` | `manual`, `alphabetical`, `due_date`, `important` (UX-05) |
| `added_at` | integer, not null | |
| `updated_at` | integer, not null | |
| `deleted_at` | integer | Used in feature 4, when a member leaves or is removed |
| `version` | integer, not null | |

Primary key `(list_id, user_id)`. Indexes: `membership_user_idx (user_id)`, `membership_version_idx (version)`, and a unique partial index on `(list_id)` where `role = 'owner'`.

`sort_order` and `notify_changes` from section 10 of the requirements belong to L-05 and NO-04 and are added by those features.

### `task`

| Column | Type | Rules |
| --- | --- | --- |
| `id` | text, primary key | UUID from the app |
| `list_id` | text, not null, → `list.id` | Never changes |
| `title` | text, not null | Trimmed, line breaks to spaces, 1–255 code points (FR-008) |
| `due_date` | text | `YYYY-MM-DD` or null ([R16](research.md#r16-due-dates)) |
| `important` | integer (boolean), not null, default 0 | FR-015 |
| `sort_key` | text, not null | Fractional key ([R7](research.md#r7-order-of-tasks-fractional-keys)) |
| `completed_at` | integer | Null when incomplete. From the device, never later than server time |
| `completed_by` | text, → `user.id` | Set with `completed_at`, cleared with it (FR-016) |
| `created_by` | text, not null, → `user.id` | FR-016 |
| `created_at` | integer, not null | |
| `updated_at` | integer, not null | |
| `deleted_at` | integer | Set by delete, cleared by undo (`task.restore`) |
| `version` | integer, not null | |

Indexes: `task_list_version_idx (list_id, version)`, `task_list_completed_idx (list_id, completed_at, id)`.

`note`, `assigned_to` from section 10 belong to TA-07 and CO-04, and are added by those features.

### `sync_counter`

One row, `value integer not null`. Each transaction that writes a synced row raises it by one and gives the new value to every row it writes.

### `applied_change`

| Column | Type | Rules |
| --- | --- | --- |
| `user_id` | text, not null | |
| `change_id` | text, not null | UUID from the app |
| `outcome` | text, not null | The stored result, as JSON: `applied`, or `rejected` with its reason |
| `applied_at` | integer, not null | Rows older than 30 days are removed ([R3](research.md#r3-each-change-is-applied-once)) |

Primary key `(user_id, change_id)`. No content is stored, only the outcome.

### `user` (changed)

| Column | Type | Rules |
| --- | --- | --- |
| `confirm_delete` | integer (boolean), not null, default 1 | "Confirm before deleting" (FR-014, UX-08) |

## Rules for changes

### List

```text
(none) --list.create--> active --list.update--> active
                        active --list.delete--> deleted
```

- `list.create` makes the list and the owner's membership in one transaction. The ID must be new: a create with an ID that already exists, for another user's list, is rejected `invalid`.
- A `list.create` or `task.create` whose ID already exists, for a row the same user created, is answered `applied` and changes nothing. This covers a change sent again after its `applied_change` record was removed (more than 30 days offline).
- `list.delete` sets `deleted_at` on the list only. Its tasks are left as they are on the server; the app removes them from the device when the list's tombstone arrives.
- Every change to a deleted list, or to a task in it, is rejected `list_deleted`.

### Task

```text
(none) --task.create--> incomplete <--task.setCompleted--> completed
incomplete / completed --task.delete--> deleted --task.restore--> as before
```

- `task.create` needs an active list the user may add to. Its ID must be new, except as above. The server sets `created_by` to the signed-in user; the change does not carry it.
- `task.update` sets only the fields it names: `title`, `dueDate`, `important`, `sortKey`.
- `task.setCompleted` with `completed: true` sets `completed_at` (the device's time, never later than the server's) and `completed_by`; with `completed: false` it clears both.
- `task.delete` sets `deleted_at`. `task.restore` clears it (undo, TA-04). A change other than `task.restore` to a deleted task is rejected `task_deleted`.
- Every write raises `version` and sets `updated_at`.

### Membership

- `list.setTaskSort` sets `task_sort` on the user's own membership.

### Conflicts

Changes are applied in the order they reach the server, and each sets only the fields it names. The last one to arrive wins for each field (FR-032).

## Validation

The rules live in `packages/shared` and are used by the app before it stores a change, and by the server before it applies one (SV-04, FR-038):

| Field | Rule |
| --- | --- |
| List name | Trim; 1–100 code points |
| Task title | Line breaks to spaces; trim; 1–255 code points |
| Due date | A real calendar date, `YYYY-MM-DD`, or null |
| Color | One of the 8 names |
| Task sort | `manual`, `alphabetical`, `due_date`, `important` |
| Sort key | 1–64 characters from the fractional key alphabet |
| IDs | UUID |

## On the device

The device keeps the same fields for `list`, `membership` and `task` (camelCase, without `version`), plus the outbox and `meta`. The full layout is in [contracts/local-store.md](contracts/local-store.md).
