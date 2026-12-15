# Contract: admin API (feature 7)

This changes `GET /api/admin` from feature 2, and adds `GET /api/admin/usage` and the block routes. The allowlist routes from feature 4 (`/api/admin/allowlist`) are unchanged. The shared rules of [feature 2's HTTP contract](../../002-sign-in-and-access/contracts/http-api.md) apply: JSON bodies, the origin check on writes, `401 not_signed_in` without a confirmed session, `403 forbidden` when the policy refuses, and error bodies that never echo input.

The schemas live in `packages/shared/src/api/admin.ts` (ADR-013). The server validates its answers against them in tests, and the app parses them with the same schemas.

## `GET /api/admin`

The admin page's data: the users ([research R9](../research.md#r9-one-answer-per-page-counted-when-it-is-opened)).

**Access**: `admin` (`decide(actor, "admin.view")`). See [access-layer.md](access-layer.md).

**Query**: none.

**Answer** `200`, `adminResponse`:

```ts
const adminUser = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  /** The sign-in methods linked to the account: today always ["microsoft"]. */
  methods: z.array(z.enum(["microsoft", "google", "apple"])),
  signedUpAt: z.number().int(),
  /** Null when unknown or never recorded (US1 scenario 3). */
  lastActiveAt: z.number().int().nullable(),
  /** Lists the user is a member of now, not deleted (FR-002). */
  listCount: z.number().int().nonnegative(),
  isAdmin: z.boolean(),
  via: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("admin") }),
    z.strictObject({ kind: z.literal("allowlist") }),
    z.strictObject({
      kind: z.literal("invitation"),
      /** The inviter's current display name, or null when their account is deleted. */
      inviterName: z.string().nullable(),
    }),
  ]),
  /** When the current block began, or null when the user is active. */
  blockedAt: z.number().int().nullable(),
});

export const adminResponse = z.strictObject({
  users: z.array(adminUser),
});
```

**Rules**:

- `users` holds every user that is not deleted, sorted by `signedUpAt`, newest first. The app sorts it again by name or last active when asked (FR-003), and takes the new users from it (`signedUpAt` within the last 30 days, FR-006).
- `via.kind` comes from `registered_via`. An `invitation` user whose `invited_by` is null (from before feature 4 kept it) has `inviterName: null`, shown as "a deleted user" too.
- The answer holds no list ID, list name, task title, or pair of users who share a list (FR-017). Its schema is strict, so a field added by mistake fails the tests.
- The response has `Cache-Control: no-store`.

**Log line**: `{ outcome: "ok", users: <n> }` under `admin`. No ID, name or address.

## `GET /api/admin/usage`

The Usage and health page's data: the statistics ([research R16](../research.md#r16-statistics-on-a-page-of-their-own-usage-and-health)). Feature 8 adds `health` to the answer (AD-12).

**Access**: `admin` (`decide(actor, "admin.view")`).

**Query**: `timeZone`, an IANA time zone such as `Europe/Oslo`. Optional; missing means `UTC`. A value that `Intl.DateTimeFormat` does not accept answers `400 { "error": "invalid" }`.

**Answer** `200`, `usageResponse`:

```ts
const usageStats = z.strictObject({
  users: z.strictObject({ total: count, active: count, blocked: count }),
  activeUsers: z.strictObject({ day: count, week: count, month: count }),
  lists: count,
  openTasks: count,
  completedTasks: count,
  /** Exactly 7 entries, oldest first, the last one today in `timeZone`. */
  completedPerDay: z.array(z.strictObject({ date: isoDate, count })).length(7),
  features: z.strictObject({ sharing: count, myDay: count, reminders: count }),
  devices: z.strictObject({ ios: count, android: count, desktop: count, other: count }),
});

export const usageResponse = z.strictObject({
  stats: usageStats,
});
```

`count` is a non-negative integer; `isoDate` is `YYYY-MM-DD`. What each figure counts is defined in [research R11](../research.md#r11-what-each-figure-counts).

**Rules**:

- The answer holds only counts and dates: no user, list or task, and no figure for one list or one user (FR-017, FR-030).
- The response has `Cache-Control: no-store`.

**Log line**: `{ outcome: "ok" }` under `admin`.

## `PUT /api/admin/users/:userId/block`

Blocks a user ([research R2](../research.md#r2-blocking-ends-every-session-in-the-same-transaction)).

**Access**: `{ user: "user.block" }`, which only the administrator passes.

**Body**: none (an empty body or `{}`).

**Answers**:

| Status | Body | When |
| --- | --- | --- |
| `200` | `adminUser`, with `blockedAt` set | Blocked now, or already blocked (nothing changes) |
| `404` | `{ "error": "not_found" }` | No such user, the user is deleted, or `:userId` is not a UUID |
| `409` | `{ "error": "administrator" }` | The user is the administrator (FR-015) |
| `503` | `{ "error": "unavailable" }` | This instance cannot write (ADR-022) |

**Effects**, in one write transaction: `user.blocked_at` and `blocked_by`, a new `user_block` row, and the user's `session`, `push_subscription` (by cascade) and `sign_in_handoff` rows deleted. After the commit, the user's live streams on this instance close.

**Log line**: `{ outcome: "blocked" }` or `{ outcome: "already_blocked" }`, with `sessions: <n>`, the number of sessions ended.

## `DELETE /api/admin/users/:userId/block`

Unblocks a user.

**Access**: `{ user: "user.block" }`.

**Answers**:

| Status | Body | When |
| --- | --- | --- |
| `200` | `adminUser`, with `blockedAt: null` | Unblocked now, or was not blocked |
| `404` | `{ "error": "not_found" }` | No such user, or deleted |
| `503` | `{ "error": "unavailable" }` | This instance cannot write |

**Effects**: `user.blocked_at` and `blocked_by` cleared; the open `user_block` row gets `unblocked_at` and `unblocked_by`. Nothing else: the user signs in again as usual and gets a new session.

**Log line**: `{ outcome: "unblocked" }` or `{ outcome: "not_blocked" }`.

## Sign-in refused for a blocked user

Not a new route; a new error code on existing ones (feature 2 contracts).

| Where | Answer |
| --- | --- |
| `GET /api/auth/callback/microsoft` | Redirect to `/sign-in?error=account_blocked` |
| The handoff's redeem (`POST /api/auth/handoff/redeem`, feature 2) | `403 { "error": "account_blocked" }` |

`account_blocked` is added to `signInErrorCodes` in `packages/shared/src/api/errors.ts`, and `signInErrorMessageKey` maps it to `signIn.error.blocked`.

**Log line**: `{ outcome: "rejected", reason: "account_blocked" }` under `sign-in`.

## Requests of a blocked user

Every other request of a blocked user answers as for a user with no session: `401 { "error": "not_signed_in" }`, because their sessions are gone, and the actor middleware also treats a blocked user who is not the administrator as no actor ([research R3](../research.md#r3-refusing-sign-in-better-auths-session-hook)). `GET /api/session-status?user=<id>` does not say whether a user is blocked: the app keeps its copy and asks the user to sign in, and the sign-in says why it is refused.
