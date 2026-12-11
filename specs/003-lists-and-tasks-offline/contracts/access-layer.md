# Contract: access layer changes (feature 3)

This changes [feature 2's access layer contract](../../002-sign-in-and-access/contracts/access-layer.md). The policy, the actor and `protectedRoute` stay as they are; this feature adds an action, a database lookup, and a way to check one change at a time.

## New action

`list.create` joins the user actions. Any signed-in user may do it; the administrator gets nothing more.

```ts
export const userActions = ["profile.update", "admin.view", "list.create"] as const;
```

The role table in `listRules` is unchanged.

## The membership lookup

`apps/server/src/access/membership.ts` provides the `MembershipLookup` that feature 2 left open:

```ts
export function membershipLookup(db: Db): MembershipLookup;
```

It returns the user's role on the list, or `null` when there is no membership, the membership is deleted, or the list is deleted. The lookup is a primary key read on `membership (list_id, user_id)` joined with `list`.

It also provides `visibleListIds(db, userId): string[]`: the lists where the user has a membership, including deleted lists, so their deletion reaches the device. The pull and every later query that lists a user's data use this function, so the rule lives only in the access layer.

## Checking one change

`POST /api/sync/push` is declared `signedIn`. For each change, the sync service calls

```ts
decide(actor, actionFor(change), listId ? { listId, lookup } : undefined)
```

with the mapping in [sync-api.md](sync-api.md#change-types). For a task change, the list is the task's `list_id` on the server, never a list ID sent by the app. A `task.create` uses the `listId` in the change.

- `{ allow: false }` makes the change `rejected` with `forbidden`, or `not_found` when the list or task does not exist.
- The batch carries on.
- The log line has the change type, the outcome and the reason, never the list or task content.

`GET /api/sync/pull` is `signedIn`, and reads only the lists returned by `visibleListIds`. `GET /api/lists/:listId/completed` is declared `{ list: "list.view", listId: (c) => c.req.param("listId") }` with the database lookup.

## Tests (SV-05, FR-039)

- **Policy**: `list.create` for a signed-in user, the administrator and no session.
- **Push, for each change type**: owner, editor (with a membership row made by the test) and non-member. The result must follow the role table; for example, an editor's `list.delete` is `forbidden`, and a non-member's `task.update` is `forbidden` with no `current` row.
- **Pull**: a user gets nothing from another user's lists, and the administrator gets nothing from lists they are not a member of.
- **Completed tasks**: `200` for owner and editor, `403` for non-member and for a list ID that does not exist.
- **Routes**: the route test from feature 2 still fails on any `/api` route without a declaration.
