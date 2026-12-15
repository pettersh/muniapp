# Contract: access for the admin page (feature 7)

This changes [feature 2's](../../002-sign-in-and-access/contracts/access-layer.md), [feature 4's](../../004-sharing-and-real-time/contracts/access-layer.md) and [feature 6's](../../007-reminders-and-push/contracts/access-layer.md) access layer contracts. The role table, the list rules and every existing action stay.

## New user action

| Action | Who | Target |
| --- | --- | --- |
| `user.block` | Only the administrator (`actor.isAdmin`) | Any user other than the administrator. The handler refuses the administrator with `409 administrator` |

`user.block` is added to `userActions` in `apps/server/src/access/policy.ts`. `decide` allows it only when `actor.isAdmin`, like `admin.view`.

## Declaring the routes

`Access` in `apps/server/src/access/routes.ts` gains a variant:

```ts
type Access =
  | "public" | "signedIn" | "admin"
  | { list: ListAction; listId: (c: Context<AppEnv>) => string }
  | { user: UserAction };
```

`{ user: action }` runs `decide(actor, action)`. The route test that compares every Hono route with its declaration covers the new routes ([research R12](../research.md#r12-access-one-new-user-action-admin-only)).

| Route | Access |
| --- | --- |
| `GET /api/admin` | `"admin"` (`admin.view`) |
| `GET /api/admin/usage` | `"admin"` (`admin.view`) |
| `PUT /api/admin/users/:userId/block` | `{ user: "user.block" }` |
| `DELETE /api/admin/users/:userId/block` | `{ user: "user.block" }` |
| `GET`, `POST /api/admin/allowlist`, `DELETE /api/admin/allowlist/:id` | `"admin"`, unchanged |

## The actor

The actor middleware (`actor.ts`) changes in two ways:

- **A blocked user is no actor**: when `getSession` returns a user with `blockedAt` set, and the user is not the administrator, the request has `actor = null` and `session.state = "none"`. This is defence in depth: blocking deletes the sessions ([research R3](../research.md#r3-refusing-sign-in-better-auths-session-hook)).
- **Last active**: for a confirmed actor whose `lastActiveAt` is more than 1 hour old, it writes `user.last_active_at = now` through the write gate, and ignores `WriteNotAllowedError` ([research R8](../research.md#r8-last-active-at-most-once-an-hour-from-the-actor-middleware)).

The live stream's session check every 5 minutes (feature 4) needs no change: a blocked user's stream is closed at once by `hub.closeUser`, and a stream on another instance during a handover finds the session gone at its next check.

## The administrator and lists

Nothing in this feature calls a list action. Being the administrator still changes no list decision (feature 2 FR-026). Neither the admin page nor the Usage and health page links to a list.

## Notifications

`liveSubscriptionsFor` returns no device of a blocked user, and the sender settles a blocked user's due reminders as `skipped` ([research R5](../research.md#r5-no-notifications-to-a-blocked-user)). The list notifications (feature 6 NO-02) use the same function, so a blocked member gets none.

## Invitations

An invitation whose creator is blocked is `unavailable` for every use: the invite page's check, joining as an existing user, and creating an account ([research R6](../research.md#r6-invitation-links-from-a-blocked-user-stop-working)).

## Tests

`apps/server/tests/integration/admin-access.test.ts` runs every action of this feature as each actor, and the access table test lists the new routes (FR-019, SC-005):

| Action | Administrator | User | Blocked user | No session |
| --- | --- | --- | --- | --- |
| `GET /api/admin` | 200 | 403 | 401 | 401 |
| `GET /api/admin/usage` | 200 | 403 | 401 | 401 |
| `PUT …/users/:id/block` (another user) | 200 | 403 | 401 | 401 |
| `PUT …/users/:id/block` (the administrator) | 409 | 403 | 401 | 401 |
| `DELETE …/users/:id/block` | 200 | 403 | 401 | 401 |
| Sign in | allowed | allowed | `account_blocked` | — |
| Open another user's list after using the admin page | 403 | 403 | 401 | 401 |
| Use an invitation the blocked user created | — | `unavailable` | — | `unavailable` |

The blocked user's column is tested with a cookie from a session made before the block, which must answer `401` after it. The same tests check that the answers of `GET /api/admin` and `GET /api/admin/usage` hold none of the list and task names in the test data (SC-004).
