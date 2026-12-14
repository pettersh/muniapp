# Research: Sharing and real-time updates

Decisions for feature 4, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). The decisions build on feature 2's sign-in, access layer and write gate ([002 research](../002-sign-in-and-access/research.md)) and feature 3's sync ([003 research](../003-lists-and-tasks-offline/research.md)).

## R1. Live updates: Server-Sent Events that say "pull now"

**Decision**: The app keeps one Server-Sent Events (SSE) stream open to `GET /api/live` while it is visible and online. The stream carries no list content. After a write, the server sends each affected member's open streams a `changed` event with the new sync version. The app then runs feature 3's pull, which fetches the rows through the access layer as before ([contracts/live-updates.md](contracts/live-updates.md)).

**Rationale**:

- **One direction is enough.** Changes already go to the server through `POST /api/sync/push` and the new HTTP endpoints. Only server-to-app messages are new, and SSE does exactly that over plain HTTP. The session cookie travels with the request, and the browser's `EventSource` reconnects by itself (ADR-012 allows either SSE or WebSockets).
- **No content in the message, so no second copy of the rules.** The pull already decides which rows a user may see (`visibleListIds`), merges waiting changes on top (feature 3 R4) and applies per-field last write wins (FR-027). A message that carries rows would have to repeat all of that. A message that only says "version 1043 exists" can leak nothing, even if it reaches the wrong stream.
- **Fast enough.** The event goes out right after the write transaction commits. The pull is one round trip of a few rows. Together they are well under CO-01's 2 seconds on a normal network (SC-003).
- **Correct without it.** If an event is lost, the next event, the pull on reconnect, or the pull on foreground (PWA-07) catches up, because the pull is by version (FR-026).
- **Built into Hono.** `streamSSE` from `hono/streaming` runs on `@hono/node-server`, and every browser in NF-01 has `EventSource`. Nothing new is added.

**Alternatives considered**:

- **WebSockets**: they work in both directions, which Muni does not need. A WebSocket would need its own upgrade handling in `@hono/node-server`, its own cookie and origin checks, and a reconnect loop in the app.
- **Sending the changed rows on the stream**: one round trip less, but the access rules, the 30-day window and the merge would have to be done twice, and a mistake would leak content.
- **Polling every few seconds**: rejected in ADR-012. It also keeps the server busy and uses the phone's battery while nothing changes.

## R2. Who receives an event, and the access check for each one

**Decision**: Every write that changes synced rows reports which lists it touched (`listIds`), with the new version. For each open stream the live hub checks `decide(actor, "list.view", { listId, lookup: liveLookup(db) })` for each list in `listIds`. If any list is allowed, the stream gets the event. No message goes to a user outside this check.

`liveLookup` is the routes' membership lookup without the list's `deleted_at` check, as `visibleListIds` already treats deleted lists, so that a list's deletion reaches its members live ([contracts/access-layer.md](contracts/access-layer.md#membership-lookup-and-visible-lists)).

Events are combined per stream for 50 ms, so a push of 100 changes sends one event.

**Rationale**:

- The constitution and ADR-009 require the access layer to check every real-time message. `decide` with `list.view` is the same check a route makes.
- A removed member learns of the removal at their next sync (FR-013). The pull returns their own ended membership (R6), so no live message has to go to someone who is no longer a member.
- A new member is a member when the event is sent, so `list.view` lets it through.

**Alternatives considered**:

- **Sending to every connected user**: the event carries no content, but it would reveal when other people are active, and it goes against "only to members of the list that changed" (ADR-012).
- **A list of subscribers kept in memory**: it would have to follow every join, leave and removal. The membership table already holds that, and the lookup is a primary-key read.

## R3. Keeping the live stream healthy

**Decision**:

- **Only while visible.** The app opens the stream only while the page is visible, the device is online and a user is signed in. It closes the stream when the page is hidden, and opens it again, followed by a pull, when the page becomes visible (PWA-07).
- **One tab.** Only the tab that holds the Web Lock `muni-live` keeps a stream. The pull writes Dexie, and the other tabs see the result through their live queries, as in feature 3.
- **Keep-alive and reconnects.** The server sends a comment line every 25 seconds, so the ingress and proxies keep the connection open. It sets `retry: 3000`. After a `hello` event on each (re)connect, the app pulls if the server's version is ahead of its own.
- **Errors.** A `401` or any other error closes the `EventSource` for good, as browsers do. The app then reconnects with feature 3's back-off (2, 4, 8 … 60 seconds), and only while it is visible.
- **The session is checked again.** Every 5 minutes the server checks the session again, and it closes a stream whose session has ended. It closes all of a user's streams, without an event, when their account is deleted. The app then starts a sync, which gets `401` and leads to the account-gone path.
- **A drained instance closes its streams.** When an instance loses the writer lease during a deployment (ADR-022), it stops writing, so it would also stop sending events. It closes all its streams, and the apps reconnect to the new revision and pull.
- **The offline banner is unchanged.** It follows push and pull failures (feature 3 R11), not the stream, so a short break during a deployment does not show "Offline" (spec edge case).

**Rationale**: iOS suspends a page in the background and drops its connections. Closing and reopening the stream on visibility makes this the normal path instead of an error. With one stream per device, the open connections stay few: under 20 users on one replica (ADR-023).

**Alternatives considered**: keeping the stream in the service worker (iOS does not keep service workers running, and NF-05 rules out background sync); one stream per tab (several tabs would hold several connections, and on HTTP/1.1 the browser allows only 6 per origin).

## R4. Invitation links: a secret in the link's fragment, only its hash on the server

**Decision**:

- **The link** is `https://<app>/invite#<token>`. The token is 32 random bytes in base64url.
- **The server** stores only the SHA-256 hash of the token (FR-004, section 10), with its own UUID, the list, who created it, when it expires (7 days after creation, server time), and when it was used, revoked or claimed ([data-model.md](data-model.md#invitation)).
- **The token stays out of URLs the server sees.** It travels only in request bodies: `POST /api/invitations/lookup`, `/accept` and `/decline`. Request bodies are never logged.
- **One status for every link that no longer works.** A link that is used, expired, revoked, or unknown gets the same answer, `unavailable` (FR-008). The only exception is a person who is already a member of the token's list: they get `member` and the list's ID, whatever the link's state (FR-009).

**Rationale**:

- The browser never sends the fragment to the server. So the token is not in the server's request log, in the ingress's access log, or in a `Referer` header.
- 256 bits cannot be guessed, so lookups need no rate limit beyond Better Auth's.
- Giving one answer for every unusable link tells a guesser nothing about the list (FR-004).

**Alternatives considered**: the token in the path (`/invite/<token>`: the request log records the route pattern, but the ingress and proxies may log the path); a short code (could be guessed, and would need a rate limit and attempt counting like the sign-in handoff).

## R5. Carrying the invitation through sign-in, and creating the account

**Decision**:

1. **Before sign-in.** On `/invite`, the app reads the token from the fragment, keeps it in `sessionStorage` as `muni.invitation`, and removes it from the address bar. A person who is not signed in is sent to sign in with `next=/invite`.
2. **Starting sign-in.** `startSignIn` sends the token as `additionalData.invitation` in `POST /api/auth/sign-in/social`. A Better Auth `hooks.before` middleware on `/sign-in/social` checks that the invitation can still be used. If it can, the middleware calls `addOAuthServerContext({ invitationId })`. Better Auth then carries the ID inside the OAuth state, where the client cannot change it. The token itself is not stored.
3. **Creating the account.** The user-create hook reads `getOAuthState().serverContext.invitationId`. The order of the ways in is:
   - **admin**, then **allowlist**: as before (R7);
   - **invitation**: the invitation is still valid and not claimed by another account. The user gets `registeredVia: "invitation"` and `invitedBy` set to the invitation's creator (FR-006, AD-03).
   - Anyone else is refused with `not_invited`, as in feature 2.
4. **Claiming.** The create hook's `after` step claims the invitation for the new user with a conditional update (`claimed_by IS NULL`). If two new people race for one link and the second claim fails, the second account is deleted at once, and that person is told the invitation has been used.
5. **After sign-in.** The handoff returns to `/invite`. The app reads the token from `sessionStorage` and shows the invitation (FR-007). This works when the callback lands in another cookie store, such as the iPhone Safari sheet, because the code entry brings the person back to the same tab.

**Rationale**:

- The account is created during Microsoft's callback, before the person sees the invitation. So the decision must be made in the user-create hook, and the hook must be able to trust which invitation it is about. Better Auth's `serverContext` exists for exactly this. It survives the provider redirect, and the request body cannot spoof it.
- Without the claim, one link could create any number of accounts, as long as nobody joined with it. The claim limits each link to one new account, and still lets that person decide whether to join.

**Declining.** "No thanks" never uses up the link (FR-007).

- A person who had an account before keeps everything.
- A person whose account was created through this invitation (`registeredVia: "invitation"`, claimed this link, and has no memberships) has their account deleted at once, the same way as AC-05 (R8). The claim is cleared, and they come to the sign-in page with a short message. So declining creates no account (FR-007).

A person who neither joins nor declines keeps the account and the claim until the link expires, and can still join with it.

**Alternatives considered**:

- **A cookie with the token**: it is missing when the callback lands in the Safari sheet's separate cookie store (feature 2 R3).
- **The handoff row carrying the invitation**: the create hook runs before the handoff completes, and finding the handoff would mean reading the OAuth state's `callbackURL`, which is an internal detail of Better Auth.
- **Joining as soon as the account is created**: rejected in clarification 3. The person confirms first.
- **Creating the account only on "Join"**: Better Auth creates the user in the callback, and Muni would have to hold a signed-in person without a user row.

## R6. Members, leaving, removal and how a device learns of it

**Decision**:

- **Online-only actions are plain HTTP endpoints.** Accepting an invitation, removing a member, leaving and transferring ownership are not outbox changes. Each runs in one write transaction through the write gate, raises the sync version on every row it writes, and notifies the live hub ([contracts/http-api.md](contracts/http-api.md)). They need a connection (FR-002, FR-015, FR-018), because the server must decide them at once.
- **An ended membership is kept** with `deleted_at` and `removed_by`, which is null when the member left. A member who rejoins gets the same row back, with `deleted_at` cleared, the role `editor` and a new `added_at`.
- **The pull tells a device about its own ended memberships.** It returns the user's own membership rows changed after `since`, also when they are deleted. It sends nothing else about that list. On a first pull (`since=0`), ended memberships are left out.
- **On the device**, when its own membership arrives marked deleted, the store:
  1. removes the list, its tasks and memberships;
  2. drops outbox entries for the list;
  3. shows one message, "You no longer have access to «name»", when `removedBy` is set and is not the user themselves (FR-013).

  Leaving through this device removes the list at once, from the endpoint's answer.
- **Changes from a removed member are rejected** by the per-change access check in push. This already exists: `membershipLookup` returns null for a deleted membership. The removed device's outbox entries for the list are dropped when the tombstone arrives. Entries pushed before that are rejected `forbidden`, and those messages are folded into the one "no longer have access" message (spec edge case).
- **Transferring ownership** demotes the old owner and then promotes the new one, in one transaction, so the unique index "one owner per list" holds at every step (FR-017).

**Rationale**: Feature 3's `visibleListIds` already stops a removed member's reads and pushes at once. The only gap was telling the device, and one own-row tombstone fills it without exposing the list.

**Alternatives considered**: outbox change types for these actions (they would be queued offline and then rejected later, which the spec rules out); deleting the membership row (other devices would never learn of the removal, against ADR-011).

## R7. The allowlist in the database (ADR-024)

**Decision**:

- **The table** `allowed_email` follows ADR-024: `id`, `email`, `added_by`, `added_at`, `removed_by`, `deleted_at`. A partial unique index on `email` covers rows that are not removed.
- **Removing** sets `deleted_at` and `removed_by`, and clears `email` (clarification 1, FR-042). Adding a removed address again makes a new row.
- **The sign-in hook** asks `AccessRules.newAccountRoute(email)` as before. It now reads the table through an `AllowlistStore`, in place of the parsed `ALLOWED_EMAILS`.
- **`ALLOWED_EMAILS` goes away** from `config.ts`, `.env.example`, the deploy command's secret list, the deployment guide and the runtime configuration contract. Check 7's rule about a secret that the running app references but is now missing must ignore names that the template no longer uses. Otherwise an operator who deleted `ALLOWED-EMAILS` before updating would be stopped (ADR-024 consequences).
- **The commit** carries `Upgrade-Note: The allowlist moves to the admin page. After updating, the administrator adds the addresses there; the Key Vault secret ALLOWED-EMAILS is no longer used and can be deleted.`
- **The admin API** is `GET`, `POST` and `DELETE` on `/api/admin/allowlist`, declared `admin`, behind the origin check and the write gate. Each address is checked with one shared schema: trimmed, lower case, and a valid email address of at most 254 characters.
- **Logs** have the outcome and the count of addresses, never an address (ADR-024, FR-047).

**Rationale**: this is ADR-024 as decided. The one choice it left open, clearing or keeping the address, is answered by clarification 1.

**Alternatives considered**: none beyond ADR-024's.

## R8. Deleting an account

**Decision**: `DELETE /api/me` with `{ "confirm": true }` runs one write transaction:

1. **Lists.** For each list the user owns:
   - if other active members remain, ownership moves to the one with the earliest `added_at`, with ties broken by user ID (FR-034);
   - otherwise the list gets `deleted_at` (FR-033).
2. **Memberships.** All the user's memberships get `deleted_at`.
3. **Invitations.** Invitations the user created get `revoked_at`. Claims the user holds are cleared.
4. **The user row stays as a tombstone.** `deleted_at` is set, `name` becomes empty, `email` becomes `<id>@deleted.invalid` (the column is unique and required), and `image` (the profile picture, ADR-025, feature 3b), `language` and `last_active_at` are cleared. Tasks keep `created_by` and `completed_by`, which now point to a row with no personal data, and the app shows "Deleted user" (clarification 4, FR-035).
5. **Sign-in data.** The user's sign-in accounts (`account`), sessions and handoffs are deleted.
6. **Live updates.** Versions are raised on every synced row written. The live hub notifies the affected lists, and closes the user's own streams.

The `allowed_email` row for the address, if any, is not touched: the administrator manages it (spec edge case). SC-008's database search therefore excludes the allowlist. The spec has been updated to say so.

**How a device learns its account is gone** (FR-036): its next request gets `401`. The app then calls `GET /api/session-status?user=<meta.userId>`. For the ID of a deleted account, the answer includes `account: "deleted"`. The app then deletes its Dexie database and shows the sign-in page with a short message. The answer reveals only that a random UUID belonged to a deleted account, and holds no personal data.

**A new sign-in** with the same Microsoft account finds no `account` row and no user with that email address. It is treated as a new person (FR-037).

**Rationale**:

- Keeping the user row, without personal data, keeps the foreign keys from `task`, `membership` and `invitation` valid, and follows ADR-011's rule that deleted rows are kept.
- Clearing the columns that identify the person meets AC-05 and NF-13.
- Better Auth's `/delete-user` stays disabled (feature 2). Deleting an account is Muni's own transaction, through the write gate, so it cannot half-succeed.

**Alternatives considered**:

- **Deleting the user row**: tasks would need their `created_by` cleared, or the foreign keys dropped, and devices would get no tombstone.
- **Keeping sessions marked "deleted"**: the sessions would still exist, against FR-033.

Data in Litestream backups is the roadmap's question for feature 8.

## R9. Names of other members on the device

**Decision**: The pull gains `people`: every user who has, or had, a membership in a list the user can see, with `id`, `name` and `deleted`. Like `completedCounts`, it is always sent in full. The device stores it in a new Dexie table, `people`. Screens show names and initials from it. A deleted user shows the translated "Deleted user", and a user missing from `people` shows nothing. Email addresses are never sent (spec Assumptions).

**Rationale**:

- With under 20 users, the full set is a few hundred bytes, and sending it whole avoids a second version cursor for user rows.
- A changed display name shows at the other members' next pull (US3 scenario 8).
- `people` also covers members who have left, whose names still show on their tasks (FR-020).

**Alternatives considered**: names inside each membership row (a member who left would lose their name on tasks); a `GET /api/lists/:id/members` endpoint (would not work offline, and the members view and CO-03 must).

## R10. Live changes on screen

**Decision**:

- **Fields being edited.** The task page keeps a draft of a field while it has focus. A live change to that field is shown only after the field loses focus, or when the draft still equals the old value. A live change to other fields shows at once.
- **New tasks being typed.** The input field for new tasks is not tied to any row, so a live change never touches it.
- **Dragging.** While the user drags, `sortable-tasks` keeps the order it had when the drag started, and applies the newest order on drop (FR-028).
- **The screen reader.** The announcer is not called for changes that come from a pull. Own actions are still announced as in feature 3. Losing access, joining, leaving, removing a member, revoking an invitation and transferring ownership are announced (FR-049).

**Rationale**: Dexie live queries re-render the moment the pull stores a row. The only harm is to input the user is in the middle of, so only those cases are held back.

## R11. Sharing controls and screens

**Decision**:

- **The header control** (`sharing-button.tsx`) shows "add person" when the list has one member, and the member count otherwise (UX-04). It opens the members page `/lists/:listId/members`.
- **The members page** shows the members, owner first, with initials, full name and role (FR-011). The owner also sees:
  - "Invite with link", which needs a connection;
  - the invitations that still work, fetched online, each with "Revoke";
  - "Remove" on each editor, and "Make owner".

  Every member sees "Leave list", or, for an owner with members, the explanation and "Make another member owner" (FR-016).
- **Invite with link** creates the invitation, then calls `navigator.share({ text, url })`. Without a share menu, it copies the link and says so (FR-001), as feature 3's text sharing does.
- **Shared lists on the home page** show a sharing icon labelled "Shared" (L-04, FR-021).
- **The invitation page** `/invite` shows the list's name, the inviter, "Join" and "No thanks". It also shows the states for already a member, link no longer working, and offline.
- **Deleting an account** has its own page, `/settings/delete-account`. It lists what will be deleted and what happens to shared lists. Confirming needs a deliberate second step: a checkbox, then a button. Offline, it says a connection is needed.
- **The admin page** gains an "Allowlist" section: the addresses with the date each was added, a field to add one, and "Remove" with a confirmation.
- **Deleting a shared list** shows a confirmation that says the list is deleted for all members (FR-019).

**Rationale**: two taps reach the share menu from an open list (SC-001): the sharing control, then "Invite with link".

## R12. Testing

**Decision**:

- **Unit (Vitest)**:
  - shared: schemas for the new endpoints, the allowlist address rule, and initials for people;
  - server: the policy's new actions, the live hub's recipient rule and combining of events, the invitation token rules, and the choice of the next owner;
  - web app: the store rules for `people` and own-membership tombstones, and the live client's reconnect and visibility logic with a fake `EventSource`.
- **Integration (Vitest, real SQLite)**:
  - invitations end to end: create, look up, accept, decline, expiry, revocation, a link used twice, a link race, and account creation through the fake Microsoft with `serverContext`;
  - members: remove, leave, transfer, rejoin;
  - account deletion, with a database scan for the name and email address (SC-008);
  - the allowlist API and sign-in against it;
  - the live stream: events reach members, never reach non-members, and reach a removed member only as a message about themselves;
  - the access tests for every new route and for live events, for owner, editor, non-member, removed member, administrator and no session (FR-046, SC-010);
  - the log scan extended to tokens, names and email addresses (SC-013).
- **End to end (Playwright, Chromium)**:
  - two browser contexts as two users: invite, join, and a change showing on the other within 2 seconds (SC-003);
  - remove a member, and the list disappears;
  - delete an account.
- **Accessibility**: `vitest-axe` on the members, invitation, delete-account and admin pages, in both themes.
- **Infra (bats)**: check 7 without `ALLOWED-EMAILS`, including a running app that still references it.
- **By hand**: two real phones for SC-002 and SC-003 ([quickstart.md](quickstart.md)).
