# Contract: access layer changes (feature 4)

This changes [feature 3's access layer contract](../../003-lists-and-tasks-offline/contracts/access-layer.md). The list actions and the role table already hold every action this feature needs: `member.invite`, `member.remove`, `list.transferOwnership` and `list.leave`. This feature adds two user actions, rules about the target member, and checks for live events.

## New user actions

```ts
export const userActions = [
  "profile.update", "admin.view", "list.create", "invitation.use", "account.delete",
] as const;
```

- **`invitation.use`**: any signed-in user. The token itself proves the right to see and use one invitation. The invitation service checks the token, and the access layer checks that the user is signed in.
- **`account.delete`**: any signed-in user, for their own account only. The route takes no user ID.
- **The allowlist routes** are declared `admin`, which uses `admin.view` as the admin page does.

## Rules about the target member

The policy decides what the *actor* may do. These checks belong to the member service, after `decide`, and are covered by the same tests:

| Action | Target rule |
| --- | --- |
| `member.remove` | The target is an active member and is not the owner |
| `list.transferOwnership` | The target is an active editor of the same list |
| `member.invite`, revoking | The invitation belongs to the list in the path |

## Membership lookup and visible lists

- **`membershipLookup`** is unchanged. A deleted membership, or a deleted list, gives `null`, so a removed member is refused at once (SH-06, FR-012, FR-014).
- **`visibleListIds`** is unchanged. A new function, `ownEndedMemberships(db, userId, since)`, gives the user's own membership rows that ended after `since`. The pull uses it so that the device learns of the removal ([research R6](../research.md#r6-members-leaving-removal-and-how-a-device-learns-of-it)).
- **`liveLookup(db)`** is `membershipLookup` without the list's `deleted_at` check: a member whose membership is active keeps their role while the list is deleted. It matches `visibleListIds`, which includes deleted lists so that a deletion reaches devices. Only the live hub uses it, so that a list's deletion reaches its members live (FR-019, FR-024).
- **`peopleFor(db, userId)`** gives the people the pull sends. It lives in `access/membership.ts` because it decides whose names a user may see: members of lists the user can see, now or before.

## Live events

The live hub calls `decide(actor, "list.view", { listId, lookup })` for each stream and each list in an event, as described in [live-updates.md](live-updates.md#recipients). The lookup it passes is `liveLookup` (below). Every live message goes through this check; there is no message outside it.

## Tests (SV-05, FR-046, SC-010)

The test actors are:

- **owner**;
- **editor**: a member who joined through an invitation in the test;
- **non-member**;
- **removed member**: a former editor whose membership has `deleted_at`;
- **administrator**, who is not a member;
- **no session**.

| Area | What is tested |
| --- | --- |
| Policy | `invitation.use` and `account.delete` for each actor, and the four list actions in the role table, with a removed member counted as a non-member |
| Every new route | The expected status for each actor. For example, an editor gets `403` on invitations, removal and transfer, an owner gets `403` on leave, and a non-member and a removed member get `403` on all of them |
| Target rules | Removing the owner, transferring to a non-member, transferring to a removed member, and revoking another list's invitation are all refused |
| Push | A removed member's change to the list is `forbidden` |
| Pull | A removed member gets their own ended membership and nothing else about the list |
| Live | An event about list L reaches the owner's and the editor's streams. It does not reach a non-member's, the administrator's, or a removed member's, from the moment of removal. An event about deleting list L reaches its members |
| Allowlist | Only the administrator gets `200`. Everyone else gets `403`, and no session gets `401` |
| Routes | The route test from feature 2 still fails on any `/api` route without a declaration, `GET /api/live` included |
