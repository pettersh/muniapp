# Research: Admin page

Decisions for feature 7, with the reasons and the alternatives considered. The spec is [spec.md](spec.md). The decisions build on feature 2's sign-in and access layer ([002 research](../002-sign-in-and-access/research.md)), feature 4's allowlist, invitations, live updates and account deletion ([004 research](../004-sharing-and-real-time/research.md)), and feature 6's sender and devices ([007 research](../007-reminders-and-push/research.md)).

The spec has no open questions. Its clarifications of 2026-12-15 settle the priority of blocking (Must), what happens to a blocked owner's lists (they stay), and which statistics to show. The questions below are how to build it.

## R1. Blocked: a time on the user row, and a history table

**Decision**: The `user` row gains `blocked_at` and `blocked_by` ([data-model.md](data-model.md#user)). They are set while the user is blocked and null otherwise. A new table, `user_block`, keeps one row per period of blocking: who blocked and when, and who unblocked and when ([data-model.md](data-model.md#user_block)).

**Rationale**:

- **One read decides**: the sign-in hook and the actor middleware need only the user row, which Better Auth already reads (R3).
- **FR-014** asks that blocking *and* unblocking be recorded with who and when. A column pair on the user can only hold the current block. The table keeps every period, and needs no personal data: it holds user IDs and times.
- **Section 10 of the requirements** already names `blocked_at` on User.

**Alternatives considered**:

- **A `status` column** (`active`, `blocked`): says less than a time, and the page must show when the user was blocked.
- **Only the history table**: every request would then need a second query or a join to know whether the user is blocked.

## R2. Blocking ends every session in the same transaction

**Decision**: `PUT /api/admin/users/:userId/block` runs one write transaction through the write gate (ADR-022):

1. set `user.blocked_at` and `blocked_by`, and insert a `user_block` row;
2. delete every `session` row of the user, which deletes their `push_subscription` rows by the foreign key's cascade (feature 6 R9);
3. delete their `sign_in_handoff` rows, so a sign-in that is halfway through cannot finish.

After the commit, `hub.closeUser(userId)` closes the user's live streams on this instance, as account deletion does (feature 4).

How each kind of device is signed out (FR-009, SC-002):

- **An open, visible page that is online** holds the live stream. When the stream closes, the live client's `onerror` calls `syncNow()` at once. The push or pull answers `401`, and the app sends the user to the sign-in page, as for an expired session (feature 3 R12). This takes well under 5 seconds.
- **A page that is hidden, or another tab**: it has no stream. `SessionProvider` reloads `GET /api/me` when the page becomes visible, gets `401`, and shows the sign-in page.
- **Any other device**: its next request answers `401`, because its session row is gone.

The device keeps its copy and its outbox, as after any `401` that is not a deleted account (feature 4 FR-036). If the user is unblocked and signs in again on that device, the waiting changes are sent, as the spec's first edge case wants.

**Rationale**:

- **Deleting the sessions is what "every session ends" means** in Better Auth: with `cookieCache` turned off (feature 2), every request reads the session row, so there is no cached session that outlives the block.
- **The same path as account deletion** (feature 4 R8 step 5), which is already tested to sign out open pages.
- **Notifications stop by themselves**: the devices are tied to the sessions.

**Alternatives considered**:

- **Keep the sessions and refuse them in the actor middleware**: the sessions would come back to life on unblocking, which would sign the user in again on a stolen phone. The spec's story is exactly that case.
- **A new live event `signedOut`**: closing the stream already makes the page find out. A new event would need a change to the live contract and to old app versions.

## R3. Refusing sign-in: Better Auth's session hook

**Decision**: The `databaseHooks.session.create.before` hook in `auth.ts` reads the user's `blocked_at` and email. When the user is blocked and is not the administrator, it throws `APIError("FORBIDDEN", { code: "account_blocked" })` and logs `{ outcome: "rejected", reason: "account_blocked" }`.

- **In the OAuth callback**, Better Auth catches an `APIError` with a code and redirects to the `errorURL` with `?error=account_blocked`, as it does for `not_invited`. The sign-in page shows "Your account is blocked. Contact the administrator of this Muni." from `signIn.error.blocked`.
- **In the handoff's redeem** (`POST /api/auth/handoff/redeem`, feature 2's iPhone path), the session is created by `internalAdapter.createSession`, which runs the same hook. The redeem endpoint catches the error and answers `403 { "error": "account_blocked" }`; the code entry shows the same message.
- **No new account**: a blocked user already has an account linked to their Microsoft identity, so Better Auth finds it and never calls `user.create`. The allowlist and invitations are only read in `user.create.before`, so they cannot make a second account.

**Defence in depth**: `blockedAt` is added to Better Auth's `user.additionalFields` (with `input: false`), so `getSession` returns it with the user. The actor middleware treats a blocked user who is not the administrator as having no session. A session that was created in the instant between the hook's read and the block's commit is then still refused, and is deleted at its next refresh.

**The administrator is never blocked**: the server refuses to block them (FR-015), and both checks above ignore `blocked_at` for the address in `ADMIN_EMAIL`. If the configuration names a new administrator who was blocked before, they can still sign in (AC-11: the administrator "can always sign in"). The page shows them as the administrator, with no block button.

**Rationale**:

- **Better Auth's own admin plugin** does the same thing with the same hook (`BANNED_USER`), so it is a supported place to refuse.
- **One place for every way in**: the callback, the handoff and any future provider (AC-02, AC-03) all create sessions through `createSession`.

**Alternatives considered**:

- **A check in `user.update.before`**: it runs on sign-in, but not in the handoff's redeem.
- **Refusing only in the actor middleware**: the user would go through Microsoft, get a session, and land on the app signed out with no reason given (FR-010 wants the reason).

## R4. Not Better Auth's admin plugin

**Decision**: Blocking is built in Muni's own code, as R1 to R3 describe. The `admin` plugin is not added.

**Rationale**: The plugin adds a `role` column, ban reasons and expiry, user creation, impersonation, password setting and about 15 endpoints, all of which would have to be disabled. Muni decides the administrator from `ADMIN_EMAIL` on every request (feature 2 FR-025), not from a role stored on the user. Its `banUser` endpoint also does not close Muni's live streams, record history, or touch Muni's handoffs.

**Alternatives considered**: using only the plugin's `banned` column and hook. The hook is three lines of Muni code; the column is R1's.

## R5. No notifications to a blocked user

**Decision**:

- **Devices**: deleting the sessions deletes the user's `push_subscription` rows (R2). No notification can reach a device of a blocked user.
- **`liveSubscriptionsFor`** in `push/subscriptions.ts` also filters on `user.blocked_at IS NULL`, so that the rule does not rest only on the cascade.
- **The sender** (feature 6 R6) settles a due reminder of a blocked user as `skipped`, in the same step that skips reminders of done or gone tasks. It is never sent, then or after unblocking (FR-012). After unblocking, the user's task page says the reminder was not sent, which is true.

**Rationale**: `skipped` is already a reminder outcome with that meaning on the task page. Waiting reminders whose time comes after unblocking are sent as usual.

**Alternatives considered**:

- **Leave them waiting**: they would be sent on unblocking if less than 1 hour late, against FR-012.
- **`missed`**: the task page would say the reminder was late, which is not why it was not sent.

## R6. Invitation links from a blocked user stop working

**Decision**: `findInvitation` joins the invitation's creator and passes their `blocked_at` to `invitationState`, which answers `unavailable` while the creator is blocked (FR-013). Every use of an invitation goes through `findInvitation` and `usableBy`: the invite page's check, joining as an existing user, and the sign-in that creates an account. The invite page shows its existing text for an invitation that cannot be used. After unblocking, the state is computed again from the row, so a link that has not run out works again.

**Rationale**: Nothing is written to the invitations, so unblocking needs no undo. The existing `unavailable` state already means "this link cannot be used, through no fault of yours", as for a deleted list.

**Alternatives considered**: revoking the links on block, as account deletion does: unblocking could not bring them back, against the spec's edge case.

## R7. A blocked owner's lists: nothing to build

**Decision**: Blocking does not touch memberships or lists (FR-011, FR-016). No new check is added to the access policy for lists owned by a blocked user.

**Rationale**: Only the owner may invite or remove members, transfer ownership or delete the list (section 3 of the requirements, ADR-009). A blocked owner cannot sign in, so none of these can happen, and their invitation links are unavailable (R6). Editors keep their own rights: using tasks and leaving. Members see the blocked owner as before, since membership rows are unchanged.

**Alternatives considered**: a `member.invite` refusal when the owner is blocked. It could never be reached, since the actor would be the blocked owner, who has no session.

## R8. Last active: at most once an hour, from the actor middleware

**Decision**: Since feature 2, `user.last_active_at` is written when a session is created or refreshed. A session is refreshed at most once a day (`updateAge` of 24 hours), so a user who uses Muni every morning may show as last active yesterday. That is too coarse for "active in the last 24 hours" (FR-026).

The actor middleware now also writes `last_active_at = now` for a confirmed actor whose stored `lastActiveAt` (returned by `getSession`, R3) is more than 1 hour old. The write goes through the write gate; on an instance that is draining, it is skipped without an error. The existing writes on session create and refresh stay.

**Rationale**:

- **At most one write per user per hour**: with under 20 users, that is at most a few hundred small writes a day.
- **The value is already read** with the session, so there is no extra read.
- **The spec's assumption holds**: last active is the time the server last saw the user, now to within an hour.

**Alternatives considered**:

- **On every request**: a write per request, for a figure shown in days.
- **An in-memory map flushed later**: lost on restart, and a second thing to keep right during a lease handover.

## R9. One answer per page, counted when it is opened

**Decision**: Each of the administrator's two pages loads with one request, counted from the database on each request inside one read ([contracts/admin-api.md](contracts/admin-api.md)):

- **`GET /api/admin`** answers the users, with each one's way in. The section of new users is filtered by the app from the users' sign-up dates, so the server sends no list twice. The allowlist keeps its own route.
- **`GET /api/admin/usage?timeZone=<IANA zone>`** answers the statistics of the Usage and health page ([R16](#r16-statistics-on-a-page-of-their-own-usage-and-health)), as `{ stats }`, so that feature 8 can add `health` beside it.

`timeZone` is the administrator's device's zone, from `Intl.DateTimeFormat().resolvedOptions().timeZone`. The server checks it by constructing an `Intl.DateTimeFormat` with it; an unknown zone answers `400 invalid`, and a missing one means UTC. It is used only to put completed tasks on their local date (FR-028).

**Rationale**:

- **SC-010** (100 users in 2 seconds on a phone): one request, a few queries over tables with under a few thousand rows each, and an answer of about 30 KB for 100 users. The statistics no longer add to it.
- **Nothing new is stored for the statistics** except a coarse platform on each session (R10), so there is nothing to keep in step.
- **Old app versions** call `GET /api/admin` and look only at the status, so the new answer does not break them.

**Alternatives considered**:

- **One answer for both pages**: the admin page would count figures it does not show, and the Usage and health page would send every user's name and address for figures that need none.
- **The client sends the day boundaries**: the server would trust seven numbers instead of one zone name, and daylight saving would still be the client's problem.

## R10. The platform of each signed-in device

**Decision**: `session` gains `platform`: `ios`, `android`, `desktop` or `other` ([data-model.md](data-model.md#session)). It is set in the `session.create.before` hook and the `session.update.before` hook from the request's headers:

1. `Sec-CH-UA-Platform` when the browser sends it (Chromium): `"Android"` gives `android`; `"Windows"`, `"macOS"`, `"Linux"` and `"Chrome OS"` give `desktop`; `"iOS"` gives `ios`.
2. Otherwise the `User-Agent`: `iPhone`, `iPad` or `iPod` gives `ios`; `Android` gives `android`; `Windows`, `Macintosh`, `X11` or `CrOS` gives `desktop`.
3. Anything else gives `other`.

Only the result is stored. The User-Agent itself is still cleared, as feature 2 decided. An iPad in Safari's desktop mode says it is a Mac, and is counted as a desktop; this is accepted.

Sessions from before this feature have a null platform until their next refresh, at most a day after the device is next used, and are counted as `other` meanwhile.

**Rationale**:

- **Nothing in the database tells the platform today**: feature 2 sets `user_agent` to null on every session, for privacy. FR-030 cannot be met without storing something.
- **Four values are not personal data** in the sense of ADR-014: they say less than the User-Agent, which every web server sees.
- **This changes the spec's assumption** "nothing new is stored for them": the spec is updated with this plan to say that each session keeps a coarse platform.

**Alternatives considered**:

- **Keep the User-Agent**: more than the figure needs, and against feature 2's decision.
- **The push subscriptions' endpoints** (Apple, Google, Mozilla): only devices with notifications on would be counted.
- **Ask the device**: an app that has not been updated would never answer.

## R11. What each figure counts

**Decision**: Every figure leaves out deleted accounts (`user.deleted_at` set). "Users" below means users that are not deleted, the administrator included. `now` is the server's time when the request is read.

| Figure (FR) | Counts |
| --- | --- |
| Users, active, blocked (FR-025) | users; of them, `blocked_at` null; and `blocked_at` set |
| Active in the last 24 hours, 7 days, 30 days (FR-026) | users with `last_active_at` at or after `now` minus 1, 7 and 30 days |
| Lists (FR-027) | lists with `deleted_at` null |
| Open tasks, completed tasks (FR-027) | tasks with `deleted_at` null in a list with `deleted_at` null, with `completed_at` null and not null |
| Completed per day (FR-028) | tasks with `completed_at` on each of the 7 local dates up to today in `timeZone`, whether or not the task or list was later deleted. A task marked incomplete has `completed_at` null and is not counted |
| Lists per user (FR-002) | the user's memberships with `deleted_at` null, in lists with `deleted_at` null |
| Use sharing (FR-029) | users with a membership as in "lists per user" in a list that has at least two such memberships |
| Use My Day (FR-029) | users with a `my_day_item` whose `added_at` is in the last 7 days, removed or not |
| Use reminders (FR-029) | users with a `reminder` whose `remind_at` is in the last 30 days or later, removed or not |
| Devices by platform (FR-030) | sessions that are confirmed and not expired, of users who are not blocked, by `platform`, with null as `other` |

**Rationale**:

- **My Day**: `added_at` is set each time a task is added again (feature 5 R1), so it is the time the user last *added* it, which is what the figure asks.
- **Reminders**: the table stores no time the reminder was set. `remind_at` is the nearest stored time: a reminder for any time from 30 days ago and on was set in the last 30 days or is still waiting. A reminder set more than 30 days ago for a time still to come counts too; for a figure of who uses reminders, that is right. The spec says nothing new is stored for the statistics.
- **Shares** (for example "8 of 12") are computed by the app from these numbers and the number of users.

**Alternatives considered**: a `created_at` on `reminder`, which would mean a migration of a synced table for one figure.

## R12. Access: one new user action, admin-only

**Decision**:

- **`admin.view`** (feature 2) protects `GET /api/admin`, as today.
- **`user.block`** is a new user action in `policy.ts`, allowed only when `actor.isAdmin`. It protects `PUT` and `DELETE /api/admin/users/:userId/block`.
- **`protectedRoute`'s `Access`** gains a variant `{ user: UserAction }` that calls `decide(actor, action)`, so the route declares its own action, and the test that every `/api` route is declared covers it ([contracts/access-layer.md](contracts/access-layer.md)).
- **The administrator has no list access** (FR-018): nothing in this feature calls a list action, and the policy's list rules are unchanged. The access tests check again that the administrator is refused on another user's list after using the admin page.

**Rationale**: Reading the page and changing someone's access are different powers, even if only the administrator has both today. A separate action makes the access test name each one (FR-019, SC-005).

**Alternatives considered**: reuse `access: "admin"` for the block routes. It works, but the access table would not show that a route changes someone's access.

## R13. Charts without a chart library

**Decision**: The four charts are drawn with HTML and CSS: each bar is a `<div>` whose width (or height, in the column chart) is the value's share of the largest value, marked `aria-hidden="true"`. The numbers sit beside the bars as text. Each chart is a `<figure>` with a `<figcaption>`, and its rows are a list (`<ul>`) of label and number, or, for the 7 days, a list of date and number. The text the screen reader reads is the list itself, which is also what a sighted user reads beside the bars.

Bars use the accent color from the theme with a 3:1 contrast against the background in both themes (WCAG 1.4.11). Every bar has its number as text, so nothing depends on color (FR-031). A value of 0 shows an empty track with "0".

**Rationale**:

- **A list is the text alternative** (FR-031, SC-012): there is no second copy of the numbers to keep in step, and VoiceOver and TalkBack read each label with its number.
- **No new package** for four small charts; the app ships less.
- **The page follows the system text size**, because the bars are in a layout of text.

**Alternatives considered**:

- **A chart library** (Recharts, Chart.js): tens of KB for four bar charts, and SVG charts need a separate table for screen readers.
- **SVG drawn by hand**: harder to make follow the text size and the theme than a `<div>`.

## R14. The page

**Decision** ([contracts/screens.md](contracts/screens.md)): the admin page has these sections, in this order:

1. **New in the last 30 days**: the number, then each new user's row, newest first, or "No new users in the last 30 days".
2. **Users**: the number, a sort control (sign-up, name, last active), and every user's row.
3. **Who may join**: the allowlist from feature 4, unchanged.

The statistics are on their own page ([R16](#r16-statistics-on-a-page-of-their-own-usage-and-health)).

Each user row shows the initials (`initials` in `packages/shared`), the name, the email address, the way in, the sign-in method, the sign-up date, last active as a relative time with the full date, the number of lists, the status, and a "Block" or "Unblock" button, except on the administrator's row, which says "Administrator" instead. On a narrow screen the row is a card with the name and status on top; long names and addresses wrap.

"Block" opens a React Aria `AlertDialog` that names the user, says what blocking does and that it can be undone, with "Block" and "Cancel". "Unblock" asks too, more briefly. After the answer, the row updates from the answer and the result is announced.

Each page loads only when online; offline it shows the same notice as the allowlist (FR-022). Neither is live: each shows the state when it was opened, and the admin page also after each block or unblock.

**Rationale**: New users first, because that is what the administrator checks most often (SC-001). The allowlist last, because feature 7b will place requests to join next to it.

## R15. Privacy of the answer and the logs

**Decision**:

- **The answers' schemas are strict** (`z.strictObject`), and the server builds them from a fixed list of columns. The Usage and health answer holds only counts and dates, no user at all. No query on `list`, `task`, `my_day_item` or `reminder` selects anything but counts and dates (FR-017, AD-05).
- **The integration test** creates lists and tasks with distinctive names (tasks have no notes or steps yet), loads `GET /api/admin` and `GET /api/admin/usage` as the administrator, and checks that none of the names appear anywhere in either answer's text (SC-004). It also checks that the answer has no list ID and no member pairs.
- **Logs**: `admin` lines hold the outcome and counts (`{ outcome: "blocked" }`, `{ users: 12 }`), never a user ID, name or email address (FR-020, ADR-014). The log scan test covers opening both pages, blocking, unblocking and a refused sign-in (SC-009).
- **The platform** is never sent per user, only as four totals (FR-030).

## R16. Statistics on a page of their own: Usage and health

**Decision**: The statistics are not a section of the admin page but a page of their own, "Usage and health" ("Bruk og helse"), at `/admin/usage`. The profile menu shows it below "Admin", only to the administrator. It needs a connection, like the admin page, and shows "This page is not available" to anyone else, whom the server refuses (AD-01). Feature 8 adds the installation's health to the same page (AD-12).

**Rationale**:

- **The admin page is for acting on people**: users, blocking and the allowlist now, and requests to join, invitations to Muni and the user limit in feature 7b (AD-10, AD-11, AD-13, AD-14). With the statistics and, later, the health figures, it would be too long on a phone, with the figures between two places to act.
- **Looking is a different task from acting**: the administrator checks the figures now and then, and the people often.
- **Health has a home**: AD-12 was split from AD-07 so that it could be built in feature 8; the same page takes it, without changing the admin page again.
- **The name says what is there**: "Usage" rather than "analytics", which can sound like tracking people, in an app that promises not to (NF-14, AD-05).

**Alternatives considered**:

- **A section of the admin page** (the first design): one page and one request, but a long page that grows with features 7b and 8.
- **A link at the top of the admin page**: keeps the menu short, but puts the page two taps away from anywhere else in the app.
- **"Statistics", renamed in feature 8**: says exactly what is there now, but needs a rename of the route, the menu and the texts later.
