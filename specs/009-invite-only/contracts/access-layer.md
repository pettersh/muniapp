# Contract: access for invite only (feature 7b)

How the shared access layer (ADR-009, feature 2's [access-layer.md](../../002-sign-in-and-access/contracts/access-layer.md)) covers this feature. Decisions: [research R14](../research.md#r14-access-the-join-pass-in-the-access-layer-and-three-admin-actions).

## New user actions

`userActions` in `apps/server/src/access/policy.ts` gains three actions, allowed only for the administrator:

| Action | Covers |
| --- | --- |
| `joinRequest.decide` | Approving and declining a request |
| `muniInvitation.manage` | Creating, listing and revoking invitations to Muni |
| `installation.update` | Changing the user limit, the switch for requests without a backer, and the "Run by" text |

`admin.view` still covers reading the admin page's data, now including `GET /api/admin/requests` and `GET /api/admin/settings`.

The administrator still has no list action on lists they are not a member of (FR-018 of feature 7).

## The requester

A person without an account who holds a valid join pass is a **requester**. They are never an actor:

- `c.get("actor")` stays null;
- every route with `signedIn`, `admin`, `{ list }` or `{ user }` access still answers `401 not_signed_in` to them (FR-030).

`apps/server/src/access/join-pass.ts`:

- `readJoinPass(c)` checks the cookie's signature, shape and expiry, and returns the pass or null;
- `fingerprintOf(subject)` gives the identity fingerprint.

The policy gains one pure function:

```ts
export type Requester = { fingerprint: string; own: boolean } | null;
export type RequesterAction = "joinRequest.own" | "join.accept";

export function decideRequester(requester: Requester, action: RequesterAction): Decision;
```

| Action | Allowed when |
| --- | --- |
| `joinRequest.own` | There is a requester. This covers reading, making and withdrawing their own request |
| `join.accept` | There is a requester, with `own` set |

There is no action on another person's request. The handlers find the request only by `requester.fingerprint`, never by an ID from the client.

## Declaring the routes

`Access` in `routes.ts` gains `"joinPass"`. Its guard:

- calls `readJoinPass`;
- puts the requester in the context (`c.set("requester", …)`);
- answers `401 not_signed_in` when `decideRequester(requester, "joinRequest.own")` refuses.

| Method and path | Access |
| --- | --- |
| `GET /api/join` | `joinPass` |
| `POST /api/join/request` | `joinPass` |
| `DELETE /api/join/request` | `joinPass` |
| `DELETE /api/join` | `public`. It only clears the cookie |
| `GET /api/about` | `public`. `adminName` only with an actor |
| `POST /api/muni-invitations/lookup` | `signedIn` |
| `GET /api/admin/requests` | `admin` |
| `POST /api/admin/requests/:id/approve` | `{ user: "joinRequest.decide" }` |
| `POST /api/admin/requests/:id/decline` | `{ user: "joinRequest.decide" }` |
| `GET /api/admin/invitations` | `{ user: "muniInvitation.manage" }` |
| `POST /api/admin/invitations` | `{ user: "muniInvitation.manage" }` |
| `DELETE /api/admin/invitations/:id` | `{ user: "muniInvitation.manage" }` |
| `GET /api/admin/settings` | `admin` |
| `PATCH /api/admin/settings` | `{ user: "installation.update" }` |

The route test from feature 2 still checks that every `/api` route Hono has is declared.

`POST /api/auth/join/accept` is a Better Auth endpoint, like the handoff's. Such endpoints sit behind `/api/auth/*`, which is declared `public`. Its handler calls `readJoinPass`, and then `decideRequester(requester, "join.accept")`, as its first steps. The access tests cover it as if it were declared.

## Who creates an account

`FR-001` is enforced in exactly three places, and the tests try each way around them (SC-001):

1. **Better Auth's user create hook.** It allows the administrator and the allowlist, and refuses everyone else with `join_needed`.
2. **The approval transaction** (`POST /api/admin/requests/:id/approve`). Only the administrator can reach it.
3. **The join plugin's `accept`.** It needs an `own` pass and an `active` invitation to Muni, which only the administrator can create.

No other code writes to `user`, except updates to existing rows and account deletion.

## Real-time messages

Unchanged. A requester has no live stream, since `/api/live` needs an actor. Approval notifies the list's members through `hub.notify`, as accepting an invitation does.

## Tests

`apps/server/tests/integration/invite-only-access.test.ts` runs every route above, and `POST /api/auth/join/accept`, for each role:

| Role | Has |
| --- | --- |
| Administrator | A session |
| Owner | A session, and owns a list |
| Editor | A session, and edits that list |
| Requester | A valid pass and an open request |
| Person without an account or request | A valid pass, no request |
| Blocked user | Blocked by the administrator |
| Visitor | No session, no pass |

It checks every status against the table above, and that:

- **no one but the administrator can create an account** without an approved request:
  - a forged or changed pass is refused;
  - a pass past its time is refused;
  - an approve call from a non-administrator is refused;
  - a list invitation alone never creates an account;
  - `accept` with a pass that is not `own` is refused (SC-001);
- **a requester reaches no list, task, member, My Day, reminder, push or admin route** (FR-030);
- **a requester cannot read or withdraw another person's request**, even with that request's ID in the path or body;
- **a person with both a session and a pass** is a user on user routes, and a requester on join routes.

`apps/server/tests/unit/access/policy.test.ts` covers the three new actions and `decideRequester` in its table.
