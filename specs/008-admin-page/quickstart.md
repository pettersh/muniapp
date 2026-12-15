# Quickstart: validate the admin page

How to prove feature 7 works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: as in feature 6, with the fake Microsoft (`pnpm --filter @muni/server dev:fake-microsoft`) for several test users, and `ADMIN_EMAIL` set to one of them.
- **Test data with known figures**: the integration tests build their own. For a run by hand, sign in as three users, share one list between two of them, complete tasks, add tasks to My Day and set a reminder, so that each figure has a value you can count.
- **For phones**: an Android phone and an iPhone, signed in to the main installation as a test user who is not the administrator, with a list page open.

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
```

**Expected**:

- **Shared**: `adminResponse` and `adminUser` accept the answers in [contracts/admin-api.md](contracts/admin-api.md) and refuse any extra field; `signInErrorMessageKey("account_blocked")` is `signIn.error.blocked`; every new key exists in both languages (SC-008).
- **Server, the pages' data**:
  - every user who is not deleted, newest first, with each field right; a deleted account is missing (US1, FR-001);
  - a user in two own lists and one shared list has `listCount` 3; a deleted list and a list they left are not counted (FR-002);
  - the way in for an administrator, an allowlisted user, an invited user and a user invited by a deleted account (US2, FR-007);
  - every figure of `GET /api/admin/usage` matches a count by hand from the test data, with an injected clock, also around midnight and a daylight saving change in `Europe/Oslo` (SC-011, [research R11](research.md#r11-what-each-figure-counts));
  - an installation with only the administrator gives 1 user and zeros;
  - neither answer holds any of the list and task names in the test data, a list ID or a member pair, and the usage answer holds no user (SC-004, FR-017);
  - `GET /api/admin/usage?timeZone=Nowhere/Else` answers `400 invalid`.
- **Server, blocking** ([research R2](research.md#r2-blocking-ends-every-session-in-the-same-transaction)):
  - blocking deletes the user's sessions, devices for notifications and handoffs, records a `user_block` row, and closes their live streams; a request with their old cookie answers `401` (FR-009, SC-002);
  - lists, memberships, tasks, My Day and reminders are byte for byte the same before and after blocking and unblocking (FR-011, SC-003);
  - blocking twice and unblocking twice change nothing the second time;
  - blocking the administrator answers `409`; after `ADMIN_EMAIL` changes, the former administrator can be blocked and the new one cannot (FR-015);
  - a blocked user's sign-in through the fake Microsoft is redirected to `/sign-in?error=account_blocked`, and no new user row is made, also when their address is on the allowlist or they carry an invitation (FR-010); the handoff's redeem answers `403 account_blocked`;
  - after unblocking, the same sign-in works and finds the same user (FR-011);
  - an invitation the blocked user created is `unavailable` while they are blocked, and active again after (FR-013);
  - a reminder of a blocked user that falls due is `skipped` and nothing reaches the fake push service; it is not sent after unblocking (FR-012);
  - a shared list owned by the blocked user keeps them as owner, and an editor can still add tasks and leave (FR-016).
- **Server, last active and devices**: a request more than 1 hour after the last writes `last_active_at`; one within the hour does not ([research R8](research.md#r8-last-active-at-most-once-an-hour-from-the-actor-middleware)). The platform of a session from each of the test User-Agents and client hints is right, and `user_agent` stays null ([research R10](research.md#r10-the-platform-of-each-signed-in-device)).
- **Access**: the table in [contracts/access-layer.md](contracts/access-layer.md#tests) for the administrator, a user, a blocked user and no session (FR-019, SC-005).
- **Logs**: the log scan after opening both pages, blocking, unblocking and a refused sign-in finds no name, email address or user ID (SC-009, FR-020).
- **Migration**: `0006` runs on a copy of a feature 6 database and keeps every user, session and device.
- **Web (Vitest, Testing Library, axe)**: the admin page's sections, sorting, the new-users section with none, the block and unblock dialogs and their announcements, and the offline notice; the Usage and health page's figures, the charts' lists and zero values, and its offline notice; "Usage and health" below "Admin" in the profile menu, for the administrator only; and axe with no failures in both languages and both themes (SC-007, SC-012). The sign-in page shows the blocked message for `?error=account_blocked`.
- **End to end (Playwright)**: the administrator blocks a user who has a list page open in a second browser context; that context reaches the sign-in page within 5 seconds, and signing in again shows the blocked message. Unblock, sign in, and the list is as before.

## 2. Run it locally

```sh
pnpm dev
```

1. Sign in as the administrator and open **Settings → Admin** (or the profile menu's **Admin**).
2. Check the sections: new users with how each got in, all users and the allowlist. Sort by name and by last active.
3. Open the profile menu, check that **Usage and health** is below **Admin**, and open it: the figures and the four charts.
4. In another browser, sign in as a test user and open a list; the profile menu has neither **Admin** nor **Usage and health**.
5. Block the test user. The other browser goes to the sign-in page within a few seconds. Signing in shows "Your account is blocked".
6. Unblock, sign in again in the other browser, and check that the list and its tasks are as before.
7. Turn on VoiceOver or NVDA, and read both pages: each row, each chart as a list of numbers, the dialog and the announcement after blocking (FR-024).
8. Switch language and theme, and read both pages again.

## 3. The main installation

After the deploy:

1. Open the admin page and the Usage and health page on the laptop as the administrator. Check every user and figure against what you know of the installation, and that no list name or task title appears (SC-001, SC-004, SC-011).
2. On the Android phone, sign in as the test user and open a list. Block the test user from the laptop. The phone shows the sign-in page within 5 seconds; signing in shows the blocked message (SC-002).
3. Unblock, sign in on the phone, and check the lists (SC-003).
4. Repeat steps 2 and 3 on the iPhone, from the home screen.
5. Open the admin page on a phone on a mobile connection and check that it loads within 2 seconds (SC-010).
6. In Application Insights, search the logs from the last hour for the test user's name and address, and find none (SC-009).
