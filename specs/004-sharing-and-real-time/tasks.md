---

description: "Task list for feature 4, sharing and real-time updates"
---

# Tasks: Sharing and real-time updates

**Input**: Design documents from `specs/004-sharing-and-real-time/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec requires access tests for every action and actor (FR-046, SC-010), a log scan (SC-013), a database scan after account deletion (SC-008), axe checks (SC-011), the translation test (SC-012) and a two-user live test (SC-003). [Research R12](research.md#r12-testing) lists them.

**Organization**: Tasks are grouped by user story. Phase 2 holds what several stories use: the shared schemas, the migration, the policy's new actions, version raising, the live hub, the deletion transaction, `people` in the pull and on the device, and the test actors. US1 and US2 are both P1. US3 and US4 share the members page, so build them in order.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US6 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared schemas and translations
- `apps/server/src/`, `apps/server/drizzle/` and `apps/server/tests/{unit,integration,support}/` for the server
- `apps/web/src/`, `apps/web/tests/` and `apps/web/e2e/` for the web app
- `infra/` for the deploy command and its bats tests

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the one library feature the plan depends on, and mark the feature as started.

- [X] T001 Check that the installed Better Auth version in `apps/server/package.json` exports `addOAuthServerContext` and `getOAuthState`, and that a value added with `addOAuthServerContext` in a `hooks.before` middleware on `/sign-in/social` is readable from `getOAuthState().serverContext` inside `databaseHooks.user.create.before` during the callback ([research R5](research.md#r5-carrying-the-invitation-through-sign-in-and-creating-the-account)). Do it with a throwaway test against the fake Microsoft in `apps/server/tests/integration/sign-in.test.ts`, then remove the throwaway code. If the API differs, update R5 and [contracts/http-api.md](contracts/http-api.md#sign-in-with-an-invitation-changed) before going on, because US1 depends on it.
- [X] T002 [P] Set feature 4's Status to "In progress" in `docs/roadmap.md`, and update the project status paragraph in `AGENTS.md` to say feature 4 is being built.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Schemas, tables, access actions, version raising, the live hub, the deletion transaction and `people`. Every story uses some of them.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Shared contract

- [X] T003 [P] Create the shared schemas in `packages/shared/src/api/` and export them from `packages/shared/src/index.ts`:
  - `invitations.ts`: the create answer, the list answer, the token body for lookup, accept and decline, the lookup answer (`valid`, `member`, `unavailable`), the accept answer and the decline answer, as in [contracts/http-api.md](contracts/http-api.md#invitations). The token follows `data-model.md` Validation "Invitation token".
  - `members.ts`: the transfer body, per `data-model.md` Validation "Transfer ownership body".
  - `account.ts`: the delete body, per `data-model.md` Validation "Delete account body".
  - `allowlist.ts`: `allowlistEmail`, the add body, the entry and the list answer. The address follows `data-model.md` `allowed_email.email` and Validation "Allowlist address".
  - `live.ts`: the event names `hello` and `changed` and their data, as in [contracts/live-updates.md](contracts/live-updates.md#events).
  - IDs in paths are UUIDs, per `data-model.md` Validation "IDs in paths".
- [X] T004 [P] Change `packages/shared/src/api/sync.ts`: membership rows gain `removedBy` (`data-model.md` `membership.removed_by`), and the pull answer gains `people: { id, name, deleted }[]` ([data-model.md](data-model.md#what-the-pull-sends-changed)). Change `packages/shared/src/api/session-status.ts` to add the optional `account: "deleted"` ([contracts/http-api.md](contracts/http-api.md#get-apisession-statususeruuid-public-changed)).
- [X] T005 Extend `packages/shared/tests/api-schemas.test.ts` for T003 and T004: a token of 43 base64url characters passes and 42, 44 or other characters fail; `" Kari@Example.com "` becomes `kari@example.com`; a non-address and a 255-character address fail; `{ confirm: true }` passes and `{ confirm: "yes" }` and `{}` fail; a pull answer without `people` fails.

### Server foundation

- [X] T006 Add the migration `apps/server/drizzle/0003_sharing.sql` and the matching tables and columns in `apps/server/src/db/schema.ts`, with Drizzle's snapshot and journal in `apps/server/drizzle/meta/`:
  - the `invitation` table with every column and the index in `data-model.md` (`invitation.id`, `invitation.list_id`, `invitation.token_hash` unique, `invitation.created_by`, `invitation.created_at`, `invitation.expires_at`, `invitation.revoked_at`, `invitation.claimed_by`, `invitation.used_at`, `invitation.used_by`);
  - the `allowed_email` table with `allowed_email.id`, `allowed_email.email`, `allowed_email.added_by`, `allowed_email.added_at`, `allowed_email.removed_by`, `allowed_email.deleted_at` and the partial unique index;
  - `user.invited_by`, `user.deleted_at`, and `invitation` as a value of `user.registered_via`;
  - `membership.removed_by`.
- [X] T007 [P] Write `apps/server/tests/unit/migration-0003.test.ts`, in the style of `migration-0002.test.ts`: the migration runs on a database at 0002 with data; the unique token hash and the partial unique email index hold; two removed rows with a null email are allowed.
- [X] T008 [P] Add `invitation.use` and `account.delete` to `userActions` in `apps/server/src/access/policy.ts`, allowed for any signed-in user ([contracts/access-layer.md](contracts/access-layer.md#new-user-actions)). Extend `apps/server/tests/unit/access/policy.test.ts`: both actions for each actor, and `member.invite`, `member.remove`, `list.transferOwnership` and `list.leave` with a removed member counted as a non-member.
- [X] T009 [P] Create `apps/server/src/sharing/versions.ts`: helpers that take the next value from `sync_counter` and set `version` and `updated_at` on membership, list and task rows written outside push, inside the caller's transaction (feature 3 R2). Cover it in `apps/server/tests/unit/sharing/versions.test.ts`.
- [X] T010 Create `apps/server/src/live/hub.ts` ([contracts/live-updates.md](contracts/live-updates.md#recipients), [research R2](research.md#r2-who-receives-an-event-and-the-access-check-for-each-one)):
  - `LiveHub` keeps open streams per user with each stream's actor;
  - `notify({ version, listIds })` sends to a stream only when `decide(actor, "list.view", { listId, lookup: liveLookup(db) })` allows any list in `listIds`;
  - add `liveLookup(db)` to `apps/server/src/access/membership.ts`: `membershipLookup` without the list's `deleted_at` check ([contracts/access-layer.md](contracts/access-layer.md#membership-lookup-and-visible-lists)), with a test in `apps/server/tests/unit/access/membership.test.ts`;
  - events are combined per stream for 50 ms, keeping the highest version;
  - `closeUser(userId)` closes that user's streams without an event; `closeAll()` closes every stream; `count()` gives the number of open streams.

  Write `apps/server/tests/unit/live/hub.test.ts` with fake streams: the recipient rule for owner, editor, non-member, administrator and removed member; a removed member gets no event; the members of a deleted list get the event; 10 notifies within 50 ms make one event with the highest version.
- [X] T011 Create `apps/server/src/live/route.ts`: `GET /api/live` declared `signedIn`, with `streamSSE` from `hono/streaming`; it sends `retry: 3000`, then `hello` with the current `sync_counter`, a `: ping` comment every 25 seconds, re-checks the session every 5 minutes and closes it when no longer valid and confirmed. The request log records the route, status and duration when the stream ends, and no events. Create the hub in `apps/server/src/main.ts` and pass it to `apps/server/src/app.ts` and every writer; close all streams when the writer lease is lost and on shutdown, before the HTTP server closes ([contracts/live-updates.md](contracts/live-updates.md#lifetime)). Tests can give each app its own hub.
- [X] T012 Create `apps/server/src/sharing/members.ts` with `nextOwner(tx, listId, leavingUserId)`: the active member with the smallest `membership.added_at`, ties broken by the smaller user ID ([data-model.md](data-model.md#the-next-owner)), and `transferOwnership(tx, listId, fromUserId, toUserId)`, which demotes before it promotes so the one-owner index holds ([data-model.md](data-model.md#membership-changed)). Both raise versions with T009. Write `apps/server/tests/unit/sharing/members.test.ts` for both, including a tie.
- [X] T013 Create `apps/server/src/account/delete.ts` with `deleteAccount(tx, userId, now)`, the transaction in [research R8](research.md#r8-deleting-an-account) steps 1 to 5:
  - each owned list passes to `nextOwner` (T012) or gets `deleted_at`;
  - every membership gets `membership.deleted_at` and `membership.removed_by` set to the user's own ID;
  - invitations the user created get `invitation.revoked_at`, and claims the user holds are cleared (`invitation.claimed_by`);
  - the user row is kept as in `data-model.md` `user.deleted_at`, with `name`, `email`, `image`, `language` and `last_active_at` cleared as that row says;
  - rows in `account`, `session` and `sign_in_handoff` for the user are deleted;
  - it returns the touched list IDs, for the caller to pass to `liveHub.notify`; the caller then calls `liveHub.closeUser`.

  The HTTP route comes in US5; US1's decline also calls this function. Cover it in `apps/server/tests/unit/account/delete.test.ts`.
- [X] T014 Add `peopleFor(db, userId)` to `apps/server/src/access/membership.ts`: `{ id, name, deleted }` for every user with any membership row, active or ended, in a list the user can see; a deleted user gets `name: ""` and `deleted: true`; no email address ([research R9](research.md#r9-names-of-other-members-on-the-device)). Change `apps/server/src/sync/pull.ts` and `apps/server/src/sync/rows.ts` so membership rows carry `removedBy` and every pull answer carries `people` in full, also when the user sees no list. Extend `apps/server/tests/unit/access/membership.test.ts` and `apps/server/tests/unit/sync/pull.test.ts`.

### Device foundation

- [X] T015 [P] Add Dexie version 2 to `apps/web/src/store/db.ts` exactly as in [contracts/local-store.md](contracts/local-store.md#database-dexie-version-2), with the `people` table and `liveVersion` in `meta` ([data-model.md](data-model.md#on-the-device-dexie-version-2)). Leave version 1 as written.
- [X] T016 Change `apps/web/src/store/pull.ts` to follow local-store rule 9: each pull replaces `people` in full, in the same transaction as the page that carried it, and stores `removedBy` on memberships. Add `usePerson(id)` and `useMembers(listId)` (owner first) to `apps/web/src/store/queries.ts`. Extend `apps/web/tests/store-pull.test.ts`, and test the version 1 to 2 upgrade in `apps/web/tests/store-db.test.ts`.
- [X] T017 [P] Create `apps/web/src/components/person-name.tsx`: a person's name with `initialsFor(name)` from `packages/shared/src/profile/initials.ts`, the translated "Deleted user" for `deleted: true`, and nothing for an unknown ID. Initials are hidden from the screen reader and the name is read instead (FR-049). Add `people.deletedUser` to `packages/shared/src/i18n/en.json` and `nb.json`. Test it in `apps/web/tests/person-name.test.tsx`.

### Test support

- [X] T018 Create `apps/server/tests/support/sharing.ts` with helpers that build the six actors in [contracts/access-layer.md](contracts/access-layer.md#tests-sv-05-fr-046-sc-010): an owner with a list, an editor who joined through an invitation (inserted directly until US1 exists, then through the accept endpoint), a non-member, a removed member, the administrator and no session, each with a session cookie. Check whether `apps/server/scripts/fake-microsoft.ts` and `apps/server/tests/support/fake-microsoft.ts` can already sign in several distinct users, and add what is missing.

**Checkpoint**: `pnpm lint`, `pnpm build` and `pnpm test` pass. The pull sends `people`, the live route answers, and nothing visible has changed yet.

---

## Phase 3: User Story 1 - Invite someone to a list with a link (Priority: P1) 🎯 MVP

**Goal**: The owner creates a link and shares it; the invitee signs in, with a new account if needed, sees the invitation and joins as editor. Shared lists are marked (spec FR-001 to FR-009, FR-021, FR-022).

**Independent Test**: As A, create a list and an invitation link. As B, open the link, sign in and join. B has the list as editor; A's header shows 2 members and the home page marks the list as shared. Opening the same link as C says it no longer works.

### Tests for User Story 1

- [X] T019 [P] [US1] Write `apps/server/tests/unit/sharing/invitations.test.ts`: tokens are 32 random bytes in base64url, the stored hash is SHA-256 hex (`data-model.md` `invitation.token_hash`), and the state function gives active, used, revoked and expired from the server's time, as in [data-model.md](data-model.md#invitation-new-not-synced), and unavailable when the list is deleted.
- [X] T020 [P] [US1] Write `apps/server/tests/integration/invitations.test.ts` ([contracts/http-api.md](contracts/http-api.md#invitations)): create, look up, accept; a second accept gets `409 unavailable`; expired, revoked and unknown tokens get `unavailable`; a member and the owner get `member` and the link stays unused; decline leaves the link usable; creating for a list not on the server or deleted gets `403`; a link to a list deleted after the link was made gets `unavailable` on lookup, accept and sign-in; a link claimed by a new account gives `unavailable` to another user who already had an account; accept answers within one transaction and raises the membership's version.
- [X] T021 [P] [US1] Extend `apps/server/tests/integration/sign-in.test.ts` with the fake Microsoft: a person neither on the allowlist nor the administrator gets an account through a valid link, with `user.registered_via` `invitation` and `user.invited_by` set; an unusable token gives `not_invited`; two new people racing for one link end with one account and the second is refused; a new person who declines has their account deleted and the claim cleared (FR-006, FR-007, research R5).
- [X] T022 [P] [US1] Create `apps/server/tests/integration/sharing-access.test.ts` and add the invitation routes: the expected status for each of the six actors on create, lookup, accept and decline (an editor gets `403` on create), per [contracts/access-layer.md](contracts/access-layer.md#tests-sv-05-fr-046-sc-010). Later stories add their routes to this file.
- [X] T023 [P] [US1] Write `apps/web/tests/invite-page.test.tsx`: the token is read from the fragment, kept in `sessionStorage["muni.invitation"]` and removed from the address bar; not signed in leads to sign-in with `next=/invite`; the valid, member, unavailable and offline states; "Join" opens the list and "No thanks" leaves; axe finds no violations in both languages and themes.
- [X] T024 [P] [US1] Write `apps/web/tests/sharing-button.test.tsx` and extend `apps/web/tests/home-page.test.tsx` and `apps/web/tests/list-page.test.tsx`: the header control reads "Add person" for one member and "2 members" for two; the home page shows the "Shared" icon only for lists with more than one member; an editor's members page offers no invite.

### Implementation for User Story 1

- [X] T025 [US1] Create `apps/server/src/sharing/invitations.ts` with the token functions from T019 and the routes `POST /api/lists/:listId/invitations` (`member.invite`), `POST /api/invitations/lookup`, `/accept` and `/decline` (`signedIn`, `invitation.use`), as in [contracts/http-api.md](contracts/http-api.md#invitations). Rules:
  - `invitation.expires_at` is `invitation.created_at` + 7 days, server time;
  - the token is returned only by create, and never logged;
  - lookup gives `member` for an active member whatever the link's state, otherwise `valid` only for an active link (its list not deleted) not claimed by another account (`invitation.claimed_by`), otherwise `unavailable`;
  - accept creates or revives the membership as editor (reviving clears `membership.deleted_at` and `membership.removed_by` and sets `membership.added_at` to now), sets `invitation.used_at` and `invitation.used_by` with a conditional update so the first of two racing accepts wins, raises versions with T009, and calls `liveHub.notify` with the list;
  - decline deletes the account with `deleteAccount` (T013) only when the user's `user.registered_via` is `invitation`, they hold this link's claim and have no memberships; then it clears the claim, removes the session cookie and answers `accountDeleted: true`.

  Every write goes through the write gate. Register the routes in `apps/server/src/app.ts`.
- [X] T026 [US1] Change `apps/server/src/auth/auth.ts` ([research R5](research.md#r5-carrying-the-invitation-through-sign-in-and-creating-the-account)):
  - a `hooks.before` middleware on `/sign-in/social` reads `additionalData.invitation`, and when the invitation is active and unclaimed calls `addOAuthServerContext({ invitationId })`; an unusable token is ignored;
  - the user-create hook tries admin, then allowlist, then the invitation from `getOAuthState().serverContext`, which gives `registeredVia: "invitation"` and `invitedBy` (`user.invited_by`) set to `invitation.created_by`; anyone else gets `not_invited`;
  - the create hook's `after` step claims the invitation with `claimed_by IS NULL`; when the claim fails, it deletes the new account and the person is told the invitation has been used.

  Extend `NewAccountRoute` in `apps/server/src/auth/access-rules.ts` with `invitation`.
- [X] T027 [P] [US1] Change `apps/web/src/sign-in-flow.ts` so `startSignIn` sends `additionalData: { invitation }` from `sessionStorage["muni.invitation"]` when it is set ([contracts/local-store.md](contracts/local-store.md#pending-invitation)).
- [X] T028 [P] [US1] Create `apps/web/src/store/sharing.ts` with the online-only calls of local-store rule 11 for this story: `createInvitation(listId)` (refused with "needs a connection" offline, or while a `list.create` for the list is still in the outbox, FR-002), `lookupInvitation`, `acceptInvitation` (starts a sync at once) and `declineInvitation`. Offline or on a network failure they change nothing on the device.
- [X] T029 [US1] Create `apps/web/src/pages/invite-page.tsx` at `/invite`, as tested in T023 and described in [research R11](research.md#r11-sharing-controls-and-screens): the token handling in [contracts/local-store.md](contracts/local-store.md#pending-invitation); "«inviter» has invited you to «list»" with "Join" and "No thanks"; already a member opens the list with a message; unavailable says to ask for a new link and removes the token; offline says joining needs a connection; declining with `accountDeleted` goes to the sign-in page with a short message. Joining is announced. Register the route in `apps/web/src/app.tsx`, and make sure the sign-in handoff returns to `/invite`.
- [X] T030 [P] [US1] Create `apps/web/src/components/sharing-button.tsx` (UX-04, FR-022): an `.icon-button` with the `personAdd` icon and the label "Add person" for one member, and the `people` icon with the count and the label "«n» members" for more, linking to `/lists/:listId/members`. Add the two icons to `apps/web/scripts/icons.ts` and regenerate `apps/web/src/components/fluent-icons.ts`. Put the control in the header of `apps/web/src/pages/list-page.tsx`.
- [X] T031 [P] [US1] Show a `people` icon labelled "Shared" on each list with more than one member in `apps/web/src/components/list-row.tsx`, used by `apps/web/src/pages/home-page.tsx` (L-04, FR-021).
- [X] T032 [US1] Create `apps/web/src/pages/members-page.tsx` at `/lists/:listId/members` with a back arrow to the list and, for the owner only, "Invite with link": it calls `createInvitation`, builds `<origin>/invite#<token>`, and calls `navigator.share({ text, url })` with the share text in the owner's language, or copies the link and says so, reusing the approach in `apps/web/src/lists/share-text.ts` (FR-001). Register the route in `apps/web/src/app.tsx`. US3 and US4 add the rest of this page.
- [X] T033 [P] [US1] Add every US1 text to `packages/shared/src/i18n/en.json` and `nb.json`: the sharing control labels with plural forms, "Shared", "Invite with link", the share text, "Link copied", the invitation page's states, the joined announcement, and "needs a connection" for inviting and joining.

**Checkpoint**: Two users can share a list through a link; the list is marked shared; changes reach the other at their next sync as in feature 3.

---

## Phase 4: User Story 2 - See each other's changes at once (Priority: P1)

**Goal**: While the app is open and visible, a change by one member shows on the others' screens within 2 seconds, and shared lists show who added and completed each task (spec FR-023 to FR-031).

**Independent Test**: Two devices with the same shared list open. Add, complete, edit, reorder and delete on one; each change shows on the other within 2 seconds without touching it. Open a task to see who added it; open "Completed" to see who completed each.

### Tests for User Story 2

- [X] T034 [P] [US2] Write `apps/server/tests/integration/live.test.ts` ([contracts/live-updates.md](contracts/live-updates.md)): `hello` with the current version on connect; `changed` after another member's push and after an accept; nothing to a non-member or the administrator; the writer's own other streams get the event; deleting a shared list sends `changed` to every member; a stream without a session gets `401`. Add `GET /api/live` for each actor to `apps/server/tests/integration/sharing-access.test.ts`.
- [X] T035 [P] [US2] Write `apps/web/tests/live-client.test.ts` with a fake `EventSource`: the stream opens only while signed in, online, visible and holding the Web Lock `muni-live`; `hello` or `changed` above `meta.version` starts a sync at once; a closed `EventSource` reconnects after `retryDelay(failures)`; an error on the stream starts a sync; hiding the page closes the stream and showing it opens it again; the live stream does not change `useSyncStatus()`.
- [X] T036 [P] [US2] Extend `apps/web/tests/task-page.test.tsx`, `apps/web/tests/completed-section.test.tsx` and `apps/web/tests/reorder.test.tsx`: added by and completed by show in a shared list and not in a list with only its owner; "Deleted user" for a deleted person; a pulled change to a focused field waits until blur; a pulled reorder during a drag is applied on drop; the announcer is not called for pulled changes.

### Implementation for User Story 2

- [X] T037 [US2] Call `liveHub.notify({ version, listIds })` in `apps/server/src/sync/push.ts` after a push with applied changes commits, with the lists those changes touched ([contracts/live-updates.md](contracts/live-updates.md#recipients)).
- [X] T038 [US2] Create `apps/web/src/store/live.ts` as in [contracts/live-updates.md](contracts/live-updates.md#the-apps-side): the open conditions, the Web Lock `muni-live`, the events, the reconnect with `retryDelay` from `apps/web/src/store/sync.ts`, and closing on hidden. Store the last event's version in `meta.liveVersion`. When the stream ends with an error, start a sync, so a `401` reaches the account-gone path (US5). Add a way in `apps/web/src/store/sync.ts` to start a sync without the 500 ms change delay, and start and stop the live client where `startSync` and `stopSync` are called in `apps/web/src/session.tsx`.
- [X] T039 [P] [US2] Show who added the task, and for a completed task who completed it and when, with `PersonName` (T017), in `apps/web/src/pages/task-page.tsx`, only when the list has more than one member (FR-029, FR-031).
- [X] T040 [P] [US2] Show who completed each task in `apps/web/src/components/completed-section.tsx`, only in a shared list (FR-030).
- [X] T041 [US2] In `apps/web/src/pages/task-page.tsx`, keep a draft of a field while it has focus, and show a pulled change to that field only after blur or when the draft still equals the old value ([research R10](research.md#r10-live-changes-on-screen), FR-028).
- [X] T042 [P] [US2] In `apps/web/src/components/sortable-tasks.tsx`, keep the order from the start of a drag while it lasts, and apply the newest order on drop (FR-028). Check that `apps/web/src/components/announcer.tsx` is called only for the user's own actions, not for rows stored by a pull.
- [X] T043 [P] [US2] Add every US2 text to `packages/shared/src/i18n/en.json` and `nb.json`: "Added by «name»", "Completed by «name» «date»".

**Checkpoint**: Two open devices see each other's changes within 2 seconds, and shared lists show who did what.

---

## Phase 5: User Story 3 - See and manage the members (Priority: P2)

**Goal**: Every member sees the members; the owner sees and revokes working invitations and removes members; a removed member's device drops the list with one message (spec FR-010 to FR-014, FR-018, FR-020).

**Independent Test**: As owner, open the members page of a shared list and see names, initials and roles, and the working invitations. Revoke one and see the link stop working. Remove a member: the server refuses them at once, the list leaves their device at its next sync with one message, and their offline changes are rejected.

### Tests for User Story 3

- [X] T044 [P] [US3] Write `apps/server/tests/integration/members.test.ts` for listing and revoking invitations and removing members ([contracts/http-api.md](contracts/http-api.md#members)): revoke answers `204` twice and `404` for another list's invitation; removing the owner gets `400`, a non-member `404`; a removed member's push is `forbidden` and their pull returns only their own ended membership, with `removedBy`; a first pull leaves ended memberships out; a removed member who rejoins with a new link gets the same row back with a new `added_at`. Extend `apps/server/tests/integration/live.test.ts`: a removed member gets no event from the moment of removal, and their next pull removes the list. Add the routes for each actor to `apps/server/tests/integration/sharing-access.test.ts`, including the target rules.
- [X] T045 [P] [US3] Extend `apps/web/tests/store-pull.test.ts` for local-store rule 10: the device's own ended membership removes the list, its tasks and memberships and drops its outbox entries in the same transaction; one "You no longer have access to «name»" message when `removedBy` is another user, none when it is the user; `forbidden` rejections for the list in the same sync fold into that message.
- [X] T046 [P] [US3] Write `apps/web/tests/members-page.test.tsx`: members owner first with initials, name and role; the owner sees invitations with created and expires dates, "Revoke" and "Remove" with a confirmation; an editor sees neither; offline actions say a connection is needed; removal and revoking are announced; axe in both languages and themes.

### Implementation for User Story 3

- [X] T047 [US3] Add `GET` and `DELETE /api/lists/:listId/invitations[/:invitationId]` to `apps/server/src/sharing/invitations.ts` (`member.invite`): active invitations newest first; revoking sets `invitation.revoked_at` and checks that the invitation belongs to the list in the path ([contracts/access-layer.md](contracts/access-layer.md#rules-about-the-target-member)).
- [X] T048 [US3] Add `DELETE /api/lists/:listId/members/:userId` (`member.remove`) to `apps/server/src/sharing/members.ts`: the target must be an active member and not the owner; it sets `membership.deleted_at` and `membership.removed_by`, raises the version, and notifies the list. Register it in `apps/server/src/app.ts`.
- [X] T049 [US3] Add `ownEndedMemberships(db, userId, since)` to `apps/server/src/access/membership.ts`, and use it in `apps/server/src/sync/pull.ts` so a non-first pull returns the user's own membership rows ended after `since`, and nothing else about those lists ([research R6](research.md#r6-members-leaving-removal-and-how-a-device-learns-of-it)).
- [X] T050 [US3] Implement local-store rule 10 in `apps/web/src/store/pull.ts`, with the message through the existing sync messages in `apps/web/src/components/sync-messages.tsx`, and folding of `forbidden` rejections in `storeRejected`.
- [X] T051 [US3] Add `listInvitations`, `revokeInvitation` and `removeMember` to `apps/web/src/store/sharing.ts`, and extend `apps/web/src/pages/members-page.tsx`: the member list with `PersonName` and role, owner first, full names beside initials; for the owner, the working invitations fetched online with "Revoke", and "Remove" on each editor with a confirmation.
- [X] T052 [P] [US3] Add every US3 text to `packages/shared/src/i18n/en.json` and `nb.json`: roles, the invitations section, created and expires, "Revoke", "Remove", the remove confirmation, the announcements and "You no longer have access to «name»".

**Checkpoint**: The owner manages members and links, and a removed member loses the list.

---

## Phase 6: User Story 4 - Leave a list, or hand it over (Priority: P2)

**Goal**: An editor leaves; the owner of a shared list transfers ownership first; deleting a shared list warns that it is deleted for everyone (spec FR-015 to FR-017, FR-019).

**Independent Test**: As editor, leave a shared list; it is gone from all your devices and the others see one member fewer. As owner, try to leave and be told to transfer first; transfer to an editor, see the roles swap, then leave.

### Tests for User Story 4

- [X] T053 [P] [US4] Extend `apps/server/tests/integration/members.test.ts`: leave sets `membership.deleted_at` with `membership.removed_by` null and answers `204`; an owner gets `403` on leave; transfer to an active editor swaps roles in one transaction and keeps one owner; transfer to a non-member or a removed member gets `400`; tasks the leaver added keep `created_by`. Add leave and transfer for each actor to `apps/server/tests/integration/sharing-access.test.ts`.
- [X] T054 [P] [US4] Extend `apps/web/tests/members-page.test.tsx` and `apps/web/tests/list-menu.test.tsx`: an editor sees "Leave list" with a confirmation, and the list leaves the device at once; an owner with members sees the explanation and "Make another member owner"; an owner alone is offered no leave; deleting a shared list says it is deleted for all members.

### Implementation for User Story 4

- [X] T055 [US4] Add `POST /api/lists/:listId/leave` (`list.leave`) and `PUT /api/lists/:listId/owner` (`list.transferOwnership`, body from T003) to `apps/server/src/sharing/members.ts`, using `transferOwnership` (T012), raising versions and notifying the list.
- [X] T056 [US4] Add `leaveList` and `transferOwnership` to `apps/web/src/store/sharing.ts`; on a successful leave, remove the list, its tasks, memberships and outbox entries from the device and start a sync (local-store rule 11).
- [X] T057 [US4] Extend `apps/web/src/pages/members-page.tsx`: "Leave list" with a confirmation for an editor; for an owner with members, the explanation and "Make owner" on each editor, with a confirmation. Both are announced, and need a connection.
- [X] T058 [P] [US4] In `apps/web/src/components/list-menu.tsx`, make the delete confirmation for a shared list say it is deleted for all members (FR-019).
- [X] T059 [P] [US4] Add every US4 text to `packages/shared/src/i18n/en.json` and `nb.json`.

**Checkpoint**: Members can leave, and owners can hand a list over and then leave.

---

## Phase 7: User Story 5 - Delete my account (Priority: P2)

**Goal**: A user deletes their account and data from settings; shared lists pass on; other devices learn of it and wipe their copy (spec FR-032 to FR-037).

**Independent Test**: As K, own a private list and a shared list and edit a third. Delete K's account: signed out everywhere, the private list gone, the shared list owned by the longest member, K gone from both shared lists' members, and K's name and email address nowhere in the database outside the allowlist. Signing in again as K works only as for a new person.

### Tests for User Story 5

- [X] T060 [P] [US5] Write `apps/server/tests/integration/account-delete.test.ts`: without `confirm: true` the answer is `400`; private lists are deleted; shared lists pass to the longest member; memberships end; invitations are revoked; sessions, sign-in accounts and handoffs are gone; a scan of every table except `allowed_email` finds neither the name nor the email address (SC-008); `session-status?user=<id>` gives `account: "deleted"`; signing in again without an invitation is refused, and with the address on the allowlist gives a new empty account. Extend `apps/server/tests/integration/live.test.ts`: the deleted user's streams are closed, and the other members get `changed`. Add `DELETE /api/me` for each actor to `apps/server/tests/integration/sharing-access.test.ts`.
- [X] T061 [P] [US5] Write `apps/web/tests/delete-account-page.test.tsx` and `apps/web/tests/store-account.test.ts`: the page explains what happens, needs a checkbox before the button, and says a connection is needed offline; after a `401` with `account: "deleted"` the Dexie database is deleted and the sign-in page says the account has been deleted; with any other answer the outbox is kept and the user is asked to sign in; axe in both languages and themes.

### Implementation for User Story 5

- [X] T062 [US5] Add `DELETE /api/me` (`signedIn`, `account.delete`) in `apps/server/src/account/delete.ts`, calling `deleteAccount` (T013) through the write gate, then `liveHub.notify` for the touched lists and `liveHub.closeUser(userId)`, and removing the session cookie. Register it in `apps/server/src/app.ts`.
- [X] T063 [P] [US5] Add `account: "deleted"` to `apps/server/src/api/session-status.ts` when `user` names a user with `user.deleted_at` set; any other value leaves the answer as it was.
- [X] T064 [US5] Create `apps/web/src/store/account.ts` with the path in [contracts/local-store.md](contracts/local-store.md#the-account-is-gone), and call it after a `401` on push or pull in `apps/web/src/store/sync.ts`. This also covers the sync that `apps/web/src/store/live.ts` starts when its stream ends with an error.
- [X] T065 [US5] Create `apps/web/src/pages/delete-account-page.tsx` at `/settings/delete-account` ([research R11](research.md#r11-sharing-controls-and-screens)) and link to it from `apps/web/src/pages/settings-page.tsx`. Register the route in `apps/web/src/app.tsx`.
- [X] T066 [P] [US5] Add every US5 text to `packages/shared/src/i18n/en.json` and `nb.json`: the page, the checkbox, the button, "Your account has been deleted" and the offline message.

**Checkpoint**: A user can delete their account, and no personal data is left outside the allowlist.

---

## Phase 8: User Story 6 - The administrator manages the allowlist in the app (Priority: P2)

**Goal**: The allowlist moves from Key Vault to the database and the admin page (ADR-024, spec FR-038 to FR-043).

**Independent Test**: As administrator, add an address on the admin page and sign in with it in another browser, with no deployment. Remove an address: a person with it and no account can no longer create one; a person with an account still signs in.

### Tests for User Story 6

- [X] T067 [P] [US6] Write `apps/server/tests/integration/allowlist.test.ts`: add, list sorted by address and remove; a duplicate gets `409 already_listed` and an invalid address `400`; mixed case and spaces match; a removed row keeps no address and the same address can be added again as a new row; sign-in follows the table at once (SC-009); removing an address does not block an existing account. Add the three routes for each actor to `apps/server/tests/integration/sharing-access.test.ts`: only the administrator gets `200`, others `403`, no session `401`.
- [X] T068 [P] [US6] Extend `apps/web/tests/admin-page.test.tsx`: the allowlist section lists addresses with added dates, adds one with a field and shows the reasons an address is refused, and removes one after a confirmation; axe in both languages and themes.
- [X] T069 [P] [US6] Change `infra/tests/secrets.bats`: check 7 passes without `ALLOWED-EMAILS`, also when the running app still references it ([research R7](research.md#r7-the-allowlist-in-the-database-adr-024)).

### Implementation for User Story 6

- [X] T070 [US6] Create `apps/server/src/auth/allowlist-store.ts` that reads and writes `allowed_email` through the write gate: `allowed_email.email` is normalised with the shared `allowlistEmail` schema; removal sets `allowed_email.deleted_at` and `allowed_email.removed_by` and clears `allowed_email.email` (FR-042). Change `apps/server/src/auth/access-rules.ts` to ask the store in place of `parseAllowlist`, and update `apps/server/tests/unit/auth/access-rules.test.ts`.
- [X] T071 [US6] Add `GET`, `POST` and `DELETE /api/admin/allowlist[/:id]`, declared `admin`, to `apps/server/src/api/admin.ts` ([contracts/http-api.md](contracts/http-api.md#allowlist-adr-024)). Logs hold the outcome and count, never an address.
- [X] T072 [US6] Remove `ALLOWED_EMAILS` from `apps/server/src/config.ts`, `apps/server/src/main.ts`, `apps/server/tests/unit/config.test.ts` and `.env.example`. Seed `allowed_email` rows where tests and end-to-end runs relied on it: `apps/server/tests/support/fake-microsoft.ts` and `apps/web/playwright.config.ts` (with a seed step in `apps/web/e2e/support.ts` or the server's test start).
- [X] T073 [US6] Remove `ALLOWED-EMAILS` from the secret list in `infra/lib/secrets.sh`, and make check 7 ignore names the template no longer uses when it looks for missing secrets. Update `docs/deployment.md` to say the allowlist is managed on the admin page, and add a note to `specs/002-sign-in-and-access/contracts/runtime-config.md` that `ALLOWED_EMAILS` was removed in feature 4.
- [X] T074 [US6] Add the "Allowlist" section with `apps/web/src/components/allowlist.tsx` to `apps/web/src/pages/admin-page.tsx` ([research R11](research.md#r11-sharing-controls-and-screens)), with the add and remove calls in `apps/web/src/api.ts`.
- [X] T075 [P] [US6] Add every US6 text to `packages/shared/src/i18n/en.json` and `nb.json`: the section, the field, the refusal reasons, "Remove" and its confirmation.
- [X] T076 [US6] Commit this story with the trailer `Upgrade-Note: The allowlist moves to the admin page. After updating, the administrator adds the addresses there; the Key Vault secret ALLOWED-EMAILS is no longer used and can be deleted.` (AGENTS.md, FR-043).

**Checkpoint**: The allowlist lives in the app, and no configuration mentions it.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: The checks that span every story, then the main installation and real phones.

- [X] T077 [P] Extend `apps/server/tests/integration/logs.test.ts`: after running every action in this feature, including a live stream and account deletion, the logs contain no token, display name, email address, list name or task title (FR-047, SC-013).
- [X] T078 [P] Confirm `apps/server/tests/unit/access/routes.test.ts` fails on any `/api` route without a declaration, `GET /api/live` included, and that every route in this feature is declared (FR-044).
- [X] T079 [P] Write `apps/web/e2e/sharing.spec.ts` with two browser contexts as two users: A invites, B joins, and A's header shows 2 members; a task B adds shows on A's page within 2 seconds without a reload (SC-003); A and B change the same task at once and both end with the same task (SC-004); A removes B, and the list disappears from B's page; a third user deletes their account and is signed out.
- [X] T080 Run `pnpm lint && pnpm build && pnpm test`, `pnpm test:integration`, `pnpm test:e2e` and `bats infra/tests`, and fix what fails (quickstart section 1).
- [ ] T081 Walk through quickstart section 2 by hand with two browsers and the fake Microsoft, and count the taps to the share menu (SC-001).
- [X] T082 After the deploy, run quickstart section 3 on the main installation: the allowlist on the admin page, live updates on two phones on mobile data (SC-003), a deployment during use, and the Application Insights logs (SC-013).
- [X] T083 Run quickstart section 4 on an Android phone (SC-002, SH-01). The TalkBack checks were dropped (2026-12-14). Leave the iPhone rows open until an iPhone is available, and say so in the roadmap. Done on an Android phone and an iPhone (2026-12-14).
- [X] T084 [P] Update the status of feature 4 in `docs/roadmap.md` and `AGENTS.md`, and the "Not yet checked" notes, when the feature is deployed and checked.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 first; it decides whether US1's sign-in path works as planned.
- **Foundational (Phase 2)**: depends on Setup, and blocks every story. Within it: T003 and T004 before T005; T006 before T007, T009 to T014; T009 before T012 and T013; T012 before T013; T004 before T014 and T016; T015 before T016.
- **User stories (Phases 3 to 8)**: depend on Phase 2.
- **Polish (Phase 9)**: depends on every story it checks. T079 needs US1, US2, US3 and US5.

### User Story Dependencies

- **US1 (P1)**: only Phase 2. Decline uses `deleteAccount` from T013.
- **US2 (P1)**: only Phase 2. It is visible only with a shared list, so test it after US1, or with memberships inserted directly.
- **US3 (P2)**: the members page from US1 (T032), and the invitation routes file from US1 (T025).
- **US4 (P2)**: US3's members page (T051).
- **US5 (P2)**: only Phase 2; a deleted account is found live through the sync that US2's `live.ts` (T038) starts on a stream error.
- **US6 (P2)**: only Phase 2. It can be built at any time after Phase 2, and its commit needs its own `Upgrade-Note:`.

### Within Each User Story

- Tests first, and they fail before the implementation.
- Server routes before the app's calls, and the app's calls before the pages.
- Translations in the same commit as the pages that use them, so the translation test passes.

### Parallel Opportunities

- T002 beside T001.
- In Phase 2: T003, T004, T008, T009 and T015 together; T007 and T017 once their inputs exist.
- The test tasks of each story together.
- After Phase 2, US1, US2, US5 and US6 can go side by side; they share `packages/shared/src/i18n/*.json`, `apps/server/src/app.ts`, `apps/web/src/app.tsx` and `apps/server/tests/integration/sharing-access.test.ts`, so merge those with care.

---

## Parallel Example: User Story 1

```bash
# Tests for User Story 1 together:
Task: "T019 Token and state unit tests in apps/server/tests/unit/sharing/invitations.test.ts"
Task: "T020 Invitation integration tests in apps/server/tests/integration/invitations.test.ts"
Task: "T021 Sign-in through a link in apps/server/tests/integration/sign-in.test.ts"
Task: "T022 Access tests in apps/server/tests/integration/sharing-access.test.ts"
Task: "T023 Invitation page tests in apps/web/tests/invite-page.test.tsx"
Task: "T024 Sharing control tests in apps/web/tests/sharing-button.test.tsx"

# Once T025 and T026 are done, these together:
Task: "T027 additionalData in apps/web/src/sign-in-flow.ts"
Task: "T028 Online-only calls in apps/web/src/store/sharing.ts"
Task: "T030 Sharing control in apps/web/src/components/sharing-button.tsx"
Task: "T031 Shared icon in apps/web/src/components/list-row.tsx"
```

## Parallel Example: User Story 2

```bash
Task: "T034 Live stream tests in apps/server/tests/integration/live.test.ts"
Task: "T035 Live client tests in apps/web/tests/live-client.test.ts"
Task: "T036 Screen tests in apps/web/tests/task-page.test.tsx and friends"

# After T038:
Task: "T039 Added by in apps/web/src/pages/task-page.tsx"
Task: "T040 Completed by in apps/web/src/components/completed-section.tsx"
Task: "T042 Drag order in apps/web/src/components/sortable-tasks.tsx"
```

---

## Implementation Strategy

### MVP First (User Stories 1 and 2)

1. Phase 1: confirm the Better Auth hook (T001).
2. Phase 2: the foundation.
3. US1: invite and join. **Validate**: two users share a list.
4. US2: live updates and who did what. **Validate**: changes show within 2 seconds.
5. Deploy: sharing works, even though members cannot yet be removed.

### Incremental Delivery

1. Setup and Foundational, then deploy: nothing visible changes, and the pull carries `people`.
2. US1 and US2, then deploy: the MVP.
3. US3 and US4, then deploy: members can be managed.
4. US5, then deploy: AC-05.
5. US6, then deploy with its `Upgrade-Note:`.
6. Polish: the main installation and phones.

Every push to `main` that changes what runs is deployed and released (AGENTS.md), so each step must pass every check before it is pushed.

---

## Notes

- [P] tasks touch different files and do not depend on unfinished tasks.
- Every write goes through the write gate, raises versions on synced rows and notifies the live hub (ADR-022, [contracts/http-api.md](contracts/http-api.md)).
- Every new route is declared in the access layer, and every live event goes through `decide` (ADR-009).
- No token, name, email address, list name or task title in logs (ADR-014).
