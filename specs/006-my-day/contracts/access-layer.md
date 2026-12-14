# Contract: access for My Day (feature 5)

This changes [feature 2's](../../002-sign-in-and-access/contracts/access-layer.md) and [feature 4's](../../004-sharing-and-real-time/contracts/access-layer.md) access layer contracts. The role table and every existing rule stay.

## New user action

| Action | Who | Target |
| --- | --- | --- |
| `myDay.update` | Every signed-in user | Only the user's own `my_day_item` rows. The handler writes with `user_id = actor.userId` and never takes a user ID from the request |

`myDay.update` is added to `userActions` in `apps/server/src/access/policy.ts`, and `decide` allows it for every actor that is not `null`.

## Checks per change

| Change | Check | Note |
| --- | --- | --- |
| `myDay.add` | `withTask(ctx, taskId, "list.view", …)`: the task's list is read from the database, the actor must be a member, and `decide(actor, "list.view")` must allow | Same as `list.setTaskSort`. A non-member gets `forbidden` without `current` |
| `myDay.remove` | `decide(actor, "myDay.update")` | Works after the user lost access to the list, so a waiting removal never gets stuck |

## Reading

- The pull reads `my_day_item` only with `user_id = actor.userId`.
- No other route, answer or live event reads the table. The administrator has no access to it (FR-019).

## Live events

`LiveHub.notifyUser(userId, version)` sends to the streams whose `actor.userId === userId`, and to no others. It is the only path for My Day events. It needs no list check, because it sends only to the user who owns the data.

## Tests

The access tests in `apps/server/tests/integration/sync-access.test.ts` and the new `my-day.test.ts` cover:

| Actor | `myDay.add` on a task in list L | `myDay.remove` | Pull |
| --- | --- | --- | --- |
| Owner of L | applied | applied | own rows only |
| Editor of L | applied | applied | own rows only |
| Non-member | `forbidden`, no `current` | applied, touches only own rows | never another user's rows |
| Removed member | `forbidden` | applied | own rows, marked deleted at removal |
| Administrator, not a member | `forbidden` | applied | own rows only |
| No session | `401` | `401` | `401` |

They also check that:

- another member of L gets no live event after a `myDay.*` push;
- the task's `version` and `updated_at` are unchanged after `myDay.add` and `myDay.remove`;
- a user ID in the request body is refused by the schema (strict objects).
