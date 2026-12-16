# Quickstart: validate invite only and requests to join

How to prove feature 7b works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**:
  - the fake Microsoft (`pnpm --filter @muni/server dev:fake-microsoft`), with at least five test users;
  - `ADMIN_EMAIL` set to one of them;
  - push configured as in feature 6, so that notifications can be seen.
- **Test users** in the roles of the spec: the administrator, an owner (Kari) with a list, and three people without an account. One person asks through Kari's link, one asks without an invitation, and one gets an invitation to Muni.
- **For phones**: an Android phone and an iPhone with the app installed from the main installation, and notifications on for the administrator.

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
```

**Expected**:

### Shared

- The schemas accept the answers in [contracts/join-api.md](contracts/join-api.md) and [contracts/admin-api.md](contracts/admin-api.md), and the strict ones refuse extra fields.
- `assessJoinRequest` gives the right warnings and notes for each case in [research R10](research.md#r10-decision-support-counted-when-shown-judged-by-one-shared-function), including:
  - exactly at the limit;
  - a blocked backer;
  - a backer with one blocked guest;
  - no backer.
- The message limit counts code points: 280 emoji pass, and 281 fail.
- Every new key exists in both languages (SC-010).

### Server, sign-in and the pass

- **A person without an account**, signing in through the fake Microsoft:
  - with no invitation, with a list invitation, and with an invitation to Muni, is redirected to `/sign-in?error=join_needed`;
  - gets a join pass with the right fields;
  - leaves no `user`, `account` or `session` row behind (FR-001).
- **The administrator and an allowlisted address** still get an account at once. An allowlisted person with a list invitation joins the list with no request (FR-005).
- **The handoff**:
  - when the callback lands in another cookie store, the handoff gets an `own` pass, and `status` answers `join` once, with the cookie;
  - in the same store, the pass is `own`, and the handoff is deleted ([research R3](research.md#r3-the-pass-reaches-the-app-through-the-handoff)).
- **Passes that fail**: a pass with a changed field, a wrong signature or a past expiry answers `401` on every join route.
- **A user who still has a pass** is a user on user routes, and a requester on join routes.

### Server, backed requests (US2)

- **Asking** creates an open request, and sets the invitation's `used_at`. The owner's `GET …/invitations` shows the entry as `waiting`, with the name. The administrator gets one `joinRequest` notification with no name in it (FR-006, FR-007, FR-009).
- **A second person on the same link** finds it gone (`invitationGone`).
- **"No thanks"** leaves the link usable.
- **Approving**:
  - creates the user (`registered_via` `request`, `invited_by` Kari) and the account row;
  - makes the person an editor of the list;
  - clears the request's personal data and fingerprint;
  - sends Kari `joinDecided` (FR-008, FR-013, FR-016).
- **After approval**, a second sign-in through the fake Microsoft finds the same user, makes no new one, and the invitation page opens the list (SC-004).
- **Declining**:
  - creates no account;
  - keeps only the fingerprint;
  - shows `declined` at the next sign-in, and refuses a new request for 30 days (FR-014, FR-015).
- **Revoking a waiting invitation** withdraws the request. **The person withdrawing** frees the link again.
- **The list is deleted while a request is open**: approval creates the account with no list, and `listGone` is true.
- **An address that already has an account** is closed as approved, with no second account (FR-017).
- **Two approvals at once**: one wins, and the other answers `409 decided`.

### Server, requests without a backer (US4)

- **With the switch on** and fewer than 10 open, a request is created.
- **At 10**, the next person gets `closed` (`full`). **With the switch off**, they get `closed` (`off`), and open requests stay (FR-018, FR-019).
- **A person with an open request** cannot make a second one.

### Server, expiry (FR-012)

- With an injected clock, a request past 14 days reads as `expired` at once, and can no longer be approved.
- The sweep clears its data and notifies the backer.
- A fingerprint older than 30 days is cleared (SC-006).

### Server, invitations to Muni (US5)

- **Joining with an `own` pass** creates the user (`muni_invitation`), signs them in, uses up the link, and withdraws any open request.
- **Refused**:
  - a pass that is not `own` gets `403`;
  - a used, revoked or expired link gets `409 unavailable`.
- **A person with an account** keeps the link unused (FR-025 to FR-028).

### Server, the user limit, the counts and the "Run by" text

- **Over the limit**: approving, creating an invitation to Muni and adding to the allowlist answer `409 over_limit` without the flag, and go ahead with it (FR-024).
- **The decision support**: every number matches a count by hand from the test data (SC-007).
- **`GET /api/about`**:
  - holds `runBy`, and `adminName` only with a session;
  - after `PATCH /api/admin/settings`, shows the new text at once (FR-003, FR-004).
- **Access**: the table in [contracts/access-layer.md](contracts/access-layer.md#tests), with every way to create an account without approval refused (FR-029 to FR-031, SC-001).

### Logs, privacy and the migration

- **Logs**: the scan, after requests, decisions, expiries, invitations to Muni and setting changes, finds no name, email address, message, subject, token or list name (FR-032, SC-008).
- **After every decision**, a search of the database finds none of the requester's name, email address or message (SC-006).
- **The migration**: `0007` runs on a copy of a feature 7 database. It keeps every user, invitation and allowlist entry, and inserts the settings row with its defaults.

### Web (Vitest, Testing Library, axe)

- **The join page**: each state in [contracts/screens.md](contracts/screens.md#the-join-page-join), the message counter, the withdraw dialog, the offline text and the announcements.
- **The sign-in page**: the invite-only line and the "Run by" text. `join_needed` goes on to `/join`.
- **`/welcome`**, with and without a session.
- **The members view**: the waiting entry and its revoke dialog.
- **The share sheet**: the new line.
- **Settings**: "About this Muni" and the admin badge.
- **The admin page's three new sections**: the verdict, warnings and notes, approve, decline, the over-limit dialog and `?request=`.
- **axe** finds no failures in both languages and both themes (SC-009).

### End to end (Playwright)

1. Kari creates a link.
2. A new person opens it in a second context, signs in through the fake Microsoft, and asks to join.
3. Kari's members view shows "Waiting for approval".
4. The administrator approves in a third context.
5. The new person opens the link again, and is in the list.

A second test:

1. The administrator creates an invitation to Muni.
2. A new person opens it, signs in, taps "Join", and lands on an empty home page.

## 2. Run it locally

```sh
pnpm dev
```

1. **Signed out**: open the sign-in page. It says Muni is by invitation only. Set a "Run by" text as the administrator, and check that it appears there at once, with no name or email address of the administrator.
2. **A backed request**: as Kari, share a list. The share sheet has the line about approval. Open the link in another browser as a new person, sign in, write a message, and ask. Kari's members view shows "Waiting for approval".
3. **Deciding**: as the administrator, open **Settings → Admin**. The link has a badge with 1. Read the request: the verdict, the person, the message and the numbers. Approve it.
4. **Back as the new person**: open the link again, and the list is there.
5. **Without a backer**: sign in as another new person with no link. Ask with a message, sign in again and see "waiting", then withdraw. Turn the switch off, sign in again, and see "not taking requests".
6. **An invitation to Muni**: create one as the administrator. Open it as a third new person, sign in, and join.
7. **The user limit**: set it to the number of users now. Approving, inviting to Muni and adding to the allowlist each show the over-limit dialog.
8. **Screen reader**: turn on VoiceOver or NVDA, and go through the join page and the requests section. Check that the verdict is read first, each warning is read, and each result is announced (FR-035).
9. **Language and theme**: switch both, and read the pages again.

## 3. The main installation

After the deploy, check that the release notes list the `Upgrade-Note` under *Before you update*. Then, on the main installation:

1. **Every place says Muni is by invitation only** (FR-002, SC-005):
   - the sign-in page;
   - a refused sign-in, which leads to `/join`;
   - the share sheet;
   - the join page from a list invitation;
   - Settings → About this Muni.
2. **A backed request from an iPhone**, in the installed app ([research R3](research.md#r3-the-pass-reaches-the-app-through-the-handoff)):
   - a new person opens Kari's link and signs in;
   - the Safari sheet closes or shows the join page, and the app itself opens `/join`;
   - they ask to join.
3. **The administrator's notification**, on an Android phone: "New request to join" arrives within 1 minute (SC-002). Tapping it opens the admin page on the request.
4. **Deciding**: read the request on the phone, and approve it within 30 seconds (SC-003). Kari gets the notification. The new person opens the link again, and is in the list within 1 minute (SC-004).
5. **An invitation to Muni**, sent through the Android share menu, opened and joined on an iPhone.
6. **The logs**: in Application Insights, the log lines from steps 2 to 5 hold no name, email address, message or list name (SC-008).
