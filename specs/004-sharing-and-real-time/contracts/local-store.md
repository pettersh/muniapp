# Contract: the local copy (feature 4)

This changes [feature 3's local store contract](../../003-lists-and-tasks-offline/contracts/local-store.md). Its rules 1 to 8 stay. This feature adds a table, three rules and a status.

## Database: Dexie version 2

```ts
db.version(2).stores({
  lists: "id, createdAt",
  memberships: "[listId+userId], listId",
  tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
  outbox: "++seq, rowKey",
  meta: "key",
  people: "id",
});
```

| Table | Holds |
| --- | --- |
| `people` | `{ id, name, deleted }` for the users the pull sends ([research R9](../research.md#r9-names-of-other-members-on-the-device)) |
| `memberships` | Rows now include other members' memberships of the user's lists, each with `removedBy` |

Version 1 stays as written. The upgrade adds the table only.

## New rules

9. **People.** Each pull replaces `people` in full, in the same transaction as the page that carried it. The screens show:
   - a person's name with `initialsFor(name)`;
   - "Deleted user" for `deleted: true`;
   - nothing for an ID missing from `people`.

10. **My own membership ended.** When a pull stores a membership with `userId === meta.userId` and `deletedAt` set, in the same transaction:
    1. remove the list, its tasks and its memberships;
    2. drop every outbox entry for the list or its tasks;
    3. if `removedBy` is set and is not the user, add one "You no longer have access to «name»" message to the sync messages, using the list's name as the device had it.

    Rejections with `forbidden` for the same list in the same sync are folded into that one message (spec edge case).

11. **Online-only actions.** Accept, leave, remove, transfer, invite, revoke and delete account call their endpoints directly ([http-api.md](http-api.md)). On success:
    - accept and leave start a sync at once;
    - leave also removes the list from the device without waiting for the pull.

    Offline, or on a network failure, the app says that a connection is needed and changes nothing on the device.

## The account is gone

After a `401` on push, pull or the live stream, the app calls `GET /api/session-status?user=<meta.userId>`. The live client starts a sync when its stream ends with an error, so a deleted account is found this way too.

- If the answer says `account: "deleted"`, the app deletes the Dexie database and shows the sign-in page with "Your account has been deleted" (FR-036).
- Otherwise it follows feature 3's rule for an expired session: it keeps the outbox and asks the user to sign in.

## Pending invitation

`sessionStorage["muni.invitation"]` holds the token from `/invite#<token>` while the person signs in. It is removed when they join or decline, or when the invitation page shows `unavailable`. It is never written to Dexie, logged or sent anywhere except the invitation endpoints and `additionalData` at sign-in.

## Live status

The live stream does not change `useSyncStatus()`. The banner still follows push and pull ([live-updates.md](live-updates.md)).
