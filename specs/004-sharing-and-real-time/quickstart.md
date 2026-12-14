# Quickstart: validate sharing and real-time updates

How to prove feature 4 works, from automated tests to the main installation and real phones. Each step names the spec items it proves.

## Prerequisites

- **For local runs**: as in feature 3. The fake Microsoft (`pnpm --filter @muni/server dev:fake-microsoft`) can sign in several test users, so two browsers can act as two people.
- **For end-to-end tests**: Playwright's Chromium.
- **For phones**: two phones signed in as two different users. An Android phone, and an iPhone when one is available.

## 1. Automated checks

```sh
pnpm lint && pnpm build && pnpm test
pnpm test:integration
pnpm test:e2e
bats infra/tests
```

**Expected**:

- **Shared**: the schemas for invitations, members, account deletion and the allowlist accept and refuse what [data-model.md](data-model.md#validation-shared-schemas) says.
- **Server, invitations** ([contracts/http-api.md](contracts/http-api.md)):
  - create, look up, accept;
  - a second accept gets `unavailable`;
  - expired, revoked and unknown links get `unavailable` (FR-003, FR-008, SC-005);
  - a member opening a link gets `member`, and the link stays unused (FR-009);
  - decline leaves the link usable (FR-007).
- **Server, sign-in through a link**, with the fake Microsoft:
  - a person neither on the allowlist nor the administrator gets an account through a valid link, with `registeredVia: invitation` and `invitedBy` (FR-006);
  - an unusable link gives `not_invited`;
  - two new people racing for one link end with one account (research R5);
  - declining by that new person deletes the account (FR-007).
- **Server, members**:
  - remove, leave, transfer and rejoin follow [data-model.md](data-model.md#membership-changed);
  - a removed member's push is `forbidden`, and their pull returns only their own ended membership (FR-012 to FR-017).
- **Server, account deletion**:
  - lists without other members are deleted;
  - shared lists pass to the longest member;
  - sessions and sign-in accounts are gone;
  - a scan of every table except `allowed_email` finds neither the name nor the email address (FR-033 to FR-035, SC-008);
  - signing in again is refused without an invitation (FR-037).
- **Server, allowlist**:
  - add, list and remove;
  - a duplicate and an invalid address are refused;
  - a removed row keeps no address;
  - sign-in follows the table at once (FR-038 to FR-042, SC-009).
- **Server, live updates** ([contracts/live-updates.md](contracts/live-updates.md)):
  - `hello`, then `changed` after a push by another member;
  - nothing to a non-member or the administrator;
  - no event to a removed member from the moment of removal;
  - an event to every member when a shared list is deleted;
  - the deleted user's streams are closed.
- **Access**: the tests in [contracts/access-layer.md](contracts/access-layer.md#tests-sv-05-fr-046-sc-010) pass for every actor, and the route test finds no undeclared route (FR-044, FR-046, SC-010).
- **Logs**: the log scan finds no token, display name, email address, list name or task title after a run of every action (FR-047, SC-013).
- **Web app**:
  - the store follows rules 9 to 11 in [contracts/local-store.md](contracts/local-store.md);
  - the live client opens only while visible and in one tab, and reconnects with back-off;
  - axe finds no violations on the members, invitation, delete-account and admin pages, in both languages and both themes (FR-049, SC-011);
  - the translation test finds every new key in `nb` and `en` (FR-048, SC-012).
- **End to end (Chromium, two users)**:
  - A invites, B joins, and A's header shows 2 members;
  - a task B adds shows on A's page within 2 seconds without a reload (SC-003);
  - A removes B, and the list disappears from B's page.
- **Infra**: check 7 passes without `ALLOWED-EMAILS`, also when the running app still references it (research R7).

## 2. Local, by hand

```sh
pnpm dev
```

Open two browsers, with one profile each, and sign in as Anna and as Ola with the fake Microsoft.

1. **Invite and join.** As Anna, create "Groceries". Tap the sharing control ("add person"), then "Invite with link", and count the taps (SC-001). In a desktop browser, the link is copied. Open the link as Ola, sign in, see "Anna has invited you to Groceries", and tap "Join" (US1).
2. **Live changes.** Keep the list open in both browsers. Add, complete, rename and reorder tasks in one, and watch the other (US2, SC-003). Open a task to see who added it. Open "Completed" to see who completed each task (CO-03).
3. **Lose the connection.** In Ola's browser, set the network to Offline for a minute while Anna makes changes. Then set it back: Ola's list catches up within 5 seconds (SC-007).
4. **Members.** As Anna, open the members page: two members, Anna first. Create a second link, and revoke it. Open the revoked link as a third user and see that it no longer works (US3).
5. **Transfer and leave.** As Anna, try to leave: the app explains you must transfer first. Make Ola the owner, then leave (US4).
6. **Delete an account.** Sign in as a third test user who owns one private list and one shared list. Delete the account from settings, and see the shared list pass to the longest member (US5).
7. **Allowlist.** As the administrator, add an address on the admin page, and sign in with it in a fresh browser. Remove an address, and see its row gone from the list (US6).

## 3. On the main installation

After the deploy:

1. Follow the `Upgrade-Note:`. The main installation never set `ALLOWED-EMAILS`, so nothing needs moving. As administrator, add an address on the admin page and sign in with it (AC-12).
2. **Live updates on two phones.** With two real users on two phones on mobile data, open the same shared list. Make 20 changes on one phone, and see each show on the other within 2 seconds (SC-003).
3. **A deployment during use.** Run a deployment while both phones have the list open. During the handover, the app does not show "Offline", and after it, changes show live again within a few seconds (research R3).
4. **Logs.** Check Application Insights: the logs for `/api/invitations/*`, `/api/lists/*/members/*`, `/api/live`, `/api/me` and `/api/admin/allowlist` contain no names, email addresses, list names, task titles or tokens (SC-013).

## 4. Real phones

- **Android, Chrome, installed on the home screen**:
  - open an invitation link from Messenger or SMS, and go from the link to the shared list in under 1 minute (SC-002);
  - share an invitation through the system share menu (SH-01);
  - TalkBack reads the sharing icons ("Shared", "Add person", "2 members"), reads initials as names, and announces joining, removal and losing access (FR-049).
- **iPhone, when one is available**:
  - the same steps;
  - an invitation link opened from Messages opens in Safari, which has its own sign-in. After joining there, the list shows in the installed app at its next sync (spec edge case).
