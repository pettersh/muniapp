# Contract: the local copy and the outbox (feature 3)

The web app's database on the device (PWA-03, ADR-011, research R4 and R5). Later features (My Day, sharing) add tables and change types to it, so its layout and rules are fixed here.

## Database

Dexie, database name `muni`, schema version 1:

```ts
db.version(1).stores({
  lists: "id, createdAt",
  memberships: "[listId+userId], listId",
  tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
  outbox: "++seq, rowKey",
  meta: "key",
});
```

| Table | Holds |
| --- | --- |
| `lists`, `memberships`, `tasks` | The rows from the pull, with the user's waiting changes applied on top. Same fields as the pull ([sync-api.md](sync-api.md#get-apisyncpullsinceversion-signedin)) |
| `outbox` | Waiting changes: `seq` (order), `change` (the change as it will be sent), `rowKey` (`task:<id>`, `list:<id>` or `settings`), `createdAt` |
| `meta` | `userId`, `me` (the last `GET /api/me`), `version` (the pull cursor), `completedCounts`, `settings`, `lastSyncedAt` |

Changing the schema later is done with a new Dexie version and its upgrade function, never by changing version 1.

## Rules

1. **One write for each user action.** A change to `lists`, `memberships`, `tasks` or `meta.settings`, and its entry in `outbox`, are written in one Dexie transaction. If the transaction fails, the app says the change was not saved, and nothing is queued (FR-036).
2. **Order.** The outbox is sent in `seq` order. An entry leaves the outbox only when the server has answered it, applied or rejected.
3. **Undo before sending.** Undoing a delete whose `task.delete` is still in the outbox removes that entry and restores the row. If the delete was already sent, undo adds `task.restore`.
4. **Pulling.** For each row in a pull page: store the server's row, then apply every outbox entry with the same `rowKey` on top, in `seq` order. A list with `deletedAt` is removed, with its tasks and memberships. A task with `deletedAt` is removed, unless an outbox entry restores it. Then store `version`.
5. **Rejections.** First read the name of the list, or the title of the task, from the device's copy. Then store `current` as in rule 4, or remove the row when there is no `current`. Show the message with the name you read (FR-034).
6. **30 days.** After each pull and at start, remove tasks completed more than 30 days ago that have no outbox entry.
7. **Owner of the copy.** `meta.userId` must equal the user from `GET /api/me` before anything is read for display or sent. Otherwise, the database is deleted and made again. Signing out deletes it (FR-035).
8. **One syncing tab.** The sync holds the Web Lock `muni-sync` while it pushes and pulls. Other tabs see the result through live queries.

## Sync status

`useSyncStatus()` gives the screens and settings one of:

| Status | Shown |
| --- | --- |
| `synced` | "Everything is synced" |
| `pending` with a count | "3 changes waiting" |
| `offline` with a count | "Offline", and the count when above 0 |
| `syncing` | Shown as `pending`, to avoid flicker |

The banner on every screen (NF-06) shows `offline` and `pending`. Changes of status are announced in a polite live region, at most once every 5 seconds.
