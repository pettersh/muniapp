# Contract: the access layer

The one place on the server that decides what a request or a real-time message may do (SV-03, NF-11, ADR-009, constitution principle II). It lives in `apps/server/src/access/`. The design is in [research R13](../research.md#r13-the-access-layer).

## The actor

The middleware builds one actor per request:

```ts
type Actor = { userId: string; isAdmin: boolean } | null;
```

| Session | Actor |
| --- | --- |
| None, expired, or unconfirmed | `null` |
| Confirmed | `userId` of the session's user, and `isAdmin` when that user's email equals `ADMIN_EMAIL`, normalised (FR-025) |

## The decision

```ts
decide(actor, action, target?): { allow: true } | { allow: false; reason: "not_signed_in" | "forbidden" }
```

- **No actor**: a `null` actor gets `not_signed_in` for every action.
- **List actions**: the role comes from `MembershipLookup(userId, listId)`, which returns `"owner"`, `"editor"` or `null`. A `null` role is a non-member.
- **The administrator**: being administrator never changes a list decision (FR-026).

| Action | Owner | Editor | Non-member | No session |
| --- | --- | --- | --- | --- |
| `list.view` | allow | allow | forbidden | not_signed_in |
| `task.create` | allow | allow | forbidden | not_signed_in |
| `task.update` | allow | allow | forbidden | not_signed_in |
| `task.complete` | allow | allow | forbidden | not_signed_in |
| `task.delete` | allow | allow | forbidden | not_signed_in |
| `list.update` (name, color, icon) | allow | allow | forbidden | not_signed_in |
| `member.invite` | allow | forbidden | forbidden | not_signed_in |
| `member.remove` | allow | forbidden | forbidden | not_signed_in |
| `list.delete` | allow | forbidden | forbidden | not_signed_in |
| `list.transferOwnership` | allow | forbidden | forbidden | not_signed_in |
| `list.leave` | forbidden | allow | forbidden | not_signed_in |

The table is copied from section 3 of [requirements.md](../../../docs/requirements.md). The owner must transfer ownership before leaving, so `list.leave` is forbidden for the owner.

The actions that do not depend on a list:

| Action | Signed-in user | Administrator | No session |
| --- | --- | --- | --- |
| `profile.update` (own profile) | allow | allow | not_signed_in |
| `admin.view` | forbidden | allow | not_signed_in |

## Declaring routes

Every Muni route under `/api` is registered with an access declaration:

```ts
protectedRoute(app, {
  method: "patch",
  path: "/api/me",
  access: "signedIn", // "public" | "signedIn" | "admin" | { list: Action; listId: (c) => string }
  handler,
});
```

| Access | Rule |
| --- | --- |
| `public` | No check |
| `signedIn` | `actor !== null` |
| `admin` | `admin.view` |
| `{ list }` | `decide` with the list ID taken from the request |

`not_signed_in` gives `401`, and `forbidden` gives `403` ([http-api.md](http-api.md)).

**Test guard**: a unit test lists every route Hono has registered. It fails if a route under `/api` outside `/api/auth/*` lacks a declaration.

**Real-time messages**: from feature 4, they call `decide` with the same actions before a message is accepted or sent to a member.

## Tests (SV-05)

| Test | What it checks |
| --- | --- |
| `access/policy.test.ts` | Every action in both tables, for owner, editor, non-member, administrator as non-member, and no session. It runs in `pnpm test` on every change. |
| `access/routes.test.ts` | The test guard above |
| `integration/access.test.ts` | Each declared route through Hono, with no session, an unconfirmed session, a user and the administrator. Also a change from another origin, and a change without `Origin`. |
