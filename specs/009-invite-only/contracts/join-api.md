# Contract: joining Muni (feature 7b)

This contract covers how a person without an account asks to join, sees their request, and joins through an invitation to Muni. It also covers the changes to sign-in, the public "About" answer, and the owner's view of list invitations. The administrator's side is in [admin-api.md](admin-api.md).

The shared rules of feature 2's [http-api.md](../../002-sign-in-and-access/contracts/http-api.md) apply:

- JSON bodies, checked with the schemas in `packages/shared`;
- the origin check on every request that changes something;
- `401 not_signed_in` and `403 forbidden` as refusals;
- logs that hold outcomes only.

The schemas live in `packages/shared/src/api/join.ts`.

## The join pass

A signed cookie that says who a person without an account is ([research R1](../research.md#r1-the-join-pass-who-a-person-without-an-account-is)).

| | |
| --- | --- |
| Name | `__Secure-muni.join` with HTTPS, otherwise `muni.join` |
| Attributes | `HttpOnly; SameSite=Lax; Path=/api; Max-Age=1800` |
| Value | `<base64url JSON>.<base64url HMAC-SHA256>` |
| Fields | `s` subject, `n` name, `e` email, `i` list invitation ID or null, `m` invitation to Muni ID or null, `o` own (boolean), `x` expiry (ms) |
| Key | HKDF-SHA256 of `BETTER_AUTH_SECRET`, label `muni join pass` |

Rules:

- **Only the server writes the pass.** It is set in the sign-in callback (see the next section), or by the handoff's status.
- **A pass that fails the check counts as none.** That is a pass with a wrong signature, a wrong shape, or one past `x`.
- **It is cleared** by "No thanks" (`DELETE /api/join`), and by joining (`POST /api/auth/join/accept`).
- **Its value is never logged**, nor are its fields.

## Sign-in: what changes

### A person without an account is refused with `join_needed`

Microsoft's callback for a person who is neither the administrator nor on the allowlist, and who has no account:

1. The callback sets the join pass in the browser where the callback landed. The pass carries:
   - the list invitation (`i`) or invitation to Muni (`m`) that the sign-in carried, if it was usable;
   - `o` set when that browser holds the handoff cookie of the sign-in.
2. When the browser holds another handoff's cookie, or none, the callback stores an `own` pass in that handoff's `join_pass`.
3. The callback redirects to `/sign-in?error=join_needed`.

No `user`, `account` or `session` row is written. The log line is `{ outcome: "rejected", reason: "join_needed" }`, which also answers AD-08.

`not_invited` is no longer sent. The code stays in `signInErrorCodes`, for links already shown.

### The sign-in carries an invitation to Muni

`POST /api/auth/sign-in/social` takes `additionalData.muniInvitation`, a token, besides feature 4's `additionalData.invitation`. Better Auth's `before` hook works on it as it does on a list invitation:

- the token is taken out of the body;
- when the invitation is usable, its ID goes into the OAuth state as `muniInvitationId`;
- the token is never stored.

### The handoff's new state

`GET /api/auth/handoff/status` gains `{ state: "join" }`, for a handoff with `join_pass`. With that answer, the server:

- sets the join pass from `join_pass` as this browser's cookie;
- deletes the handoff;
- clears the handoff cookie.

`handoffStatusResponse` in `packages/shared` gains `join`. The app's code entry, on `join`, ends the sign-in and opens `/join`.

## `GET /api/join`

**Access**: `joinPass`. Without a valid pass the answer is `401 not_signed_in`.

**Answer** `200`, one of the states below. The server works the state out in this order, and answers the first that holds:

| `state` | When | Other fields |
| --- | --- | --- |
| `member` | A live account has the pass's subject or email address | – |
| `welcome` | The pass's `m` names an invitation to Muni that is still `active` | `inviterName`: the administrator's display name. `own`: the pass's `o` |
| `waiting` | The person has an open request that has not run out | `requestedAt`, `expiresAt`, `backed` (boolean) |
| `declined` | A request of theirs was declined less than 30 days ago | `canAskAgainAt` |
| `expired` | A request of theirs expired less than 30 days ago | `canAskAgainAt` |
| `ask` | The pass's `i` names a list invitation that is `active` and unclaimed | `via: { kind: "list", inviterName, listName }` |
| `ask` | Requests without a backer are on, and fewer than 10 are open | `via: { kind: "none" }`. `invitationGone: true` when the pass carried an `i` that no longer works |
| `closed` | Otherwise | `reason`: `off` or `full`. `invitationGone` as above |

Every answer also has `runBy` (string or null) and `email`. `email` is the pass's address, so the person can see which account they signed in with.

The answer never holds the administrator's name or email address, except `inviterName` in `welcome` (FR-003).

## `POST /api/join/request`

**Access**: `joinPass`.

**Body** (strict): `{ message?: string }`. The message is trimmed, and is 0–280 characters, counted in code points. An empty message is stored as null.

**Effect**: one transaction, which works out the state as in `GET /api/join`:

- In `ask` with `via.kind = "list"`: set the invitation's `used_at`, and insert an `open` request with `invitation_id` ([research R6](../research.md#r6-a-backed-request-holds-the-invitation)).
- In `ask` with `via.kind = "none"`: count the open requests without a backer again, inside the transaction, and insert an `open` request without `invitation_id`.
- In any other state, change nothing.

After the commit, the administrator gets a `joinRequest` notification ([research R9](../research.md#r9-notifications-to-the-administrator-and-to-the-backer)).

**Answers**:

| Status | Body | When |
| --- | --- | --- |
| `201` | The `waiting` state, as in `GET /api/join` | Created |
| `409` | `{ error: "not_allowed", state }`, with the current state | Any state but `ask`, such as a request already waiting, a link someone else just used, or the limit just reached |
| `400` | `{ error: "invalid", issues }` | The body failed the schema |

Log: `{ outcome: "created" | "not_allowed", backed }`, under "join request".

## `DELETE /api/join/request`

**Access**: `joinPass`.

**Effect**: withdraws the person's open request, found by the pass's fingerprint. In one transaction it:

- sets the request to `withdrawn`, and clears its personal data and fingerprint;
- for a backed request, clears the invitation's `used_at`, so the link works again until it runs out. Revoking by the owner is the other way in, and keeps the link revoked.

**Answers**:

- `200` with the new state, which is normally `ask` or `closed`;
- `409 { error: "not_allowed", state }` when nothing was open.

## `DELETE /api/join`

**Access**: `joinPass`, or a visitor with no pass. This is "No thanks", and leaving the page.

**Effect**: clears the pass cookie. Nothing else changes, and any link stays as it was.

**Answer**: `204`.

## `POST /api/auth/join/accept`

The join plugin's endpoint, in Better Auth, next to the handoff ([research R11](../research.md#r11-the-invitation-to-muni-its-own-table-joined-through-the-pass)). It joins through an invitation to Muni.

**Needs**: a valid pass with `o` set, and with `m` naming an invitation that is `active`. It is checked by the same function as the `joinPass` access.

**Body**: none.

**Effect**: one transaction:

1. set the invitation's `used_at`, if it is still unused, revoked by no one and not past its time;
2. if a live account has the pass's email address, change nothing more, and answer `member`;
3. otherwise insert the `user` (`registered_via` `muni_invitation`, `invited_by` the link's creator) and the `account` row, set the invitation's `used_by`, and withdraw any open request of the person.

After the commit it:

- creates a confirmed session, which the session hook checks as for any sign-in;
- sets the session cookie;
- clears the pass.

**Answers**:

| Status | Body | When |
| --- | --- | --- |
| `200` | `{ ok: true }` | Joined: the person is signed in |
| `200` | `{ status: "member" }` | The address already has an account. The app sends them to sign in |
| `401` | `{ error: "not_signed_in" }` | No valid pass |
| `403` | `{ error: "forbidden" }` | The pass is not `own` |
| `409` | `{ error: "unavailable" }` | The invitation is used, revoked, past its time or unavailable |

Log: `{ outcome }` under "join accept". On success, also `{ outcome: "account_created", registeredVia: "muni_invitation" }` under "sign-in", as for every new account.

## `POST /api/muni-invitations/lookup`

**Access**: `signedIn`. Used by `/welcome` for a person who already has an account.

**Body** (strict): `{ token }`, feature 4's `invitationToken`.

**Answer** `200`: `{ status: "member" }` for every token, valid or not. A signed-in user already has access, and the link stays unused (US5 scenario 6). The route exists so the app needs no special case, and so that it says nothing about the token.

## `GET /api/about`

**Access**: `public`.

**Answer** `200`:

```json
{ "runBy": "Run by the Hvammen family", "adminName": "Petter" }
```

- `runBy`: the administrator's text, or null.
- `adminName`: the administrator's display name, only when the request has a live session. Otherwise it is null. When there is no administrator's account yet, it is null too.

`Cache-Control: no-store`, so a new text shows at once (US1 scenario 7).

## `GET /api/me`: what changes

`meResponse` gains `openJoinRequests`: the number of open requests that have not run out, for the administrator. For everyone else it is null. It defaults to null, so a `me` stored on the device before this feature still parses.

## The owner's list invitations: what changes

### `GET /api/lists/:listId/invitations`

The answer also holds used invitations whose request is `open` and has not run out. `invitationEntry` gains:

- `state`: `active` or `waiting`. It defaults to `active`, for answers from an older server.
- `requesterName`: the request's name. Only when `state` is `waiting`.

The order is unchanged: newest first.

### `DELETE /api/lists/:listId/invitations/:invitationId`

Revoking an invitation with an open request also sets the request to `withdrawn`, and clears its personal data and fingerprint, in the same transaction (FR-007). The answer is still `204`.

## Push payloads

`pushPayloadKinds` gains `joinRequest` and `joinDecided` ([research R9](../research.md#r9-notifications-to-the-administrator-and-to-the-backer)). The payload's shape is unchanged.
