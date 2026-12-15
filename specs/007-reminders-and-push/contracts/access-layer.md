# Contract: access for reminders and push (feature 6)

This changes [feature 2's](../../002-sign-in-and-access/contracts/access-layer.md), [feature 4's](../../004-sharing-and-real-time/contracts/access-layer.md) and [feature 5's](../../006-my-day/contracts/access-layer.md) access layer contracts. The role table and every existing rule stay.

## New user actions

| Action | Who | Target |
| --- | --- | --- |
| `reminder.update` | Every signed-in user | Only the user's own `reminder` rows. The handler writes with `user_id = actor.userId` and never takes a user ID from the request |
| `push.update` | Every signed-in user | Only the user's own `push_subscription` rows, and the current session |

Both are added to `userActions` in `apps/server/src/access/policy.ts`, and `decide` allows them for every actor that is not `null`.

## Checks

| Change or route | Check | Note |
| --- | --- | --- |
| `reminder.set` | `withTask(ctx, taskId, "list.view", …)`: the task's list is read from the database, the actor must be a member | A non-member gets `forbidden` without `current` |
| `reminder.remove` | `decide(actor, "reminder.update")` | Works after the user lost access to the list |
| `GET /api/push` | `signedIn`, then `decide(actor, "push.update")` | Counts only the actor's subscriptions |
| `PUT /api/push/subscription` | `signedIn`, then `decide(actor, "push.update")` | Ties the endpoint to the actor and the request's session |
| `DELETE /api/push/subscription` | `signedIn`, then `decide(actor, "push.update")` | Deletes only where `user_id = actor.userId` |

## Reading

- The pull reads `reminder` only with `user_id = actor.userId`.
- No route, answer or live event reads `push_subscription` except the three routes above, for the actor's own rows. The administrator has no access to either table (FR-012).

## The sender and the list notifications

The sender and the list notifications are server work, not requests, and have no actor. They follow the access rules by what they read:

- **A reminder** is sent only to its owner's devices, and only while the owner is an active member of the task's list, read at the time of sending through `membership` (`activeRole`), the same table `decide` reads (FR-016).
- **A list notification** goes only to the user it is about: the removed member, or the members of the deleted list as they were in the transaction that deleted it.
- **Subscriptions** are used only while their session exists and has not expired.

## Tests

The access tests in `apps/server/tests/integration/sync-access.test.ts`, `reminders.test.ts` and `push.test.ts` cover:

| Actor | `reminder.set` on a task in list L | `reminder.remove` | Pull | `/api/push` routes |
| --- | --- | --- | --- | --- |
| Owner of L | applied | applied | own rows only | own rows only |
| Editor of L | applied | applied | own rows only | own rows only |
| Non-member | `forbidden`, no `current` | applied, touches only own rows | never another user's rows | own rows only |
| Removed member | `forbidden` | applied | own rows, marked deleted at removal | own rows only |
| Administrator, not a member | `forbidden` | applied | own rows only | own rows only |
| No session | `401` | `401` | `401` | `401` |

They also check that:

- another member of L gets no live event after a `reminder.*` push, and no notification when the user's reminder is sent;
- the task's `version` and `updated_at` are unchanged after `reminder.set` and `reminder.remove`;
- a user ID in a request body is refused by the schema (strict objects);
- `DELETE /api/push/subscription` with another user's endpoint answers `204` and deletes nothing;
- a subscription moved by `PUT` from user A to user B on the same device sends A's reminders to it no more;
- a removed member gets no reminder for a task in the list, even one set before the removal and due after it;
- after signing out, the session's subscriptions are gone, and the sender sends nothing to them.
