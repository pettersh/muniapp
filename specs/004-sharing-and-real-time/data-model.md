# Data model: Sharing and real-time updates

Feature 4 adds invitations and the allowlist on the server, changes `user` and `membership`, and adds `people` to the device's copy. The other rules stay as they are: times are milliseconds since 1970, IDs are UUIDs made in the app (ADR-011), deleted rows are kept, and all writes go through the write gate (ADR-022). Synced rows raise `version` from `sync_counter` (feature 3 R2).

## Server tables (SQLite, migration `0003_sharing.sql`)

### `invitation` (new, not synced)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | text, primary key | UUID made on the server |
| `list_id` | text, not null, → `list.id` | |
| `token_hash` | text, not null, unique | SHA-256 of the token, hex ([R4](research.md#r4-invitation-links-a-secret-in-the-links-fragment-only-its-hash-on-the-server)) |
| `created_by` | text, not null, → `user.id` | The owner who created it |
| `created_at` | integer, not null | |
| `expires_at` | integer, not null | `created_at` + 7 days (SH-03) |
| `revoked_at` | integer | Set by the owner, or when the creator's account is deleted |
| `claimed_by` | text, → `user.id` | The account created through this link ([R5](research.md#r5-carrying-the-invitation-through-sign-in-and-creating-the-account)) |
| `used_at` | integer | When someone joined with it |
| `used_by` | text, → `user.id` | Who joined |

Index: `invitation_list_idx (list_id)`.

`email` from section 10 of the requirements belongs to SH-08, and is added by that feature.

**States**, from the server's time `now`:

```text
active   = used_at IS NULL AND revoked_at IS NULL AND expires_at > now AND the list's deleted_at IS NULL
used     = used_at IS NOT NULL
revoked  = revoked_at IS NOT NULL
expired  = expires_at <= now (and not used or revoked)
```

```text
(none) --create--> active --accept--> used
                   active --revoke--> revoked
                   active --(7 days)--> expired
                   active --account created through it--> active, claimed
                   claimed --decline by the claimant--> active, not claimed
```

- Only an active invitation can be used to join, or to create an account. An active invitation claimed by user A can be used only by A.
- An invitation whose list is deleted is unavailable, whatever its own state.
- When the owner's role passes to someone else, their active invitations stay valid, because they still invite to the same list. When the creator's account is deleted, their invitations are revoked.
- Rows are kept (ADR-011). They hold no personal data, and the token cannot be recovered from the hash.

### `allowed_email` (new, not synced, ADR-024)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | text, primary key | UUID made in the app |
| `email` | text | Trimmed, lower case, valid, ≤ 254 characters. Null after removal (FR-042) |
| `added_by` | text, not null, → `user.id` | The administrator |
| `added_at` | integer, not null | |
| `removed_by` | text, → `user.id` | |
| `deleted_at` | integer | Set on removal |

Index: unique `allowed_email_email_idx (email) WHERE deleted_at IS NULL`.

An address is on the allowlist when a row with that `email` has no `deleted_at`.

### `user` (changed)

| Column | Type | Rules |
| --- | --- | --- |
| `registered_via` | text, not null | Gains the value `invitation` (beside `admin` and `allowlist`) |
| `invited_by` | text, → `user.id` | The invitation's creator, when `registered_via` is `invitation` (AD-03) |
| `deleted_at` | integer | Set when the account is deleted ([R8](research.md#r8-deleting-an-account)) |

When `deleted_at` is set: `name` is `""`, `email` is `<id>@deleted.invalid`, and `image` (the profile picture, ADR-025), `language` and `last_active_at` are null. The rows in `account`, `session` and `sign_in_handoff` for the user are deleted.

### `membership` (changed)

| Column | Type | Rules |
| --- | --- | --- |
| `deleted_at` | integer | Now used: set when the member leaves, is removed, or deletes their account |
| `removed_by` | text, → `user.id` | The owner who removed the member. Null when they left. For account deletion: the user's own ID |
| `added_at` | integer, not null | Set again when a removed member rejoins. Decides "longest on the list" |
| `joined_version` | integer, not null, default 0 | The sync version at which the membership began or began again. A non-first pull sends the whole list (list, active memberships, tasks as on a first pull) when this is above `since`, because the list's own rows are older than the membership. Added during implementation: without it, a device that had synced before joining never received the list |

**States**:

```text
(none) --list.create--> owner
(none) --accept invitation--> editor
editor --transfer ownership to them--> owner
owner  --transfer ownership away--> editor
editor --leave / removed / account deleted--> ended (deleted_at set)
ended  --accept a new invitation--> editor (deleted_at cleared, added_at = now, joined_version = the new version)
owner  --account deleted, other members remain--> ended; the longest editor becomes owner
```

Exactly one active `owner` row per list at every moment. The partial unique index from feature 3 enforces it, and a transfer demotes before it promotes.

### `list`, `task` (unchanged)

The columns are as in feature 3. When the last member of a list deletes their account, the list gets `deleted_at`. `task.created_by` and `task.completed_by` may point to a deleted user.

## The next owner

When an owner deletes their account, the new owner of each of their lists that still has members is the active member with the smallest `added_at`, with ties broken by the smaller `user_id` (FR-034, section 3 of the requirements).

## What the pull sends (changed)

| Part | Change |
| --- | --- |
| `memberships` | Adds the user's own membership rows changed after `since`, also when deleted, for lists they no longer see. Each row now carries `removedBy`. On a first pull, ended memberships are left out ([R6](research.md#r6-members-leaving-removal-and-how-a-device-learns-of-it)) |
| `people` (new) | Always complete: `{ id, name, deleted }` for every user with any membership row, active or ended, in a list the user can see ([R9](research.md#r9-names-of-other-members-on-the-device)) |

Email addresses are never sent to other members.

## Validation (shared schemas)

| Field | Rule |
| --- | --- |
| Invitation token | 43 characters of base64url (32 bytes) |
| Allowlist address | Trimmed and lower-cased, then a valid email address, ≤ 254 characters |
| Delete account body | `{ "confirm": true }` exactly |
| Transfer ownership body | `{ "userId": <UUID> }` |
| IDs in paths | UUID |

## On the device (Dexie version 2)

| Table | Change |
| --- | --- |
| `people` (new) | `id` primary key: `{ id, name, deleted }`, replaced in full on each pull |
| `memberships` | Rows gain `removedBy`. The device's own deleted membership leads to removing the list ([contracts/local-store.md](contracts/local-store.md)) |
| `meta` | Gains `liveVersion`, the version in the last live event, for logging and tests only |

The upgrade from version 1 adds `people` and leaves the other tables as they are. The next pull fills it.
