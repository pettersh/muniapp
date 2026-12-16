# Research: Invite only and requests to join

Decisions for feature 7b, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). The decisions build on:

- feature 2's sign-in, handoff and access layer ([002 research](../002-sign-in-and-access/research.md));
- feature 4's invitations, allowlist and live updates ([004 research](../004-sharing-and-real-time/research.md));
- feature 6's push sender ([007 research](../007-reminders-and-push/research.md));
- feature 7's admin page, blocking and the record of how users got in ([008 research](../008-admin-page/research.md)).

The spec has no open questions. Its clarifications of 2026-12-15 settle who may ask, how the outcome reaches the person, that the user limit is soft, that nothing is approved automatically, and which signals come now. The questions below are how to build it.

The hardest question is the first one. A requester has signed in with Microsoft but has no account, so Better Auth gives them no session. R1 to R4 settle how Muni knows who they are, without creating an account.

## R1. The join pass: who a person without an account is

**Decision**: When the sign-in callback refuses a person who has no account, it sets a **join pass**. The pass is a signed cookie that holds what Microsoft confirmed about the person:

| Field | Meaning |
| --- | --- |
| `s` | The Microsoft subject: Better Auth's `accountId` for the person |
| `n` | The name from the sign-in, cut to 50 characters as for an account (feature 2 FR-019) |
| `e` | The email address from the sign-in, normalised |
| `i` | The list invitation the sign-in carried, if it was usable then |
| `m` | The invitation to Muni the sign-in carried, if it was usable then (R11) |
| `o` | `own`: whether the pass may create an account and a session (R4) |
| `x` | When the pass stops working: 30 minutes after the sign-in |

The cookie:

- is named `__Secure-muni.join`, or `muni.join` without HTTPS, as the handoff cookie is;
- is `HttpOnly`, `SameSite=Lax`, `Path=/api`, and lives 30 minutes;
- holds the fields as base64url JSON, followed by an HMAC-SHA256 of them. The key is derived from `BETTER_AUTH_SECRET` with HKDF and the label `muni join pass`, so no new secret is needed.

The server reads the pass on every request in the join routes ([contracts/join-api.md](contracts/join-api.md)). A pass with a wrong signature, or one that has run out, counts as no pass.

**Rationale**:

- **No account (FR-001, FR-030)**: the person gets no `user` row, no session, and no actor. The access layer still sees them as signed out for everything but their own request (R14).
- **No personal data in the database before the person chooses**: a person who taps "No thanks" leaves nothing behind. The pass holds only their own data, on their own device.
- **The identity is Microsoft's**: the requirements' JoinRequest keeps `provider` and `external_id` (section 10). With the subject, approval can create the account row that Better Auth looks up at the next sign-in (R7).
- **30 minutes** is long enough to read the page and write a message, and short enough that a lost pass does little harm. After that the person signs in again.

**Alternatives considered**:

- **An account in a "pending" state**: simple for Better Auth, but it is an account, which FR-001 forbids. Every query in Muni would have to leave pending users out, and a forgotten check would give a requester access.
- **A pass row in the database**: lets the server end a pass early, but keeps name and email in the database for people who never ask. Nothing needs to end a pass early.
- **The pass in the URL**: it would show in history and logs. A cookie keeps it out of both.

## R2. Refusing in the callback, with the Microsoft subject

**Decision**: The user create hook (`databaseHooks.user.create.before`) still decides who gets an account. It now allows only:

- the administrator;
- an address on the allowlist.

Everyone else is refused with the code `join_needed`, after the hook sets the join pass (R1). A list invitation in the OAuth state no longer creates an account. Instead its ID goes into the pass. The same applies to an invitation to Muni (R11).

The hook does not get the Microsoft subject: Better Auth removes `id` from the user data before the hook runs. But `user.validateUserInfo` runs just before the create hook, in the same callback, and it gets `source.oauth.profile`. So:

- `auth/sign-in-scope.ts` wraps each call to Better Auth's handler in a Node `AsyncLocalStorage` scope;
- `validateUserInfo` stores the subject and the endpoint context in that scope. The subject is the profile's **`oid`**, not `sub`: Microsoft's `oid` is the account ID Better Auth looks the person up by (`accountSubject`), and the fake Microsoft gives a new random `sub` at every sign-in (found while building);
- the create hook reads them, sets the pass through the endpoint context's `setCookie`, and throws.

Better Auth's callback catches the `APIError` and redirects to the error URL, `/sign-in?error=join_needed`. Cookies set on the context before a thrown redirect are kept: the handoff's `handoffComplete` relies on the same thing.

The sign-in page sends `join_needed` on to `/join` (R16). An app from before this feature shows its generic message for an unknown code.

The `user.create.after` hook that claimed a list invitation (feature 4 research R5) is removed, since no account is made through a list invitation any more. The `claimed_by` column stays, for links claimed before.

**Rationale**:

- **One place decides**: every way to create an account through Better Auth still passes the one hook, as feature 2 set up.
- **`AsyncLocalStorage` is explicit**: nothing depends on whether Better Auth passes the same context object to both hooks.
- **The subject must match Better Auth's lookup**: an integration test signs in through the fake Microsoft, approves, and signs in again. It checks that the second sign-in finds the account that approval created, and that no second account is made.

**Alternatives considered**:

- **Use the email address as the identity**: approval would create only the user, and Better Auth would link the Microsoft account at the next sign-in, by email (`accountLinking` with Microsoft trusted). That is simpler, but it trusts the email address more than the subject. Section 10 of the requirements names `external_id`.
- **Let Better Auth create the account, and delete it again**: feature 4 did this for declined invitations. For a request it would leave an account for as long as the request is open, which FR-001 forbids.

## R3. The pass reaches the app through the handoff

**Decision**: On the iPhone, an installed app's sign-in ends in the Safari sheet, which has its own cookie store (feature 2 research R3). The pass set in the callback lands in the sheet, not in the app. So:

- When the create hook refuses a person, it reads the handoff ID from the OAuth state's `callbackURL` (`/api/auth/handoff/complete?h=…`). It stores a second pass, with `own` set, in a new column, `sign_in_handoff.join_pass`.
- `GET /api/auth/handoff/status` answers a new state, `join`, to the app that holds the handoff cookie. It sets that pass as the app's cookie, and deletes the handoff.
- The app's code entry, on `join`, ends the sign-in and opens `/join`.
- The sheet shows `/join` too. When the callback landed in the cookie store that started the sign-in, the hook sets the `own` pass there and deletes the handoff.

**Rationale**:

- **The person goes on where they started**: in the app, not in a sheet they will close.
- **The handoff cookie proves it is the same app**: only the browser that started the sign-in can read the handoff's status (feature 2).
- **The personal data in the handoff row lives at most 10 minutes**, the handoff's lifetime, and is deleted as soon as the app reads it.

**Alternatives considered**:

- **Finish in the sheet only**: works, but the app keeps waiting for a code that never comes, and the person must remember to come back to the app. The iPhone is the main phone for the people this is built for.
- **A code, as for sign-in**: an extra step for nothing, since the handoff cookie already proves the app.

## R4. Login CSRF: only an own pass creates an account

**Decision**: A pass is `own` only when the callback landed in the cookie store that started the sign-in, as the handoff cookie shows, or when the app got it from the handoff (R3). For the callback to see the handoff cookie, its path is widened from `/api/auth/handoff` to `/api/auth` (changed while building; the cookie is still `HttpOnly` and only ever sent to this server). Joining through an invitation to Muni (R11) creates an account and a session, and needs an `own` pass. Asking, withdrawing and reading the request work with any valid pass.

**Rationale**: An attacker can make a victim's browser finish the attacker's own Microsoft sign-in (login CSRF). Feature 2's handoff stops that from giving the victim a session. The same check keeps a pass from doing it. A request sent with the attacker's own pass is made in the attacker's own name, and gives the victim nothing, so it does not need the check.

**Alternatives considered**: requiring `own` for everything. The sheet in R3 would then be a dead end, with no gain.

## R5. The request: one table, cleared once decided

**Decision**: A new table, `join_request` ([data-model.md](data-model.md#join_request)), holds:

- the person's name, email address, provider, subject and message while the request is open;
- an optional `invitation_id`;
- its `status`: `open`, `approved`, `declined`, `withdrawn` or `expired`;
- when it was made and when it expires (14 days later);
- who decided it, and when;
- the account it led to, if approved.

When a request leaves `open`, one transaction clears `name`, `email`, `provider`, `external_id` and `message` (FR-016).

The **identity fingerprint** is HMAC-SHA256 of `microsoft:<subject>`. Its key is derived from `BETTER_AUTH_SECRET` with the label `muni join fingerprint`. It is:

- set when the request is made;
- the key for "at most one open request" (a unique partial index) and for the person's state (R1);
- cleared at once on approval and withdrawal;
- kept for 30 days after a decline or expiry, then cleared by the sweep (R8).

**Rationale**:

- **Section 10 of the requirements** names these fields.
- **Keyed, not plain, SHA-256**: Microsoft's subject is not secret to Microsoft, and a plain hash could be checked against a known subject. With a key, the fingerprint means nothing outside this installation.
- **The row stays, without personal data**, for counts (ADR-011, NF-13).

A new `BETTER_AUTH_SECRET` makes old fingerprints unreadable. A declined person could then ask again before 30 days have passed. That is acceptable, and the deployment guide already says a new secret signs everyone out.

**Alternatives considered**:

- **Delete the row once decided**: loses the counts, and goes against ADR-011.
- **Keep the email address for the 30 days**: more than FR-016 allows.

## R6. A backed request holds the invitation

**Decision**: "Ask to join" from a list invitation runs one transaction:

1. check that the invitation is still `active` and unclaimed (feature 4's `usableBy`);
2. set `used_at` on the invitation, with `used_by` null, so nobody else can use the link;
3. insert the request with `invitation_id`.

The owner's members view needs to see the waiting request:

- `GET /api/lists/:listId/invitations` also answers used invitations that have an open request.
- Each entry gets `state` (`active` or `waiting`). A waiting entry also gets `requesterName`, the name as the person gave it at sign-in (US2 scenario 6).
- Revoking a waiting invitation sets `revoked_at` and withdraws the request in the same transaction (FR-007).

A person who comes back on that link is told it no longer works (feature 4). No fingerprint is kept after a withdrawal, so they can ask again.

**Rationale**:

- **The link is used up** (FR-006), so it cannot bring in a second person.
- **The owner sees the request where they manage the link**, and the request needs no column of its own for the backer: `invitation.created_by` is the backer.
- **The answer only adds fields** to `invitationEntry`, which is not strict, so an app from before this feature still reads it.

**Alternatives considered**: a `backer_id` column on the request. It would copy what the invitation already holds, and the invitation is never deleted.

## R7. Approval creates the user and the Microsoft account row

**Decision**: `POST /api/admin/requests/:id/approve` runs one transaction through the write gate:

1. Take the request if it is still `open` and not past `expires_at`. Otherwise answer `409 decided`.
2. Check the user limit (R13).
3. If a live user already has the request's email address (FR-017), only close the request as approved, with `user_id` set to that user.
4. Otherwise insert:
   - a `user` row: the request's name and email, `email_verified` true, `registered_via` `request`, and `invited_by` set to the backer for a backed request;
   - an `account` row: `provider_id` `microsoft`, `account_id` the subject, and no tokens.
5. For a backed request whose list is not deleted, and whose backer is still its owner (`activeRole`): add an `editor` membership through `VersionedWrites`, as accepting an invitation does.
6. For a backed request: set the invitation's `used_by` to the new or found account.
7. Set the request to `approved`, with `decided_at`, `decided_by` and `user_id`, and clear its personal data and fingerprint.

After the commit:

- `hub.notify` reaches the list's members, so the owner's members view shows the new editor;
- the backer gets a notification (R9).

The person is not signed in. The next time they open the link or sign in, Better Auth finds the account by its provider and subject, and signs them in as any user (US2 scenario 8). The invitation page then finds them a member, and opens the list.

**Rationale**:

- **Better Auth looks up the account row by `provider_id` and `account_id`** before it looks at email addresses. A row written by Muni is found like one Better Auth wrote.
- **One transaction**: a crash cannot leave an account without its list, or a request that is approved twice.
- **No session for the person**: the administrator's device is not the person's. Signing in again is one step, and Microsoft usually remembers them.

**Alternatives considered**:

- **Create the account through Better Auth's internal adapter**: that runs the user create hook, which would refuse the person. A flag to skip the hook would be a second way past the rule.
- **Approve without creating the account, and let the next sign-in create it**: the hook would then have to trust an approved request. The account would also not exist for the counts until the person came back.

## R8. Expiry: read as expired at once, swept every hour

**Decision**: A request past `expires_at` counts as expired in every read and decision, even before the sweep has run.

The sweep, `requests/sweep.ts`, runs at start and every hour, on the instance that holds the writer lease (`gate.isOpen()`), like the removal of old applied changes. It:

- sets open requests past `expires_at` to `expired`, clears their personal data, and keeps the fingerprint;
- clears fingerprints of declined and expired requests whose `decided_at` is more than 30 days ago;
- sends each backer of an expired request a notification (R9), after the commit.

**Rationale**:

- **Constitution VII** allows a timer in the server, and no scheduled job. An hour is precise enough for 14 days.
- **Reading by time** means no person or administrator ever sees an open request that has run out.

**Alternatives considered**: the reminder sender's minute timer. It would mix two jobs, and check 60 times an hour for something that changes once a day.

## R9. Notifications: to the administrator and to the backer

**Decision**: There are two new kinds of payload, sent through feature 6's `PushSender`, after the commit, without holding up the request:

| Kind | To | Title | Body | Opens | Tag |
| --- | --- | --- | --- | --- | --- |
| `joinRequest` | the administrator | "Muni" | "New request to join" | `/admin?request=<id>` | `joinRequest:<id>` |
| `joinDecided` | the backer | "Muni" | "Someone you invited was let in to Muni" / "…was not let in" / "…: the request expired" | `/lists/<listId>/members`, or `/` when the list is gone | `joinDecided:<id>` |

The administrator is the live, not blocked user whose email address is `ADMIN_EMAIL`. When there is none yet, nothing is sent.

Neither notification holds a name, an email address, a message or a list name (FR-032). The backer knows whom they sent the link to, and the members view shows the name.

**Rationale**:

- **FR-009 and FR-013**, and the same pool and limits as reminders.
- **Feature 6's service worker** reads only `title`, `body`, `tag`, `url` and `lang`, so new kinds need no change there.

**Alternatives considered**: putting the list name in the backer's notification, as `listRemoved` does. FR-032 forbids it, and the members view the notification opens shows the list.

## R10. Decision support: counted when shown, judged by one shared function

**Decision**: `GET /api/admin/requests` counts the signals from the database for each open request, as feature 7 counts its figures:

| Signal | Count |
| --- | --- |
| `users` | live users, blocked included |
| `limit` | the user limit |
| `ifAllApproved` | `users` plus all open requests |
| `active` | live users with `last_active_at` in the last 30 days |
| Backer: `since` | the backer's `created_at` |
| Backer: `broughtIn` | live users whose `invited_by` is the backer |
| Backer: `broughtInActive` | of those, active in the last 30 days and not blocked |
| Backer: `broughtInBlocked` | of those, blocked |
| Backer: `blocked` | whether the backer is blocked |
| `listGone` | the list is deleted, or the backer is no longer its owner |

The verdict is judged by `assessJoinRequest(signals)` in `packages/shared`. It returns:

- `warnings`: `over_limit` when `users >= limit`, `backer_blocked`, and `brought_in_blocked`;
- `notes`: `no_backer` and `list_gone`.

The server sends the signals and the result, and the app shows them.

For feature 8 (FR-022), the signals are an object that feature 8 adds `cost` and `health` to, and `assessJoinRequest` gains the matching warnings. Nothing for them is in the answer before then.

**Rationale**:

- **One function, tested by itself**, judges every request the same way. The app never works out a warning on its own.
- **Counted on read**, as in feature 7: at under 20 users, a few aggregate queries cost nothing. SC-007 compares each number with a count by hand.

**Alternatives considered**: storing the signals on the request when it is made. They would be wrong by the time the administrator looks.

## R11. The invitation to Muni: its own table, joined through the pass

**Decision**: The administrator's invitation to Muni gets its own table, `muni_invitation` ([data-model.md](data-model.md#muni_invitation)). It has the same columns as `invitation`, without `list_id` and `claimed_by`.

The token, its hash and the 7-day lifetime are feature 4's (`newToken`, `hashToken`, `invitationLifetimeMs`). The link is `/welcome#<token>`, so the token is never in a URL the server sees.

The flow:

1. **The person opens the link.** The web app keeps the token in the tab, as it does for list invitations, and asks them to sign in.
2. **They sign in.** The sign-in sends the token as `additionalData.muniInvitation`. Better Auth's `before` hook puts the ID of a usable invitation in the OAuth state, as for list invitations.
3. **The person already has an account**: they are signed in as before. `/welcome` asks `POST /api/muni-invitations/lookup`, which answers `member`. The app says they already have access and opens the home page. The link stays unused (US5 scenario 6).
4. **The person has no account**: the create hook refuses them with a pass that holds `m` (R2), and `/join` shows "«administrator» has invited you to Muni", with "Join" and "No thanks".
5. **"Join"** calls `POST /api/auth/join/accept`. This is an endpoint in a small Better Auth plugin, `join-plugin.ts`, next to the handoff plugin. With an `own` pass and a usable invitation, it runs one transaction:
   - set `used_at` on the invitation, if it is still unused;
   - insert the `user` (`registered_via` `muni_invitation`, `invited_by` the administrator) and the `account` row, as in R7;
   - withdraw the person's open request, if any.

   It then creates a confirmed session and sets the session cookie, as the handoff's redeem does. It clears the pass. The person lands on the home page (US5 scenario 4).
6. **"No thanks"** clears the pass. Nothing else changes, and the link stays usable until it runs out.

**Rationale**:

- **No account before "Join"**: feature 4 created the account at sign-in and deleted it on "No thanks". With the pass, nothing is created until the person chooses.
- **A session at once**: the administrator chose this person, so they need no second sign-in. The endpoint must be in Better Auth to create a session, like the handoff's redeem.
- **Its own table** keeps feature 4's code as it is. Every query on `invitation` joins `list`, and `findInvitation`, `activeRole` and the members view all assume a list. A nullable `list_id` would need a table rebuild in SQLite, and checks in every one of them. Section 10 of the requirements is updated to say so.

**Alternatives considered**:

- **`invitation.list_id` nullable**, as section 10 had it: one table, but the risks above.
- **Feature 4's way, an account at sign-in, deleted on "No thanks"**: an account would exist before the person agreed, and would stay if they closed the page.

## R12. Installation settings, and the public "Run by" text

**Decision**: A new one-row table, `installation_settings`, holds:

- `user_limit`: 1 to 1,000, 20 by default (FR-023);
- `unbacked_requests`: on by default (FR-019);
- `run_by`: up to 80 characters, or null (FR-004);
- `updated_at` and `updated_by`.

The migration inserts the row.

`GET /api/admin/settings` and `PATCH /api/admin/settings` read and change it, for the administrator only.

`GET /api/about` is public. It answers `runBy` to anyone. To a signed-in user it also answers `adminName`, the administrator's display name, for "About this Muni" in Settings (US1 scenario 5). The sign-in page and `/join` read it.

**Rationale**:

- **FR-003**: pages for people without an account get only `runBy`. The administrator's name goes only to users, who may know it.
- **A row, not environment variables**: the administrator changes these on the admin page, at once (US1 scenario 7).

**Alternatives considered**: a key-value table. With three fixed settings, typed columns are simpler, and the schema checks them.

## R13. The soft user limit: a warning that the app confirms

**Decision**: Three actions check whether `users >= user_limit`:

- approving a request;
- creating an invitation to Muni;
- adding an address to the allowlist.

When it is so, and the body does not carry `confirmOverLimit: true`, the server answers `409 { error: "over_limit", users, limit }`. The app shows a dialog with the numbers, and sends the request again with the flag (FR-024).

`confirmOverLimit` is optional in the allowlist's body, so an app from before this feature still adds addresses below the limit.

**Rationale**:

- **The server checks at the moment of the action**, so two of the administrator's devices cannot both slip past the warning unseen.
- **The app shows the numbers it was given.**

**Alternatives considered**: checking the limit only in the app. It could be wrong when the page is old.

## R14. Access: the join pass in the access layer, and three admin actions

**Decision** ([contracts/access-layer.md](contracts/access-layer.md)):

- **A new access variant, `"joinPass"`**, for the routes under `/api/join`. The guard reads and checks the pass (R1), and puts the requester in the context, or answers `401 not_signed_in`. The policy has a requester rule: a requester may read, make and withdraw only the request whose fingerprint is their own. The handlers find the request by the pass's fingerprint, never by an ID from the client. The join plugin's `accept` uses the same check.
- **Three new admin-only user actions**:
  - `joinRequest.decide`: approve and decline;
  - `muniInvitation.manage`: create, list and revoke;
  - `installation.update`: the settings.

  `admin.view` covers reading the requests.
- **A signed-in user never gets the requester rule, and a requester never gets an actor.** A person with both a session and a pass, such as someone signed in as another person on a shared computer, is treated by each route as what that route asks for.

**Rationale**:

- **ADR-009**: one access layer, for every route. The access tests gain rows for every new route, for every role in FR-031: the administrator, an owner, an editor, a requester, a person without an account or request, a blocked user, and a visitor without a session.
- **The fingerprint comes from the signed pass**, so no ID from the client can reach another person's request.

**Alternatives considered**: checking the pass in each handler. ADR-009 asks for one layer, and the route test that every `/api` route is declared would not see it.

## R15. How users got in

**Decision**: `user.registered_via` gains two values: `request` and `muni_invitation`. `user.invited_by` holds:

- the backer, for a request backed by an owner;
- the administrator who created the link, for an invitation to Muni;
- null, for a request without a backer.

On the admin page, `adminUser.via` gains:

- `{ kind: "request", backerName }`, where `backerName` is null without a backer or when the backer's account is deleted;
- `{ kind: "muniInvitation" }`.

The backer's record (R10) counts users by `invited_by`. So the people an owner brought in before this feature, by `invitation`, count too.

**Rationale**: AD-03 and FR-008, with no new column.

## R16. Screens

**Decision** ([contracts/screens.md](contracts/screens.md)):

- **`/join`** (new, no session needed): one page for every state of a person without an account, read from `GET /api/join`:
  - ask, with or without a backer;
  - not taking requests;
  - waiting, with "Withdraw";
  - declined or expired;
  - invited to Muni, with "Join";
  - already has an account.
- **`/welcome#<token>`** (new): keeps the token and sends a person without a session to sign in. A person with an account is told they already have access.
- **The sign-in page**:
  - always says that Muni is by invitation only, with the "Run by" text;
  - sends `?error=join_needed` to `/join`;
  - on the handoff's `join` state, the code entry opens `/join`.
- **The share sheet and the members view**: a line that people new to Muni need the administrator's approval. Waiting invitations show "Waiting for approval" with the person's name.
- **Settings**:
  - "About this Muni": that Muni is by invitation only, and who the administrator is;
  - the link to the admin page shows the number of open requests, from `GET /api/me`'s new `openJoinRequests`, which is set only for the administrator.
- **The admin page** gains three sections:
  - "Requests to join", first;
  - "Invite to Muni", with the links that still work;
  - "Invite-only settings": the user limit, the switch for requests without a backer, and the "Run by" text.

  The users and the allowlist stay as feature 7 built them, with the new ways in. `/admin?request=<id>` scrolls to the request and moves focus to its heading.

**Rationale**:

- **One `/join` page**: the person's state, not the way they came, decides what they see. The server works out the state.
- **The admin page stays one page**, as feature 7 decided. The statistics stay on Usage and health.

## R17. Updating an installation, and apps from before this feature

**Decision**:

- **The migration**, `0007_invite_only.sql`, runs at start. It creates the three tables, inserts the settings row with its defaults, and adds `sign_in_handoff.join_pass`. It needs no new variable and no new secret.
- **The commit gets an `Upgrade-Note:`**, so the release notes say under *Before you update*: open list invitation links still work, but a new person who uses one now sends a request to the administrator instead of getting an account (spec edge case 1).
- **An app from before this feature**:
  - shows its generic sign-in message for `join_needed`;
  - ignores the handoff's `join` state, and the new fields in the invitation list;
  - on the admin page, can fail to read a user who got in by a new way, because `adminUser` is strict. The administrator's app updates itself when the version changes (feature 1), so this lasts at most until a reload.

**Rationale**: No step beyond the deploy command is needed, but the change in behaviour is one the operator should know about before updating.

## R18. The fixed limits, in one place

**Decision**: `packages/shared/src/api/join.ts` exports the limits, so the server, the app and the tests use the same values:

| Limit | Value |
| --- | --- |
| A request expires after | 14 days |
| A declined or expired person may ask again after | 30 days |
| Open requests without a backer, at most | 10 |
| A message, at most | 280 characters, counted in code points |
| The "Run by" text, at most | 80 characters |
| The user limit | 1 to 1,000, 20 by default |
| A join pass lives | 30 minutes |

The spec's assumption says the plan may adjust them. It does not.

**Rationale**: Constants, not settings, as the spec assumes. Counting the message in code points follows the display name (feature 2).
