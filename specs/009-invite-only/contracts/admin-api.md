# Contract: admin API (feature 7b)

The administrator's routes for requests to join, invitations to Muni and the invite-only settings. It also covers the changes to feature 7's routes. Feature 7's [admin-api.md](../../008-admin-page/contracts/admin-api.md) still applies to everything not named here.

Every route needs the administrator. Refusals are `401 not_signed_in` and `403 forbidden`. Every body is strict. Every answer has `Cache-Control: no-store`, and is checked against its strict schema in the tests, so a field added by mistake, such as a list name, fails them (FR-011, AD-05). The schemas live in `packages/shared/src/api/admin.ts`.

Every action here needs a connection. The app says so when offline (FR-033).

## `GET /api/admin/requests`

**Access**: `admin` (`admin.view`).

**Answer** `200`: the open requests that have not run out, oldest first, with their decision support ([research R10](../research.md#r10-decision-support-counted-when-shown-judged-by-one-shared-function)).

```json
{
  "requests": [
    {
      "id": "1b0c…",
      "name": "Ola Nordmann",
      "email": "ola@example.com",
      "message": "Kari's friend",
      "requestedAt": 1765800000000,
      "expiresAt": 1767009600000,
      "via": { "kind": "list", "backerName": "Kari" },
      "signals": {
        "users": 12,
        "limit": 20,
        "ifAllApproved": 14,
        "active": 9,
        "backer": {
          "since": 1741000000000,
          "broughtIn": 3,
          "broughtInActive": 3,
          "broughtInBlocked": 0,
          "blocked": false
        },
        "listGone": false
      },
      "assessment": { "warnings": [], "notes": [] }
    }
  ],
  "unbackedOpen": 0
}
```

The fields:

- **`via`**: `{ kind: "list", backerName }`, or `{ kind: "none" }`. `backerName` is null when the backer's account is deleted. The list's name is never sent (AD-05).
- **`signals.backer`**: null without a backer.
- **`signals.listGone`**: true when the list is deleted, or the backer is no longer its owner. Always false without a backer.
- **`assessment`**: the result of `assessJoinRequest(signals)`.
  - `warnings`: some of `over_limit`, `backer_blocked` and `brought_in_blocked`.
  - `notes`: some of `no_backer` and `list_gone`.
- **`unbackedOpen`**: the number of open requests without a backer, against the fixed limit of 10.

Feature 8 adds `cost` and `health` to `signals`, and their warnings to `assessment` (FR-022). Until then they are not in the answer.

## `POST /api/admin/requests/:id/approve`

**Access**: `{ user: "joinRequest.decide" }`.

**Body**: `{ confirmOverLimit?: boolean }`.

**Effect**: [research R7](../research.md#r7-approval-creates-the-user-and-the-microsoft-account-row). In one transaction:

- create the user and the account, or find the one that has the address (FR-017);
- add the list membership, when the list and the backer's ownership still exist;
- close the request, and clear its personal data.

After the commit:

- the list's members get a live update;
- the backer gets `joinDecided` (approved).

**Answers**:

| Status | Body | When |
| --- | --- | --- |
| `200` | `{ outcome: "approved", joinedList: boolean }` | A new account |
| `200` | `{ outcome: "existing_account", joinedList: boolean }` | The address already had an account. The request is closed as approved (FR-017) |
| `409` | `{ error: "over_limit", users, limit }` | `users >= limit`, and no `confirmOverLimit: true` ([R13](../research.md#r13-the-soft-user-limit-a-warning-that-the-app-confirms)) |
| `409` | `{ error: "decided", status }` | The request is no longer open, or has run out. `status` is what it is now |
| `404` | `{ error: "not_found" }` | No such request |

Log: `{ outcome, joinedList }` under "join request decide". No ID, name or address.

## `POST /api/admin/requests/:id/decline`

**Access**: `{ user: "joinRequest.decide" }`.

**Body**: none. The app sends `{}`, like every other change that has no body, since the server answers `415` to a change without a JSON content type.

**Effect**: in one transaction:

- set the request to `declined`, with `decided_at` and `decided_by`;
- clear its personal data, and keep the fingerprint.

The invitation stays used. After the commit, the backer gets `joinDecided` (declined).

**Answers**:

- `204`;
- `409 { error: "decided", status }`;
- `404 { error: "not_found" }`.

## `GET /api/admin/invitations`

**Access**: `{ user: "muniInvitation.manage" }`.

**Answer** `200`: the invitations to Muni that still work, newest first:

```json
{ "invitations": [{ "id": "…", "createdAt": 1765800000000, "expiresAt": 1766404800000 }] }
```

## `POST /api/admin/invitations`

**Access**: `{ user: "muniInvitation.manage" }`.

**Body**: `{ confirmOverLimit?: boolean }`.

**Effect**: a new invitation to Muni, with feature 4's token and 7-day lifetime.

**Answers**:

- `201 { id, token, expiresAt }`. The token is sent only here, and is never logged. The app builds `<origin>/welcome#<token>`.
- `409 { error: "over_limit", users, limit }`, when no `confirmOverLimit: true` was sent.

## `DELETE /api/admin/invitations/:id`

**Access**: `{ user: "muniInvitation.manage" }`.

**Effect**: sets `revoked_at`. Revoking twice does nothing more.

**Answers**: `204`, or `404 { error: "not_found" }`.

## `GET /api/admin/settings`

**Access**: `admin` (`admin.view`).

**Answer** `200`:

```json
{ "userLimit": 20, "unbackedRequests": true, "runBy": null, "users": 12 }
```

`users` is the live users now, so the page can show the limit against it.

## `PATCH /api/admin/settings`

**Access**: `{ user: "installation.update" }`.

**Body**: at least one of these:

- `userLimit`: an integer, 1 to 1,000;
- `unbackedRequests`: a boolean;
- `runBy`: 0–80 characters after trimming. An empty text is stored as null, and so is `null`.

**Effect**: updates the row, with `updated_at` and `updated_by`.

Changing these never touches a user or a request:

- a limit below the number of users is allowed, and removes nobody;
- turning requests without a backer off leaves open requests in the queue (US4 scenario 5).

**Answer** `200`, the same shape as `GET`. `400 invalid` when the body fails the schema.

Log: `{ outcome: "updated", fields }`, where `fields` holds the names of the changed fields, never their values.

## Changed: `POST /api/admin/allowlist`

The body gains `confirmOverLimit?: boolean`. When `users >= limit` and it is not true, the answer is `409 { error: "over_limit", users, limit }`, and nothing is added. Below the limit, the route is as feature 4 built it.

When an address is added, any open request with that address is left alone. The person gets their account at their next sign-in, through the allowlist, and their request is then withdrawn (spec edge case 3).

## Changed: `GET /api/admin`

`adminUser.via` gains two kinds ([research R15](../research.md#r15-how-users-got-in)):

- `{ kind: "request", backerName: string | null }`;
- `{ kind: "muniInvitation" }`.

Nothing else changes.

## Notifications to the administrator

`joinRequest` goes to the administrator after each new request ([research R9](../research.md#r9-notifications-to-the-administrator-and-to-the-backer)):

| Field | Value |
| --- | --- |
| Title | "Muni" |
| Body | "New request to join" |
| Opens | `/admin?request=<id>` |
| Tag | `joinRequest:<id>` |
| Lives | 1 day |
| Urgency | `normal` |

It holds no name, email address or message (FR-009).
