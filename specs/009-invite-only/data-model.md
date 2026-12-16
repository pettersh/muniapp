# Data model: Invite only and requests to join

The changes to the server's SQLite database for feature 7b. Times are milliseconds since 1970, as in features 4 to 7. None of the new tables is synced to devices, and none of their rows is logged. The decisions behind them are in [research.md](research.md).

## join_request

A request to join (AD-11, [R5](research.md#r5-the-request-one-table-cleared-once-decided)). New.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | text, primary key | A UUID made by the server |
| `status` | text, not null | `open`, `approved`, `declined`, `withdrawn` or `expired` |
| `name` | text | The name from the sign-in, 1–50 characters. Null once not `open` |
| `email` | text | The email address from the sign-in, normalised. Null once not `open` |
| `provider` | text | `microsoft`. Null once not `open` |
| `external_id` | text | Microsoft's subject: Better Auth's `account_id`. Null once not `open` |
| `identity_fingerprint` | text | HMAC-SHA256 of `provider:external_id`, hex. Set while `open`. Null after `approved` or `withdrawn`. Kept 30 days after `declined` or `expired`, then null |
| `message` | text | 0–280 characters, counted in code points, or null. Null once not `open` |
| `invitation_id` | text, references `invitation.id` | The list invitation the request came through. Null without a backer |
| `created_at` | integer, not null | When the person asked |
| `expires_at` | integer, not null | `created_at` + 14 days |
| `decided_at` | integer | When it left `open`, by any cause |
| `decided_by` | text, references `user.id` | The administrator, for `approved` and `declined`. Null otherwise |
| `user_id` | text, references `user.id` | For `approved`: the account created, or the one that already had the address (FR-017) |

Indexes:

- `join_request_open_identity_idx`: unique on `identity_fingerprint`, where `status = 'open'`. At most one open request per person (FR-015).
- `join_request_identity_idx` on `identity_fingerprint`: the person's state, and the 30-day wait.
- `join_request_status_idx` on `status, created_at`: the queue, oldest first, and the sweep.
- `join_request_invitation_idx` on `invitation_id`: the members view's waiting invitations.

### States

```text
            ┌──────────── approve (administrator) ───────────▶ approved
            │
open ───────┼──────────── decline (administrator) ───────────▶ declined ─┐
            │                                                            │ 30 days:
            ├──── withdraw (person) or revoke (owner) ───────▶ withdrawn │ fingerprint
            │                                                            │ cleared
            └──── 14 days pass (read at once, swept hourly) ─▶ expired ──┘
```

- Every move out of `open` is one conditional update, `WHERE status = 'open' AND expires_at > now`, except expiry. The first of two decisions wins, and the second answers `409 decided`.
- A request is read as `expired` as soon as `expires_at <= now`, even while its row still says `open` ([R8](research.md#r8-expiry-read-as-expired-at-once-swept-every-hour)).
- In the same transaction as each move, `name`, `email`, `provider`, `external_id` and `message` are cleared. `identity_fingerprint` is cleared too for `approved` and `withdrawn`.

### Who may ask

A person with a valid join pass may make a request when all of these hold ([contracts/join-api.md](contracts/join-api.md#get-apijoin)):

- they have no live account with the pass's email address or Microsoft subject;
- they have no open request (by fingerprint);
- no request of theirs was declined or expired in the last 30 days (by fingerprint);
- and either:
  - the pass carries a list invitation that is still `active` and unclaimed (a backed request); or
  - requests without a backer are on, and fewer than 10 of them are open.

## muni_invitation

The administrator's invitation to Muni (AD-10, [R11](research.md#r11-the-invitation-to-muni-its-own-table-joined-through-the-pass)). New. Its rules are those of `invitation` in feature 4.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | text, primary key | A UUID made by the server |
| `token_hash` | text, not null, unique | SHA-256 of the token, hex. The token itself is never stored |
| `created_by` | text, not null, references `user.id` | The administrator |
| `created_at` | integer, not null | |
| `expires_at` | integer, not null | `created_at` + 7 days |
| `revoked_at` | integer | Set by the administrator |
| `used_at` | integer | Set when a person joins through it |
| `used_by` | text, references `user.id` | The account created |

The state is worked out as for a list invitation:

- `revoked` when `revoked_at` is set;
- `used` when `used_at` is set;
- `expired` when `expires_at <= now`;
- `unavailable` when the creator is no longer the administrator, or is blocked;
- otherwise `active`.

## installation_settings

The administrator's settings for this feature ([R12](research.md#r12-installation-settings-and-the-public-run-by-text)). New, with exactly one row.

| Column | Type | Rules |
| --- | --- | --- |
| `id` | integer, primary key | Always 1 (`CHECK (id = 1)`) |
| `user_limit` | integer, not null | 1–1,000. Default 20 (FR-023) |
| `unbacked_requests` | integer (boolean), not null | Default true (FR-019) |
| `run_by` | text | 1–80 characters after trimming, or null (FR-004). Plain text |
| `updated_at` | integer, not null | |
| `updated_by` | text, references `user.id` | Null until the administrator changes something |

## invitation

Feature 4's list invitation. No new column. What changes:

- **Asking from it** sets `used_at`, with `used_by` null, while the request is open ([R6](research.md#r6-a-backed-request-holds-the-invitation)). When the request is approved, `used_by` is set to the new account.
- **Revoking it** while its request is open withdraws the request in the same transaction.
- **The person withdrawing** their request clears `used_at` again, so the link works until it runs out ([contracts/join-api.md](contracts/join-api.md#delete-apijoinrequest)).
- **A decline or expiry** leaves `used_at` set: the link is spent.
- **`claimed_by`** is no longer set. Links claimed before this feature keep their value.

## user

Better Auth's `user`, extended in features 2 to 7. No new column. What changes ([R15](research.md#r15-how-users-got-in)):

- `registered_via` gains `request` and `muni_invitation`, besides `admin`, `allowlist` and `invitation`.
- `invited_by` is the backer for `request` (null without a backer), and the link's creator for `muni_invitation`.
- A user created by approval or by an invitation to Muni is written by Muni, not by Better Auth's adapter ([R7](research.md#r7-approval-creates-the-user-and-the-microsoft-account-row)). It has `email_verified` true, no picture until the first sign-in, and the defaults of every other column.

## account

Better Auth's `account`. No new column. An approved request, or a join through an invitation to Muni, inserts a row with:

- `provider_id` `microsoft`;
- `account_id` the subject;
- `user_id` the new user;
- no tokens (`access_token`, `refresh_token` and `id_token` null, as feature 2 requires).

## sign_in_handoff

Feature 2's handoff. One new column:

| Column | Type | Rules |
| --- | --- | --- |
| `join_pass` | text | The signed join pass for the app that started the sign-in, with `own` set ([R3](research.md#r3-the-pass-reaches-the-app-through-the-handoff)). Set only when the callback refused a person and landed in another cookie store. Deleted with the handoff, which lives at most 10 minutes |

## The join pass (a cookie, not a table)

The join pass lives on the person's device, as described in [R1](research.md#r1-the-join-pass-who-a-person-without-an-account-is) and [contracts/join-api.md](contracts/join-api.md#the-join-pass). The server keeps nothing of it, except while it waits in `sign_in_handoff.join_pass`.

## Read only: the decision support

Counted from `user`, `join_request`, `invitation`, `membership` and `installation_settings` when the requests are read ([R10](research.md#r10-decision-support-counted-when-shown-judged-by-one-shared-function)). Nothing is stored for them.

## Migration

`apps/server/drizzle/0007_invite_only.sql`, generated by drizzle-kit from `schema.ts`, then extended by hand with the settings row:

1. `CREATE TABLE join_request`, with its indexes.
2. `CREATE TABLE muni_invitation`.
3. `CREATE TABLE installation_settings`, then `INSERT INTO installation_settings (id, user_limit, unbacked_requests, run_by, updated_at) VALUES (1, 20, 1, NULL, <now>)`.
4. `ALTER TABLE sign_in_handoff ADD COLUMN join_pass text`.

It only adds tables and a column, so it needs no table rebuild. A unit test runs it on a database from feature 7, and checks that:

- users, lists, invitations and the allowlist are unchanged;
- the settings row has its defaults.

## Requirements section 10

Updated with this plan:

- **Invitation**: `list_id` is no longer optional. The invitation to Muni is its own entity.
- **MuniInvitation** (new): `id`, `token_hash`, `created_by`, `created_at`, `expires_at`, `revoked_at`, `used_at`, `used_by`.
- **JoinRequest**: gains `expires_at` and `user_id`.
- **InstallationSettings** (new): `user_limit`, `unbacked_requests`, `run_by`.
- **User**: `registered_via` gains `request` and `muni_invitation`.
