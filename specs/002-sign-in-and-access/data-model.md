# Data model: Sign-in and access

Feature 2 adds five tables to the SQLite database, in one Drizzle migration (`apps/server/drizzle/0001_sign_in.sql`). Four belong to Better Auth: `user`, `session`, `account` and `verification`. Their core columns are fixed by Better Auth 1.7, and its schema check fails if one is missing ([research R7](research.md#r7-keeping-microsofts-data-out-of-the-database)). The fifth, `sign_in_handoff`, belongs to the sign-in handoff ([R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone)).

All IDs are UUIDs made in the app (ADR-011, `generateId: "uuid"`). All times are stored as integers, milliseconds since the epoch, which is how Better Auth's Drizzle schema for SQLite stores them. Every write goes through the write gate ([R8](research.md#r8-every-write-through-the-write-gate)).

The names follow Better Auth's camelCase fields, stored in snake_case columns. The table name `user` is kept as Better Auth's default.

## User (table `user`)

One person with an account in this installation. This is the requirements' *User* entity.

| Field | Type | Rules |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `email` | text, unique | Stored in lower case. Kept up to date with Microsoft at each sign-in. |
| `emailVerified` | boolean | Always `true`: Microsoft has checked personal-account addresses ([R6](research.md#r6-linking-a-new-sign-in-account-to-an-existing-user)) |
| `name` | text | The display name: 1–50 characters after trimming, counted in code points. Set from Microsoft when the account is created, and then only by the user (FR-018). |
| `image` | text, nullable | Always null. Required by Better Auth; the app has no profile pictures (AC-04). |
| `language` | text, nullable | `nb` or `en`. Null until the user picks a language (spec clarification 2). |
| `registeredVia` | text | `admin` or `allowlist` (later also `invitation`). Set once, when the account is created (FR-017). |
| `lastActiveAt` | timestamp, nullable | Set when a session is created or refreshed, at most once a day per device ([R16](research.md#r16-last-active)) |
| `createdAt`, `updatedAt` | timestamp | Set by Better Auth |

`language`, `registeredVia` and `lastActiveAt` are Better Auth `additionalFields` with `input: false`, so no Better Auth endpoint lets the client set them. `language` and `name` are changed only through `PATCH /api/me` ([contracts/http-api.md](contracts/http-api.md)).

**Not in this feature**: `blockedAt` (AC-14, feature 7), `deletedAt` (AC-05, feature 4) and `invitedBy` (feature 4). They come with their migrations in those features.

## Account: sign-in identity (table `account`)

Links a user to one account at a sign-in provider. This is the requirements' *AuthIdentity* entity.

| Field | Type | Rules |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `userId` | UUID → `user.id` | One user can have several identities |
| `providerId` | text | `microsoft` (later also `google` and `apple`) |
| `accountId` | text | The provider's ID for the person. For Microsoft this is `oid`. Unique together with `providerId`. |
| `accessToken`, `refreshToken`, `idToken` | text, nullable | Always null: removed by hooks on every create and update ([R7](research.md#r7-keeping-microsofts-data-out-of-the-database)) |
| `accessTokenExpiresAt`, `refreshTokenExpiresAt`, `scope` | nullable | Unused |
| `password` | text, nullable | Always null (AC-08). Better Auth's core table has it for its own email-and-password sign-in, which Muni does not turn on. Its schema check requires every core column, so it cannot be dropped. |
| `createdAt`, `updatedAt` | timestamp | |

## Session (table `session`)

One signed-in device.

| Field | Type | Rules |
| --- | --- | --- |
| `id` | UUID | Primary key |
| `token` | text, unique | The value in the session cookie. Never logged. |
| `userId` | UUID → `user.id` | |
| `expiresAt` | timestamp | 90 days after the last refresh. Moved forward when the session is used and more than a day has passed since the last refresh ([R4](research.md#r4-sessions-90-days-from-last-use-sign-out-sign-out-everywhere)). |
| `confirmedAt` | timestamp, nullable | Null until the sign-in is confirmed in the browser that started it, or with a handoff code ([R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone)). An unconfirmed session counts as no session. |
| `ipAddress`, `userAgent` | text, nullable | Always null: cleared by a hook (NF-13) |
| `createdAt`, `updatedAt` | timestamp | |

**Lifecycle**:

```text
created (unconfirmed) ──confirm in same browser──▶ confirmed ──used──▶ confirmed (expiry moved forward)
        │                                              │
        └──callback in another cookie store──▶ deleted  ├──sign out────────────────▶ deleted
                                                       ├──sign out on all devices──▶ all of the user's sessions deleted
                                                       └──90 days without use──────▶ expired (deleted when next read)
```

Sessions are deleted, not kept with `deletedAt`. They are not synced to devices and hold no user content, so ADR-011's rule for deleted rows does not apply to them. An unconfirmed session that is never confirmed expires after 10 minutes: its `expiresAt` is set to the handoff's expiry when it is created.

## Verification: OAuth state (table `verification`)

Better Auth's table for short-lived values. In this feature it holds only the OAuth state of a sign-in in progress: the PKCE verifier, the callback URL and the expiry (10 minutes). Each row is used once. Rows are deleted when used or when they expire.

| Field | Type |
| --- | --- |
| `id` | UUID |
| `identifier` | text |
| `value` | text |
| `expiresAt`, `createdAt`, `updatedAt` | timestamp |

## SignInHandoff: sign-in handoff (table `sign_in_handoff`)

Carries a sign-in back to the app when Microsoft's callback lands in another cookie store, as in the iPhone sheet ([R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone)).

| Field | Type | Rules |
| --- | --- | --- |
| `id` | UUID | Primary key. Sent in the callback URL. |
| `secretHash` | text | SHA-256 of the random secret (32 bytes) in the `muni.handoff` cookie. The secret itself is never stored. |
| `returnTo` | text | The app path to go to after sign-in. Must start with `/` and not `//`. |
| `userId` | UUID → `user.id`, nullable | Set when the callback lands in another cookie store |
| `codeHash` | text, nullable | SHA-256 of the handoff ID plus the 6-digit code. Set together with `userId`. |
| `attempts` | integer | Wrong code attempts. At 5, the handoff is deleted. |
| `expiresAt` | timestamp | 10 minutes after it was started |
| `createdAt` | timestamp | |

**States**:

```text
started ──callback, same cookie store──▶ (session confirmed, row deleted)
   │
   ├──callback, other cookie store──▶ code_needed ──right code──▶ (new confirmed session, row deleted)
   │                                       ├──5 wrong codes──▶ (row deleted)
   └──10 minutes──────────────────────────────┴──▶ expired (row deleted when next read, or at start)
```

Rows are deleted once used, so the table holds only sign-ins in progress. Expired rows are deleted when the server starts and when a handoff is read.

## Derived values (not stored)

| Value | Rule |
| --- | --- |
| Administrator | `user.email` equals `ADMIN_EMAIL` after trimming and lower-casing, checked on each request (FR-013, FR-025) |
| On the allowlist | The normalised email is in `ALLOWED_EMAILS` ([R5](research.md#r5-who-may-create-an-account)) |
| Initials | The first letter of the first and last words of `name`, in upper case. A single word gives one letter, and nothing usable gives `?`. Built in `packages/shared` so app and server agree. |
| Language in use | `user.language` if it is set, otherwise the device language |

## Membership roles (used by the access layer, no table yet)

The access layer decides on the roles `owner` and `editor` ([R13](research.md#r13-the-access-layer)). It reads them through a `MembershipLookup` interface. The `membership` table comes with lists in feature 3, together with the version of the lookup that reads it.

## Changes to `docs/requirements.md`

None. The data model in section 10 already has `display_name`, `language`, `registered_via`, `last_active_at` and *AuthIdentity*. Better Auth's names map to them as follows:

| Requirements | This feature |
| --- | --- |
| `display_name` | `name` |
| AuthIdentity `provider` | `account.providerId` |
| AuthIdentity `external_id` | `account.accountId` |
