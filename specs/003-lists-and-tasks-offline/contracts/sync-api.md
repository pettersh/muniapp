# Contract: sync endpoints (feature 3)

This adds to [feature 2's HTTP contract](../../002-sign-in-and-access/contracts/http-api.md). Its shared rules apply unchanged: Zod schemas in `packages/shared/src/api/`, the error bodies, the origin check on every change, `Cache-Control: no-store`, and a request log with only the route pattern, status and duration.

The schemas live in `packages/shared/src/api/sync.ts` and `packages/shared/src/lists/`.

## `POST /api/sync/push` (signedIn)

Sends waiting changes, oldest first.

```json
{
  "changes": [
    { "id": "c1…", "type": "list.create", "listId": "l1…", "name": "Groceries", "color": "blue" },
    { "id": "c2…", "type": "task.create", "taskId": "t1…", "listId": "l1…", "title": "Milk", "sortKey": "a0", "dueDate": null, "important": false },
    { "id": "c3…", "type": "task.setCompleted", "taskId": "t1…", "completed": true, "completedAt": 1765450000000 }
  ]
}
```

At most 100 changes, and at most 256 KB.

### Change types

| `type` | Fields besides `id` and `type` | Access action |
| --- | --- | --- |
| `list.create` | `listId`, `name`, `color` | `list.create` |
| `list.update` | `listId`, `name` | `list.update` |
| `list.delete` | `listId` | `list.delete` |
| `list.setTaskSort` | `listId`, `taskSort` | `list.view` |
| `task.create` | `taskId`, `listId`, `title`, `sortKey`, `dueDate`, `important` | `task.create` |
| `task.update` | `taskId`, and at least one of `title`, `dueDate`, `important`, `sortKey` | `task.update` |
| `task.setCompleted` | `taskId`, `completed`, `completedAt` (when `completed` is true) | `task.complete` |
| `task.delete` | `taskId` | `task.delete` |
| `task.restore` | `taskId` | `task.delete` |
| `settings.update` | `confirmDelete` | `profile.update` |

Field rules are in [data-model.md](../data-model.md#validation). A body that does not match the schema as a whole is `400 invalid`, and nothing is applied.

### Answer: `200`

One result per change, in the same order.

```json
{
  "results": [
    { "id": "c1…", "outcome": "applied" },
    { "id": "c2…", "outcome": "applied" },
    {
      "id": "c3…",
      "outcome": "rejected",
      "reason": "task_deleted",
      "current": { "kind": "task", "row": { "id": "t1…", "deletedAt": 1765449000000, "…": "…" } }
    }
  ]
}
```

| `reason` | When | What the app shows |
| --- | --- | --- |
| `forbidden` | The access layer refused the change | "… could not be saved: you no longer have access" |
| `not_found` | The list or task does not exist, or the user cannot see it | "… could not be saved: it no longer exists" |
| `list_deleted` | The list was deleted | "… could not be saved: the list was deleted" |
| `task_deleted` | The task was deleted | "… could not be saved: the task was deleted" |
| `invalid` | The change breaks a rule the schema cannot check, such as an ID already in use | "… could not be saved" |

- `current` is the row as it now is on the server, when the user may see it, or absent. The app stores it (research R4).
- A change already applied returns its stored result, and is not applied again (FR-030).
- The batch goes on after a rejected change. Later changes to the same row are judged on their own.
- `503 unavailable` (no writer lease) or a network failure: the app keeps the whole batch and tries again (research R11). Some changes may already be applied; sending them again is safe.
- `401 not_signed_in`: the app keeps the outbox and sends the user to sign in (research R12).

## `GET /api/sync/pull?since=<version>` (signedIn)

Returns rows changed after `since` (0 for a new device), in pages.

```json
{
  "lists": [{ "id": "l1…", "name": "Groceries", "color": "blue", "createdAt": 0, "updatedAt": 0, "deletedAt": null }],
  "memberships": [{ "listId": "l1…", "userId": "u1…", "role": "owner", "taskSort": "manual", "addedAt": 0, "updatedAt": 0, "deletedAt": null }],
  "tasks": [{ "id": "t1…", "listId": "l1…", "title": "Milk", "dueDate": null, "important": false, "sortKey": "a0", "completedAt": null, "completedBy": null, "createdBy": "u1…", "createdAt": 0, "updatedAt": 0, "deletedAt": null }],
  "completedCounts": { "l1…": 312 },
  "settings": { "confirmDelete": true },
  "version": 1042,
  "hasMore": false
}
```

- Only rows of lists where the user has a membership, including deleted lists and tasks, so that the device learns of deletions.
- With `since=0`, tasks completed more than 30 days ago and deleted tasks are left out (research R8).
- At most 500 rows per page. With `hasMore: true`, the app pulls again with `since` set to the returned `version`. The app stores `version` only after it has stored the page.
- `completedCounts` and `settings` are always complete, not only what changed.

## `GET /api/lists/:listId/completed?before=<cursor>&limit=<n>` (list: `list.view`)

Older completed tasks, newest first, for the "Completed" section online (research R8).

- `before`: the `next` cursor from the previous answer, or absent to start with the tasks completed more than 30 days ago.
- `limit`: 1–100, default 50.

```json
{ "tasks": [{ "id": "t9…", "…": "…" }], "next": "MTc2NTQ1MDAwMDAwMHx0OS4uLg" }
```

`next` is absent when there are no more. Deleted tasks are left out. A non-member gets `403 forbidden`; a list that does not exist gets `403 forbidden` too, so that list IDs cannot be probed.

## `GET /api/me` and `PATCH /api/me` (changed)

`GET /api/me` gains `confirmDelete` (boolean). `PATCH /api/me` is unchanged: the setting is changed through the outbox, so it works offline.

## App pages

| Path | Page |
| --- | --- |
| `/` | Home: the lists, "New list" (L-03) |
| `/lists/:listId` | A list, with the input field and the "Completed" section |
| `/lists/:listId/tasks/:taskId` | A task: title, due date, important, delete |
| `/settings` | Settings from feature 2, plus "Confirm before deleting" and the sync status (UX-07, UX-08) |

All are served as `index.html` by the server and by the service worker. A list or task that is not on the device shows "not found", with a link home.
