# Contract: HTTP endpoints (feature 4)

This adds to [feature 2's HTTP contract](../../002-sign-in-and-access/contracts/http-api.md) and [feature 3's sync contract](../../003-lists-and-tasks-offline/contracts/sync-api.md). Their shared rules apply unchanged:

- request and response bodies are checked with Zod schemas in `packages/shared/src/api/`;
- the same error bodies;
- the origin check on every change;
- `Cache-Control: no-store`;
- a request log with only the route pattern, the status and the duration.

Every write runs in one transaction through the write gate. A closed gate gives `503 unavailable`. A write that changes synced rows raises their `version` and notifies the live hub ([live-updates.md](live-updates.md)).

The access column refers to [access-layer.md](access-layer.md).

## Invitations

### `POST /api/lists/:listId/invitations` (list: `member.invite`)

Creates an invitation (FR-001, FR-003). Takes no body.

```json
{ "id": "inv1…", "token": "Qm9…43 chars", "expiresAt": 1766700000000 }
```

The app builds the link `<origin>/invite#<token>`. The token is returned only here, and never again.

- A list that is not on the server, or is deleted, gets `403 forbidden`, as any list the user cannot act on. The app checks first that no `list.create` for the list is still waiting in the outbox (FR-002).

### `GET /api/lists/:listId/invitations` (list: `member.invite`)

The active invitations, newest first (FR-010):

```json
{ "invitations": [{ "id": "inv1…", "createdAt": 1766095200000, "expiresAt": 1766700000000 }] }
```

### `DELETE /api/lists/:listId/invitations/:invitationId` (list: `member.invite`)

Revokes the invitation. Answers `204` whether or not it was active. An ID that is not an invitation to this list gets `404 not_found`.

### `POST /api/invitations/lookup` (signedIn, `invitation.use`)

```json
{ "token": "Qm9…" }
```

| Answer | When |
| --- | --- |
| `{ "status": "valid", "listName": "Groceries", "inviterName": "Anna" }` | Active, and not claimed by another account. The names are as they are now (spec edge case) |
| `{ "status": "member", "listId": "l1…" }` | The user is already an active member of the token's list, whatever the link's state (FR-009) |
| `{ "status": "unavailable" }` | Used, expired, revoked, claimed by another account, its list deleted, or unknown (FR-008) |

### `POST /api/invitations/accept` (signedIn, `invitation.use`)

`{ "token": "…" }`. When the invitation is still valid, the server:

- creates or revives the membership as `editor` (SH-04);
- sets `used_at` and `used_by`;
- answers `{ "listId": "l1…" }`.

The two other answers are `{ "status": "member", "listId": … }` when the user is already a member, and `409 { "error": "unavailable" }` when the link no longer works. Two accepts racing for one link: the first wins, and the second gets `unavailable`.

### `POST /api/invitations/decline` (signedIn, `invitation.use`)

`{ "token": "…" }`. Leaves the link unused (FR-007). The answer is one of:

| Answer | When |
| --- | --- |
| `{ "accountDeleted": false }` | Any user who had an account before the invitation |
| `{ "accountDeleted": true }` | The account was created through this link and has no memberships. The account is deleted as in `DELETE /api/me`, the claim is cleared, and the session cookie is removed ([research R5](../research.md#r5-carrying-the-invitation-through-sign-in-and-creating-the-account)) |

### Sign-in with an invitation (changed)

`POST /api/auth/sign-in/social` takes `additionalData: { invitation: "<token>" }`. A `hooks.before` middleware checks the token. When the invitation is active and not claimed, the middleware adds `{ invitationId }` to the OAuth state's `serverContext`. An unusable token is ignored, so the sign-in goes on as without an invitation. The user-create hook may then create the account with `registeredVia: "invitation"` (research R5).

## Members

### `DELETE /api/lists/:listId/members/:userId` (list: `member.remove`)

Removes an editor (SH-06, FR-012). The membership gets `deleted_at` and `removed_by`.

| Answer | When |
| --- | --- |
| `204` | The editor was removed |
| `400 { "error": "invalid" }` | `userId` is the owner |
| `404 not_found` | `userId` is not an active member |

### `POST /api/lists/:listId/leave` (list: `list.leave`)

Ends the caller's own membership, with `removed_by` null (SH-07, FR-015), and answers `204`. An owner gets `403 forbidden` from the policy (FR-016).

### `PUT /api/lists/:listId/owner` (list: `list.transferOwnership`)

`{ "userId": "u2…" }`. The target must be an active editor. The current owner becomes an editor and the target becomes the owner, in one transaction (FR-017), and the server answers `204`. A target that is not an active editor gets `400 { "error": "invalid" }`.

## Account

### `DELETE /api/me` (signedIn, `account.delete`)

`{ "confirm": true }`. Deletes the account as in [research R8](../research.md#r8-deleting-an-account), answers `204`, and removes the session cookie. Without `confirm: true` the answer is `400 invalid`.

### `GET /api/session-status?user=<uuid>` (public, changed)

Adds `account: "deleted"` to the answer when `user` names an account that has been deleted. Any other value, or no value, leaves the answer as it was. The app calls it after a `401` to decide whether to delete its local data (FR-036).

## Allowlist (ADR-024)

All three endpoints are declared `admin`.

| Endpoint | Body | Answer |
| --- | --- | --- |
| `GET /api/admin/allowlist` | | `{ "entries": [{ "id", "email", "addedAt" }] }`, sorted by address |
| `POST /api/admin/allowlist` | `{ "email": "Kari@Example.com " }` | `201 { "id", "email": "kari@example.com", "addedAt" }`. An invalid address gets `400 invalid`. An address already on the list gets `409 { "error": "already_listed" }` (FR-039) |
| `DELETE /api/admin/allowlist/:id` | | `204`: the entry is removed and its address cleared (FR-042). An unknown or already removed ID gets `404` |

## Pull (changed)

`GET /api/sync/pull` adds `people` and `removedBy`, as described in [data-model.md](../data-model.md#what-the-pull-sends-changed):

```json
{
  "memberships": [{ "listId": "l1…", "userId": "u2…", "role": "editor", "taskSort": "manual", "addedAt": 0, "updatedAt": 0, "deletedAt": null, "removedBy": null }],
  "people": [{ "id": "u1…", "name": "Anna", "deleted": false }, { "id": "u3…", "name": "", "deleted": true }],
  "…": "the rest as in feature 3"
}
```

## App pages

| Path | Page |
| --- | --- |
| `/lists/:listId/members` | The members, invitations, leave and transfer controls (SH-05) |
| `/invite` | The invitation. The token is in the fragment, then kept in `sessionStorage` |
| `/settings/delete-account` | Deleting the account (AC-05) |
| `/admin` | Gains the "Allowlist" section (AC-12) |
