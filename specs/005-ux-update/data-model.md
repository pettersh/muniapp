# Data model: UX update, closer to Microsoft To Do

Feature 3b changes no table and adds no migration. It starts using one column that feature 2 kept empty, and changes how the device picks a new task's place.

## Server

### `user.image` (existing column, now used)

| Column | Type | Rules |
| --- | --- | --- |
| `image` | text | A `data:image/jpeg;base64,…` or `data:image/png;base64,…` URL of at most 64 KB, from Microsoft at 96 × 96 px, or null ([research R3](research.md#r3-the-profile-picture-adr-025)) |

**When it changes**:

```text
sign-in, picture fetched and valid          -> image = the picture
sign-in, no picture / fetch failed / invalid -> image = null
any other update                            -> image unchanged
account deleted (feature 4)                 -> image = null
```

Who may read it: only the user, through `GET /api/me` ([contracts/me-api.md](contracts/me-api.md)). It is never in the pull, in logs, or in any other user's answers (ADR-025).

### `task` (unchanged)

The columns and the server's rules are as in feature 3. The `task.restore` change type stays accepted, for devices on the previous version ([research R5](research.md#r5-removing-undo)).

## On the device

| Data | Change |
| --- | --- |
| `meta.me` | Holds `picture` with the rest of `GET /api/me`, so the header shows it offline. Deleted on sign-out with the database (feature 3 rule 7) |
| A new task's `sortKey` | Before the smallest `sortKey` in the list, in place of after the largest ([research R4](research.md#r4-new-tasks-at-the-top)) |
| Outbox rule 3 (undo before sending) | Removed. The outbox no longer holds `task.restore` from this version on |

Dexie stays at the version the current code has. Feature 4 raises it to version 2 for `people`.
