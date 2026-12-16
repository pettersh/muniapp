---

description: "Task list for feature 7b, invite only and requests to join"
---

# Tasks: Invite only and requests to join

**Input**: Design documents from `specs/009-invite-only/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec requires:

- access tests for every action and role, including every way to create an account without approval (FR-031, SC-001);
- a database search for personal data after decisions (SC-006);
- decision support checked against counts by hand (SC-007);
- a log scan (FR-032, SC-008);
- axe checks (SC-009);
- the translation test (SC-010).

[quickstart.md](quickstart.md) section 1 lists them.

**Organization**: Tasks are grouped by user story.

- **Phase 2** holds what every story uses:
  - the shared schemas, limits and translations;
  - the migration;
  - the join pass and the requester in the access layer;
  - the new admin actions;
  - the sign-in refusal with `join_needed`, and the handoff's `join` state;
  - the person's state;
  - the installation settings.
- **US1 to US3 are P1**: the invite-only messages and the "Run by" text, backed requests, and deciding with decision support. US2's independent test approves a request, so US2 and US3 are delivered together.
- **US4 and US5 are P2**: requests without a backer, and the invitation to Muni.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US5 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` and `packages/shared/tests/` for shared schemas and translations
- `apps/server/src/`, `apps/server/drizzle/` and `apps/server/tests/{unit,integration,support}/` for the server
- `apps/web/src/`, `apps/web/tests/` and `apps/web/e2e/` for the web app

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Mark the feature as started. No new package is added ([plan](plan.md#technical-context)).

- [X] T001 Set feature 7b's Status to "In progress" in `docs/roadmap.md`, and update the project status paragraph in `AGENTS.md` to say feature 7b is being built.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The shared contract, the new tables, the join pass, the requester's access, the refused sign-in and the settings. Nothing changes for users with an account.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Shared contract

- [X] T002 Create `packages/shared/src/api/join.ts`, and export it from `packages/shared/src/index.ts`. It holds:
  - **the fixed limits** of [research R18](research.md#r18-the-fixed-limits-in-one-place), as named constants;
  - **`joinMessage`**: trimmed, at most 280 code points, empty → null (`data-model.md` `join_request.message`);
  - **`joinRequestBody`**: strict, with `message` optional;
  - **`joinState`**: a discriminated union on `state`, with every state and field of [contracts/join-api.md](contracts/join-api.md#get-apijoin), plus `runBy` and `email` on each;
  - **`joinAcceptResponse`**: `{ ok: true }` or `{ status: "member" }`;
  - **`aboutResponse`**: `{ runBy, adminName }`, both nullable;
  - **`joinSignals`**, **`joinAssessment`** and **`assessJoinRequest(signals)`**, as in [research R10](research.md#r10-decision-support-counted-when-shown-judged-by-one-shared-function):
    - `over_limit` when `users >= limit`;
    - `backer_blocked`;
    - `brought_in_blocked` when `broughtInBlocked > 0`;
    - the notes `no_backer` when `backer` is null, and `list_gone`.
- [X] T003 [P] Extend `packages/shared/src/api/admin.ts` as in [contracts/admin-api.md](contracts/admin-api.md). Everything is strict:
  - `joinRequestItem` and `adminRequestsResponse`, with `via`, `signals` and `assessment`;
  - `approveRequestBody` and `approveResponse`;
  - `overLimitError`, as `{ error: "over_limit", users, limit }`;
  - `muniInvitationEntry`, `muniInvitationListResponse` and `createMuniInvitationResponse`;
  - `installationSettings` and `updateSettingsBody`. `userLimit` follows `data-model.md` `installation_settings.user_limit`, and `runBy` follows `installation_settings.run_by`. The body needs at least one field;
  - the two new `adminUser.via` kinds, `request` with `backerName` and `muniInvitation` ([research R15](research.md#r15-how-users-got-in)).

  Add `confirmOverLimit` (optional) to the allowlist's add body in `packages/shared/src/api/allowlist.ts`.
- [X] T004 [P] Extend the other shared schemas:
  - `packages/shared/src/api/invitations.ts`: `invitationEntry` gains `state` (`active` or `waiting`, default `active`) and an optional `requesterName`;
  - `packages/shared/src/api/me.ts`: `meResponse` gains `openJoinRequests`, a nullable non-negative integer, default null;
  - `packages/shared/src/api/push.ts`: `pushPayloadKinds` gains `joinRequest` and `joinDecided`;
  - `packages/shared/src/api/handoff.ts`: the status gains the `join` state;
  - `packages/shared/src/api/errors.ts`: `signInErrorCodes` gains `join_needed`.

  Also add `muniInvitation` as an optional token beside `invitation` wherever the sign-in's `additionalData` is typed ([contracts/join-api.md](contracts/join-api.md#sign-in-what-changes)).
- [X] T005 [P] Add every key in [contracts/screens.md](contracts/screens.md#new-translation-keys) to `packages/shared/src/i18n/nb.json` and `packages/shared/src/i18n/en.json`:
  - with the English texts from [contracts/screens.md](contracts/screens.md) and [research R9](research.md#r9-notifications-to-the-administrator-and-to-the-backer), and Norwegian (Bokmål) translations;
  - with `_one` and `_other` plurals where a count is shown;
  - with `signIn.error.notInvited` changed as in the contract.

  The translation test in `packages/shared/tests/i18n.test.ts` must pass for both languages (FR-034, SC-010).
- [X] T006 Extend `packages/shared/tests/api-schemas.test.ts`, and create `packages/shared/tests/join.test.ts`, for T002 to T004:
  - the example answers in both contracts pass, and an extra field on any strict schema fails;
  - 280 emoji pass as a message, and 281 fail;
  - a `userLimit` of 0 or 1,001, and a `runBy` of 81 characters, fail;
  - an empty `PATCH` body fails;
  - `assessJoinRequest` gives the right result for: within limits; exactly at the limit; one over; a blocked backer; one blocked guest; no backer; and a list that is gone;
  - an old `invitationEntry` without `state` parses as `active`, and an old `me` without `openJoinRequests` parses with null.

### Server: data

- [X] T007 Add the tables to `apps/server/src/db/schema.ts`, generate `apps/server/drizzle/0007_invite_only.sql` with `drizzle-kit generate`, and update Drizzle's snapshot and journal in `apps/server/drizzle/meta/`. Follow [data-model.md](data-model.md#migration). The tables:
  - **`joinRequest`**, with every column of [data-model.md](data-model.md#join_request):
    - `join_request.status` typed as its five values;
    - `join_request.name`, `join_request.email`, `join_request.provider`, `join_request.external_id`, `join_request.identity_fingerprint`, `join_request.message`, `join_request.invitation_id`, `join_request.created_at`, `join_request.expires_at`, `join_request.decided_at`, `join_request.decided_by` and `join_request.user_id`;
    - its four indexes, among them the unique partial index `join_request_open_identity_idx`.
  - **`muniInvitation`**, with `muni_invitation.id`, `muni_invitation.token_hash` (unique), `muni_invitation.created_by`, `muni_invitation.created_at`, `muni_invitation.expires_at`, `muni_invitation.revoked_at`, `muni_invitation.used_at` and `muni_invitation.used_by` ([data-model.md](data-model.md#muni_invitation)).
  - **`installationSettings`**, with `installation_settings.id` (`CHECK (id = 1)`), `installation_settings.user_limit`, `installation_settings.unbacked_requests`, `installation_settings.run_by`, `installation_settings.updated_at` and `installation_settings.updated_by` ([data-model.md](data-model.md#installation_settings)).
  - **`signInHandoff`** gains `sign_in_handoff.join_pass` ([data-model.md](data-model.md#sign_in_handoff)).

  Extend the generated SQL by hand with the `INSERT` of the settings row with its defaults. Check the whole file against the data model.
- [X] T008 [P] Write `apps/server/tests/unit/migration-0007.test.ts`, in the style of `migration-0006.test.ts`. The migration runs on a database at 0006 with users, lists, invitations and allowlist entries, and:
  - keeps them all;
  - inserts one settings row with `user_limit` 20, `unbacked_requests` true and `run_by` null;
  - refuses a second settings row;
  - refuses a second `open` request with the same `join_request.identity_fingerprint`;
  - accepts a second one after the first is `declined`.
- [X] T009 Create `apps/server/src/join/settings.ts`:
  - `readSettings(db)` and `updateSettings(db, gate, changes, adminId, now)`, which set `installation_settings.updated_at` and `installation_settings.updated_by`;
  - `liveUserCount(db)`: users with `deleted_at` null, blocked included (FR-023);
  - `overLimit(db)`: `{ users, limit }` when `users >= limit`, else null ([research R13](research.md#r13-the-soft-user-limit-a-warning-that-the-app-confirms)).

### Server: the join pass and access

- [X] T010 Create `apps/server/src/access/join-pass.ts` ([research R1](research.md#r1-the-join-pass-who-a-person-without-an-account-is), [contracts/join-api.md](contracts/join-api.md#the-join-pass)). It holds:
  - the two keys, derived once from `BETTER_AUTH_SECRET` with HKDF-SHA256 and the labels `muni join pass` and `muni join fingerprint`;
  - `signJoinPass(fields)` and `readJoinPass(cookieValue, now)`. The read checks the HMAC in constant time, the shape with Zod, and `x`, and returns null on any failure;
  - `joinPassCookie(secure)`, with the cookie's name and attributes;
  - `fingerprintOf(provider, subject)`, an HMAC-SHA256 in hex (`data-model.md` `join_request.identity_fingerprint`);
  - `passFor(...)`, which builds the fields with `x` 30 minutes from now, and the name cut as `displayNameFrom` does.

  The pass's fields and the fingerprint are never logged.
- [X] T011 [P] Write `apps/server/tests/unit/access/join-pass.test.ts`:
  - a signed pass reads back;
  - a changed field, a changed signature, a pass past `x`, a pass signed with another secret, and junk all read as null;
  - the fingerprint is stable for one subject, differs between subjects, and differs with another secret.
- [X] T012 Extend `apps/server/src/access/policy.ts` ([contracts/access-layer.md](contracts/access-layer.md#new-user-actions)):
  - `joinRequest.decide`, `muniInvitation.manage` and `installation.update` in `userActions`, allowed only when `actor.isAdmin`;
  - the `Requester` type and `decideRequester(requester, action)` for `joinRequest.own` and `join.accept` ([contracts/access-layer.md](contracts/access-layer.md#the-requester)).

  Extend `apps/server/tests/unit/access/policy.test.ts`: each new action for the administrator, a user and no actor; and `decideRequester` with no requester, a requester, and an `own` requester.
- [X] T013 Add the `"joinPass"` variant to `Access` in `apps/server/src/access/routes.ts`. The guard:
  - reads the cookie with `readJoinPass`;
  - sets `c.set("requester", …)`, adding `requester` to `AppEnv` in `apps/server/src/app.ts`;
  - answers `401 not_signed_in` when `decideRequester` refuses.

  Extend `apps/server/tests/unit/access/routes.test.ts`: a `joinPass` route answers `401` without a pass, and with a forged pass. It runs its handler with a valid pass, and never sets an actor.

### Server: the person's state, and the refused sign-in

- [X] T014 Create `apps/server/src/join/state.ts` with `joinStateFor(db, pass, settings, now)`. It works out the person's state in the order of [contracts/join-api.md](contracts/join-api.md#get-apijoin):
  1. `member`, by the pass's email or by an `account` row with `provider_id` `microsoft` and `account_id` the subject;
  2. `welcome`, through `findMuniInvitation`, a stub until T060;
  3. `waiting`, an open request by fingerprint, with `join_request.expires_at` after `now`;
  4. `declined` or `expired`, by fingerprint, with `join_request.decided_at` in the last 30 days, or an open request past `join_request.expires_at`, read as `expired` ([research R8](research.md#r8-expiry-read-as-expired-at-once-swept-every-hour));
  5. `ask` from a list, when the pass's `i` is `usableBy(found, null)` and unclaimed (feature 4's `findInvitation`);
  6. `ask` without a backer, or `closed` (`off` or `full`), with `invitationGone`.

  It adds `runBy` and `email`. `inviterName` and `listName` come from the invitation's creator and list.
- [X] T015 [P] Write `apps/server/tests/unit/join/state.test.ts`, with an in-memory database and an injected clock: every state of the table, the order when several hold, and the 30-day and 14-day edges.
- [X] T016 Create `apps/server/src/auth/sign-in-scope.ts`, an `AsyncLocalStorage` holding `{ subject?, endpoint? }`, with `runInSignInScope(fn)` and `signInScope()`. In `apps/server/src/app.ts`, wrap every call to `auth.handler` in `runInSignInScope` ([research R2](research.md#r2-refusing-in-the-callback-with-the-microsoft-subject)).
- [X] T017 Change the user create hook in `apps/server/src/auth/auth.ts` ([research R2](research.md#r2-refusing-in-the-callback-with-the-microsoft-subject), [R3](research.md#r3-the-pass-reaches-the-app-through-the-handoff), [R4](research.md#r4-login-csrf-only-an-own-pass-creates-an-account)):
  - **`validateUserInfo`** also stores `profile.sub` and the endpoint context in the sign-in scope.
  - **`user.create.before`**:
    - allows only `rules.newAccountRoute(email)`, that is the administrator and the allowlist;
    - otherwise builds the pass with the invitation ID from the OAuth state (`invitationId`, only when usable) and `muniInvitationId`;
    - sets `o` when the request carries the cookie of the handoff named in the state's `callbackURL`. It then sets the pass cookie through the endpoint context, and deletes that handoff;
    - otherwise stores an `own` pass in that handoff's `sign_in_handoff.join_pass`;
    - logs `{ outcome: "rejected", reason: "join_needed" }`, and throws `APIError("FORBIDDEN", { code: "join_needed" })`.
  - **`invitationInState` and the `invitation_used` path** are removed, and so is the claim in `user.create.after` (`data-model.md` `invitation.claimed_by` is no longer set).
  - **`user.create.after`** withdraws the person's open request by fingerprint (spec edge case 3), through `withdrawOpenRequestByFingerprint`, a stub until T029.
  - **Better Auth's `before` hook** also takes `additionalData.muniInvitation`, takes it out of the body, and puts a usable invitation's ID in the OAuth state as `muniInvitationId` ([contracts/join-api.md](contracts/join-api.md#the-sign-in-carries-an-invitation-to-muni)).
- [X] T018 In `apps/server/src/auth/handoff-plugin.ts`, `handoffStatus` answers `{ state: "join" }` for a handoff with `sign_in_handoff.join_pass`. It sets that pass as this browser's join pass cookie, deletes the handoff, and clears the handoff cookie ([contracts/join-api.md](contracts/join-api.md#the-handoffs-new-state)).
- [X] T019 Write the refused sign-in in `apps/server/tests/integration/sign-in.test.ts`, through the fake Microsoft:
  - a person who is neither the administrator nor allowlisted is redirected to `/sign-in?error=join_needed`. They get a pass with the right `s`, `n`, `e` and `o`, and no `user`, `account` or `session` row is written (FR-001);
  - with a usable list invitation, the pass carries `i`. With a used one, it carries none;
  - the administrator and an allowlisted address still get an account. An allowlisted person with an invitation is signed in, and the invitation is left for the app (FR-005);
  - a blocked user still gets `account_blocked`.

  Extend `apps/server/tests/integration/handoff.test.ts`:
  - a callback in another cookie store stores an `own` pass in the handoff, and the status answers `join` once with the cookie, then `none`;
  - a callback in the same store gets an `own` pass, and the handoff is gone.

**Checkpoint**: New people are refused with `join_needed` and get a pass, and nobody without an account gets one. People with an account see no change. Not deployable on its own: a new person would meet a page that does not exist yet. Deploy with US1 to US3.

---

## Phase 3: User Story 1 - Everyone can see that Muni is invite-only (Priority: P1) 🎯 MVP

**Goal**: Muni says it is by invitation only on the sign-in page, on a refused sign-in, in the share sheet, on a list invitation for a person without an account, and in Settings. The "Run by" text, which the administrator writes, is shown to people without an account instead of the administrator's name.

**Independent Test**: Spec US1. Check each of the five places in both languages. Set and clear "Run by" as the administrator, and see the sign-in page follow at once. Check that no page for people without an account shows the administrator's name or email address.

### Tests for User Story 1

- [X] T020 [P] [US1] Write `apps/server/tests/integration/about.test.ts`:
  - `GET /api/about` without a session answers `runBy` and `adminName: null`;
  - with a session, it also answers the administrator's display name, or null when there is no administrator's account;
  - it sets `Cache-Control: no-store`;
  - after `PATCH /api/admin/settings` with a new `runBy`, the next answer has it. After an empty text, it answers null (FR-003, FR-004, US1 scenario 7).
- [X] T021 [P] [US1] Write web tests:
  - `apps/web/tests/sign-in-page.test.tsx`: the invite-only line always, and the "Run by" text when set, but no administrator's name; `?error=join_needed` replaces the page with `/join`; `?error=not_invited` shows the changed text;
  - `apps/web/tests/sharing-button.test.tsx`: the approval line;
  - `apps/web/tests/settings-page.test.tsx`: "About this Muni" with the administrator's name, and offline with the last answer.

  axe with no failures in both languages and both themes (SC-005, SC-009).

### Implementation for User Story 1

- [X] T022 [US1] Create `apps/server/src/api/join.ts` with `registerJoin(app, deps)`, and register it from `apps/server/src/app.ts`. Add `GET /api/about` (`public`), as in [contracts/join-api.md](contracts/join-api.md#get-apiabout). The administrator is the live user whose email `rules.isAdmin` accepts, and `adminName` is given only when `c.get("actor")` is set.
- [X] T023 [US1] In `apps/server/src/api/admin.ts`, add `GET /api/admin/settings` (`admin`) and `PATCH /api/admin/settings` (`{ user: "installation.update" }`), through `readSettings` and `updateSettings` ([contracts/admin-api.md](contracts/admin-api.md#get-apiadminsettings)). Log only the names of the changed fields.
- [X] T024 [US1] In the web app:
  - add `getAbout()` to `apps/web/src/api.ts`;
  - change `apps/web/src/pages/sign-in-page.tsx` to show `inviteOnly.*` and the "Run by" text below the Microsoft button, and to `navigate("/join", { replace: true })` on `?error=join_needed` ([contracts/screens.md](contracts/screens.md#the-sign-in-page));
  - change `apps/web/src/components/code-entry.tsx` to end the sign-in and open `/join` on the handoff's `join` state;
  - create a first `apps/web/src/pages/join-page.tsx`, with its route outside the session guard in `apps/web/src/app.tsx`. It loads `GET /api/join` and shows, for every state, the `h1` "Muni is by invitation only", the "Run by" text, and the state's text from [contracts/screens.md](contracts/screens.md#the-join-page-join), with "Close" only. The actions come in T034 (US1 scenarios 2 and 4).
- [X] T025 [US1] Add the approval line next to "Invite with link" in `apps/web/src/components/sharing-button.tsx` and `apps/web/src/pages/members-page.tsx`. Add the new sentence to the share text in `apps/web/src/lists/share-text.ts` ([contracts/screens.md](contracts/screens.md#sharing-a-list)).
- [X] T026 [US1] Add the "About this Muni" card to `apps/web/src/pages/settings-page.tsx`, from `getAbout()`, keeping the last answer for offline use ([contracts/screens.md](contracts/screens.md#settings)).
- [X] T027 [US1] Create `apps/web/src/components/invite-only-settings.tsx` with the "Run by" field and its "Save" ([contracts/screens.md](contracts/screens.md#3-invite-only-settings)). Add it as the "Invite-only settings" section of `apps/web/src/pages/admin-page.tsx`. The user limit and the switch come in T046 and T056.

**Checkpoint**: Every place says Muni is by invitation only, and the "Run by" text works.

---

## Phase 4: User Story 2 - An owner invites a new person, who asks to join (Priority: P1)

**Goal**: A person without an account who opens a list invitation and signs in can ask to join, backed by the owner. The owner sees "Waiting for approval". When the request is approved, the person gets an account and joins the list. A person with an account still joins at once.

**Independent Test**: Spec US2. It needs `createAccountFor`, approve and decline from US3 (T040 and T041) for its second half.

### Tests for User Story 2

- [X] T028 [P] [US2] Write `apps/server/tests/integration/join-requests.test.ts` for the backed half of [contracts/join-api.md](contracts/join-api.md), with passes made by the fake Microsoft sign-in from T019:
  - **`GET /api/join`** answers `ask` with the inviter's name and the list's name, and every answer parses with `joinState`.
  - **`POST /api/join/request`**:
    - creates an `open` request with every field of [data-model.md](data-model.md#join_request) set;
    - sets `data-model.md` `invitation.used_at`, with `invitation.used_by` null;
    - answers `201` with `waiting` (FR-006);
    - a second call answers `409 not_allowed` with `waiting` (FR-015);
    - a second person on the same link gets `ask` without a backer and `invitationGone`.
  - **`DELETE /api/join`** ("No thanks") clears the cookie, and the link stays usable.
  - **`DELETE /api/join/request`** withdraws the request, clears its personal data and fingerprint, and clears `invitation.used_at`.
  - **The owner's view**: `GET /api/lists/:listId/invitations` shows the entry as `waiting`, with `requesterName`. Revoking it withdraws the request, and the link stays revoked (FR-007, US2 scenario 11).
  - **A person with an account** opening an invitation still joins at once (FR-005, FR-036).
  - **A person with an open request** opening another owner's invitation gets `waiting`, and the second link stays unused (spec edge case 2).
  - **A person with an open request whose address is then added to the allowlist** gets an account at their next sign-in through the fake Microsoft. Their request is `withdrawn`, with its personal data and fingerprint cleared (spec edge case 3, T017).

### Implementation for User Story 2

- [X] T029 [US2] Create `apps/server/src/join/requests.ts` with three functions. Each runs in one transaction through the write gate, and works out the state with `joinStateFor` inside it:
  - **`createRequest`**, as in [contracts/join-api.md](contracts/join-api.md#post-apijoinrequest):
    - for a backed request, it takes the invitation with a conditional update of `invitation.used_at`;
    - it sets `join_request.expires_at` 14 days on, and stores `join_request.message` through `joinMessage`.
  - **`withdrawRequest`**: by the pass's fingerprint, as in [contracts/join-api.md](contracts/join-api.md#delete-apijoinrequest).
  - **`withdrawOpenRequestByFingerprint`**: used by the create hook in T017.

  Also add a helper, `closeRequest(tx, id, status, by, now)`. It moves a request out of `open` with a conditional update, and clears `join_request.name`, `join_request.email`, `join_request.provider`, `join_request.external_id` and `join_request.message`. It also clears `join_request.identity_fingerprint`, except for `declined` and `expired` ([data-model.md](data-model.md#states), FR-016).
- [X] T030 [US2] In `apps/server/src/api/join.ts`, add `GET /api/join`, `POST /api/join/request` and `DELETE /api/join/request` with `joinPass` access, and `DELETE /api/join` with `public` access ([contracts/join-api.md](contracts/join-api.md)). Log `{ outcome, backed }` only.
- [X] T031 [US2] Change `apps/server/src/sharing/invitations.ts`:
  - **`GET /api/lists/:listId/invitations`** also answers used invitations with an open request that has not run out, as `waiting` with `requesterName`;
  - **the revoke route**, in the same transaction, closes such a request as `withdrawn` through `closeRequest` ([research R6](research.md#r6-a-backed-request-holds-the-invitation)).
- [X] T032 [P] [US2] Create `apps/server/src/join/notices.ts`:
  - **`sendJoinRequest`** to the administrator's live, not blocked user;
  - **`sendJoinDecided`** to a backer.

  Both go through `PushSender` and `liveSubscriptionsFor`, as `push/list-notices.ts` does, after the commit, and never throw. Add `joinRequestPayload` and `joinDecidedPayload` to `apps/server/src/push/payload.ts`, with the titles, bodies, URLs, tags, lifetimes and urgency of [research R9](research.md#r9-notifications-to-the-administrator-and-to-the-backer). `POST /api/join/request` calls `sendJoinRequest` after a `201`.
- [X] T033 [US2] Add the join API calls to a new `apps/web/src/store/join.ts`: `getJoinState`, `sendJoinRequest`, `withdrawJoinRequest`, `leaveJoin` and `acceptMuniInvitation`. Each parses with the shared schemas, and reports offline as the sharing calls do.
- [X] T034 [US2] Build out `apps/web/src/pages/join-page.tsx` from T024, with the actions of every state of [contracts/screens.md](contracts/screens.md#the-join-page-join) except `welcome`, which comes in T065:
  - the `h1`, and focus on it when the state changes;
  - the message `TextField`, with its counter in code points;
  - "Ask to join", "No thanks", "Close", and "Withdraw request" with its dialog;
  - "Use another account";
  - the announcements, and the offline text.

- [X] T035 [US2] In `apps/web/src/pages/members-page.tsx`, show a `waiting` entry as "«name» · Waiting for approval", with the name as plain text. Its revoke button is named after the person, and asks first ([contracts/screens.md](contracts/screens.md#sharing-a-list)).
- [X] T036 [P] [US2] Write `apps/web/tests/join-page.test.tsx` and extend `apps/web/tests/members-page.test.tsx`:
  - each state's text and actions;
  - the counter at 20 left, and at 0;
  - a `409` showing the server's state;
  - the withdraw dialog and its focus;
  - offline;
  - the waiting entry and its revoke dialog;
  - axe in both languages and both themes.

**Checkpoint**: A new person can ask through a list invitation, and the owner sees the request waiting. With US3, the request can be decided.

---

## Phase 5: User Story 3 - The administrator decides, with help from the system (Priority: P1)

**Goal**: The administrator gets a notification for each request, and decides it on the admin page with the verdict and the numbers behind it. Approving creates the account and the membership. The backer is told the outcome, and requests that are not decided expire.

**Independent Test**: Spec US3. Create requests with and without a backer, with a backer who brought in a blocked user, and at the limit. Check the notification, the verdict and each number against counts by hand. Check that approving above the limit asks to confirm, and that an ordinary user cannot see or decide requests.

### Tests for User Story 3

- [X] T037 [P] [US3] Write `apps/server/tests/integration/join-decide.test.ts` ([contracts/admin-api.md](contracts/admin-api.md)).

  **Reading the requests**: `GET /api/admin/requests` parses with `adminRequestsResponse`, is oldest first, and leaves out expired and decided requests. Every number in `signals` matches a count by hand from the test data (SC-007). The answer holds none of the list names in the test data (FR-011).

  **Approving**:
  - creates the `user` with `registered_via` `request`, `invited_by` the backer and `email_verified` true, and the `account` with `provider_id` `microsoft`, `account_id` the subject and no tokens ([data-model.md](data-model.md#account));
  - adds an `editor` membership, and sets `invitation.used_by`;
  - closes the request with `join_request.decided_by` and `join_request.user_id`, and clears its data and fingerprint (FR-008, FR-016);
  - the backer's fake push device gets `joinDecided` (FR-013).

  **After approval**, a second sign-in through the fake Microsoft finds the same user and creates no other. `POST /api/invitations/lookup` then answers `member` (SC-004, [research R7](research.md#r7-approval-creates-the-user-and-the-microsoft-account-row)).

  **Edge cases when approving**:
  - an address that already has an account gives `existing_account`, and no second account (FR-017);
  - a deleted list, or a backer who left, gives `joinedList: false` and `listGone` (spec edge case 4);
  - without `confirmOverLimit`, at the limit, it answers `409 over_limit` with the numbers, and with it, it goes ahead (FR-024).

  **Declining** creates no account, keeps only the fingerprint, and tells the backer. The person's next `GET /api/join` is `declined`, and a new request is refused for 30 days (FR-014, FR-015).

  **Two decisions at once**: one wins, and the other answers `409 decided` (spec edge case "Two people decide").

  **After every decision**, a search of the database finds none of the requester's name, email address or message (SC-006).

  **The administrator's notification**: a new request sends one `joinRequest` to them, with no name, address or message (FR-009, SC-002).

  **Speed**: with 100 users and 20 open requests, `GET /api/admin/requests` parses and is served within 200 ms in the test ([plan](plan.md#technical-context), Performance Goals).
- [X] T038 [P] [US3] Write `apps/server/tests/integration/join-sweep.test.ts` with an injected clock:
  - a request past 14 days reads as `expired` at once, and cannot be approved (`409 decided`);
  - the sweep sets it `expired`, clears its data and keeps the fingerprint, and tells the backer;
  - a fingerprint whose `join_request.decided_at` is more than 30 days ago is cleared;
  - the sweep does nothing while the write gate is closed (FR-012, SC-006).

### Implementation for User Story 3

- [X] T039 [US3] Create `apps/server/src/join/signals.ts` with `signalsFor(db, request, settings, now)`, counting each signal in [research R10](research.md#r10-decision-support-counted-when-shown-judged-by-one-shared-function) with grouped queries. Then create `readOpenRequests(db, settings, now)`, which returns `joinRequestItem[]` with `assessJoinRequest`, and `unbackedOpen`.
- [X] T040 [US3] Create `apps/server/src/join/accounts.ts` with `createAccountFor(tx, { name, email, subject, registeredVia, invitedBy }, now)`. It inserts the `user` and `account` rows of [data-model.md](data-model.md#user) and [data-model.md](data-model.md#account), or returns the existing live user with that email address. It logs `{ outcome: "account_created", registeredVia }` under "sign-in".
- [X] T041 [US3] Add `approveRequest` and `declineRequest` to `apps/server/src/join/requests.ts`, as in [research R7](research.md#r7-approval-creates-the-user-and-the-microsoft-account-row) and [contracts/admin-api.md](contracts/admin-api.md#post-apiadminrequestsidapprove):
  - `approveRequest` checks `overLimit` unless confirmed, calls `createAccountFor`, and adds the membership through `VersionedWrites` when `activeRole(listId, backer)` is `owner` and the list is live. It sets `invitation.used_by` to the new or found account ([data-model.md](data-model.md#invitation) `invitation.used_by`), and then closes the request with `join_request.user_id`;
  - each returns what to notify after the commit: the hub's version and list IDs, and the backer.
- [X] T042 [US3] In `apps/server/src/api/admin.ts`, add the following, and send `hub.notify` and `sendJoinDecided` after the commit:
  - `GET /api/admin/requests` (`admin`);
  - `POST /api/admin/requests/:id/approve` and `POST /api/admin/requests/:id/decline` (`{ user: "joinRequest.decide" }`).

  Log `{ outcome, joinedList }` only.
- [X] T043 [US3] Create `apps/server/src/join/sweep.ts` with `sweepRequests(deps, now)`, as in [research R8](research.md#r8-expiry-read-as-expired-at-once-swept-every-hour). In `apps/server/src/main.ts`, run it at start and every hour, when `gate.isOpen()`, catching and logging errors by name, as `removeOld` does.
- [X] T044 [US3] In `apps/server/src/api/me.ts`, set `openJoinRequests` for the administrator: the number of open requests that have not run out. For everyone else it is null ([contracts/join-api.md](contracts/join-api.md#get-apime-what-changes)).
- [X] T045 [US3] In `apps/server/src/admin/users.ts`, answer the `request` and `muniInvitation` ways in, with `backerName` from `invited_by` ([research R15](research.md#r15-how-users-got-in)). Extend `apps/server/tests/integration/admin.test.ts` for both.
- [X] T046 [US3] Add the "User limit" field to `apps/web/src/components/invite-only-settings.tsx`, with "«users» users now".
- [X] T047 [US3] In the web app:
  - add `getJoinRequests`, `approveJoinRequest` and `declineJoinRequest` to `apps/web/src/api.ts`;
  - create `apps/web/src/components/over-limit-dialog.tsx`, a React Aria `Dialog` with the numbers and "Approve anyway" or "Go on" ([contracts/screens.md](contracts/screens.md#1-requests-to-join)).
- [X] T048 [US3] Create `apps/web/src/components/join-request-card.tsx`, as in [contracts/screens.md](contracts/screens.md#1-requests-to-join):
  - the `h3`, and the verdict first, as text with an icon;
  - the warnings as a list, and the notes;
  - the person: email, the message as a plain-text quote, the times, and how they came;
  - the numbers;
  - "Approve" and "Decline", named after the person, with the decline dialog, the over-limit dialog and `409 decided`.
- [X] T049 [US3] Add the "Requests to join" section first in `apps/web/src/pages/admin-page.tsx`:
  - the count in the heading, and "No requests waiting";
  - focus to the next card's heading after a decision, and the announcements;
  - `?request=<id>`, which scrolls to the card and focuses it, or says the request was already decided.

  In `apps/web/src/pages/settings-page.tsx`, show the badge on the admin link from `me.openJoinRequests`, with the count in its accessible name. Add the card, verdict and badge styles to `apps/web/src/styles.css`, with touch targets of at least 44 by 44 pixels.
- [X] T050 [P] [US3] Write `apps/web/tests/join-request-card.test.tsx`, and extend `apps/web/tests/admin-page.test.tsx` and `apps/web/tests/settings-page.test.tsx`:
  - "Within limits", and each warning and note;
  - the reading order, with the verdict first;
  - approve, decline and their dialogs;
  - the over-limit dialog;
  - `409 decided`;
  - `?request=`;
  - the badge;
  - offline;
  - axe in both languages and both themes.

  Extend `apps/web/tests/contrast.test.tsx` with the badge and the verdict's icons (FR-035).

**Checkpoint**: US1 to US3 together are the MVP. A new person asks through a list invitation, the administrator decides with decision support, and the person joins. Deployable, with the `Upgrade-Note` of [research R17](research.md#r17-updating-an-installation-and-apps-from-before-this-feature).

---

## Phase 6: User Story 4 - Ask to join without an invitation (Priority: P2)

**Goal**: A person whose sign-in is refused, and who has no invitation, can ask with a message, see that it is waiting, and withdraw it. The administrator can turn this off, and at most 10 such requests are open.

**Independent Test**: Spec US4. Sign in with no account and no invitation, ask with a message, sign in again and see it waiting, then withdraw. Fill the queue to 10, and see the next person told no. Turn the switch off, and see "Ask to join" gone.

### Tests for User Story 4

- [X] T051 [P] [US4] Extend `apps/server/tests/integration/join-requests.test.ts` for requests without a backer:
  - **`ask`** with `via.kind = "none"`, and a request without `join_request.invitation_id`, with its message stored;
  - **a second sign-in** shows `waiting`, with `expiresAt`;
  - **at 10 open**, the next person gets `closed` (`full`), and `POST` answers `409`. Two people racing for the tenth place leave exactly 10;
  - **with `unbacked_requests` off**, they get `closed` (`off`), and open requests stay;
  - **a person with a backed invitation** can still ask while it is off or full;
  - **after a decline less than 30 days ago**, they get `declined` (FR-018, FR-019, US4 scenario 6).
- [X] T052 [P] [US4] Extend `apps/web/tests/join-page.test.tsx`: `ask` without a backer, with and without `invitationGone`; `closed` for `off` and for `full`; and `waiting` after sending.

### Implementation for User Story 4

- [X] T053 [US4] In `createRequest` in `apps/server/src/join/requests.ts`, count the open requests without a backer inside the transaction before inserting one, and refuse at 10 or when `installation_settings.unbacked_requests` is off ([data-model.md](data-model.md#who-may-ask)).
- [X] T054 [US4] Make sure `apps/web/src/pages/join-page.tsx` shows `ask` without a backer, with its own text and the message field, and `closed` with "Close" and no "Ask to join" ([contracts/screens.md](contracts/screens.md#the-join-page-join)). The texts come from T005.
- [X] T055 [US4] Add `unbackedOpen` to the "Requests to join" heading area in `apps/web/src/pages/admin-page.tsx` ("«n» of 10 such requests waiting").
- [X] T056 [US4] Add the switch "Let people ask to join without an invitation" to `apps/web/src/components/invite-only-settings.tsx`. It is a React Aria `Switch` that saves through `PATCH /api/admin/settings` at once, and announces the result.
- [X] T057 [P] [US4] Extend `apps/web/tests/admin-page.test.tsx` for the switch, its announcement and the count.

**Checkpoint**: Anyone with a Microsoft account can ask, within the limit and the switch.

---

## Phase 7: User Story 5 - The administrator invites someone to Muni without a list (Priority: P2)

**Goal**: The administrator creates a one-time link to Muni on the admin page and sends it through the share menu. A new person opens it, signs in, taps "Join", and is in, with an empty home page.

**Independent Test**: Spec US5. Create a link, open it in another browser as a new person, sign in, join, and check the account, the empty home page and the admin row. Open the link again, and it no longer works. Revoke a second link. Try as an ordinary user, and get refused.

### Tests for User Story 5

- [X] T058 [P] [US5] Write `apps/server/tests/integration/muni-invitations.test.ts`.

  **The administrator's routes**:
  - `POST /api/admin/invitations` answers `201` with a token. The database holds only `muni_invitation.token_hash`, and `muni_invitation.expires_at` is 7 days on;
  - `GET` lists the links that still work, newest first;
  - `DELETE` sets `muni_invitation.revoked_at`;
  - at the limit, `POST` answers `409 over_limit` without the flag (FR-024, FR-028).

  **Joining**: a sign-in through the fake Microsoft with `additionalData.muniInvitation` gives a pass with `m`, and `GET /api/join` answers `welcome` with the administrator's name. `POST /api/auth/join/accept` with that `own` pass:
  - creates the user with `registered_via` `muni_invitation`, `invited_by` the administrator and no membership;
  - sets `muni_invitation.used_at` and `muni_invitation.used_by`;
  - withdraws an open request of the person;
  - sets a confirmed session cookie, with which `GET /api/me` answers `200`;
  - clears the pass (FR-027).

  **Refused**:
  - a pass that is not `own` gets `403`;
  - a used, revoked or expired link gets `409 unavailable`;
  - a second use of the link gets `409 unavailable`.

  **An address with an account** answers `member`, and the link stays unused. `POST /api/muni-invitations/lookup` answers `member` (US5 scenario 6).
- [X] T059 [P] [US5] Write `apps/web/tests/welcome-page.test.tsx`, and extend `apps/web/tests/join-page.test.tsx` and `apps/web/tests/admin-page.test.tsx`:
  - `/welcome` keeps the token and clears the address bar; it asks a visitor to sign in, and tells a user they already have access;
  - `welcome`, `own` and not `own`;
  - "Join" opening the home page;
  - `409`;
  - "Invite to Muni" with a faked share menu and without one ("Link copied"), the list, and revoking;
  - axe in both languages and both themes.

### Implementation for User Story 5

- [X] T060 [US5] Create `apps/server/src/join/muni-invitations.ts`:
  - `createMuniInvitation`, with feature 4's `newToken` and `invitationLifetimeMs`;
  - `listMuniInvitations` and `revokeMuniInvitation`;
  - `findMuniInvitation(db, { token } | { id }, rules, now)`, with the states of [data-model.md](data-model.md#muni_invitation). The `unavailable` state applies when the creator is no longer the administrator or is blocked.

  Replace the stub used by `joinStateFor` in T014, and by the before hook in T017.
- [X] T061 [US5] In `apps/server/src/api/admin.ts`, add `GET`, `POST` and `DELETE /api/admin/invitations` with `{ user: "muniInvitation.manage" }`, the `POST` checking `overLimit` ([contracts/admin-api.md](contracts/admin-api.md#post-apiadmininvitations)). Never log the token.
- [X] T062 [US5] In `apps/server/src/api/join.ts`, add `POST /api/muni-invitations/lookup` (`signedIn`), answering `member` ([contracts/join-api.md](contracts/join-api.md#post-apimuni-invitationslookup)).
- [X] T063 [US5] Create `apps/server/src/auth/join-plugin.ts` with `POST /api/auth/join/accept`, as in [contracts/join-api.md](contracts/join-api.md#post-apiauthjoinaccept). It:
  - reads the pass with `readJoinPass`, then checks `decideRequester(requester, "join.accept")`;
  - in one transaction, takes the invitation with a conditional update of `muni_invitation.used_at`, calls `createAccountFor`, sets `muni_invitation.used_by`, and calls `withdrawOpenRequestByFingerprint`;
  - creates a confirmed session with `internalAdapter.createSession`, calls `setSessionCookie`, and clears the pass, as `handoffRedeem` does.

  Register it in `plugins` in `apps/server/src/auth/auth.ts`.
- [X] T064 [US5] In the web app:
  - store the Muni invitation token in the tab under its own key in `apps/web/src/store/join.ts`;
  - send it as `additionalData.muniInvitation` from `apps/web/src/sign-in-flow.ts`;
  - create `apps/web/src/pages/welcome-page.tsx`, as in [contracts/screens.md](contracts/screens.md#the-invitation-to-muni-welcometoken), and add `/welcome` outside the session guard in `apps/web/src/app.tsx`.
- [X] T065 [US5] Add the `welcome` state to `apps/web/src/pages/join-page.tsx`:
  - with `own`, "Join" and "No thanks". "Join" calls `acceptMuniInvitation`, loads the session, and opens the home page;
  - without `own`, the "Go back to the app" text.
- [X] T066 [US5] Create `apps/web/src/components/muni-invitations.tsx`, and add it as the "Invite to Muni" section of `apps/web/src/pages/admin-page.tsx` ([contracts/screens.md](contracts/screens.md#2-invite-to-muni)). It has:
  - the text;
  - "Invite to Muni", with the over-limit dialog, `navigator.share` with the share text, and a fallback that copies the link and announces it;
  - the list, with "Revoke" and its dialog.
- [X] T067 [US5] In `apps/web/src/components/allowlist.tsx`, show the over-limit dialog on `409 over_limit`, and send the address again with `confirmOverLimit: true`. In `apps/server/src/api/admin.ts`, make `POST /api/admin/allowlist` check `overLimit` unless confirmed ([contracts/admin-api.md](contracts/admin-api.md#changed-post-apiadminallowlist)). Extend `apps/server/tests/integration/allowlist.test.ts` for both answers.

**Checkpoint**: Every way in that ADR-027 allows works.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Access, privacy, logs, end to end, phones and docs.

- [X] T068 [P] Write `apps/server/tests/integration/invite-only-access.test.ts`. It covers the table in [contracts/access-layer.md](contracts/access-layer.md#tests): every new route and `POST /api/auth/join/accept`, for the seven roles. It also covers every way to create an account without approval, and checks that a requester reaches no list, task, member, My Day, reminder, push or admin route (FR-029 to FR-031, SC-001). Check that the route test in `apps/server/tests/integration/access.test.ts` still finds every `/api` route declared.
- [X] T069 [P] Extend the log scan in `apps/server/tests/integration/logs.test.ts`. After refused sign-ins, requests, withdrawals, decisions, expiries, invitations to Muni and setting changes, the logs hold no name, email address, message, subject, fingerprint, token or list name from the test data (FR-032, SC-008).
- [X] T070 [P] Write `apps/web/e2e/invite-only.spec.ts`, with the helpers in `apps/web/e2e/support.ts`, as in [quickstart.md](quickstart.md#end-to-end-playwright):
  - a backed request, approved, then the list;
  - a join through an invitation to Muni, onto an empty home page.
- [X] T071 Run `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm test:integration` and `pnpm test:e2e`, and fix what fails.
- [ ] T072 Run [quickstart.md](quickstart.md) section 2 locally, with VoiceOver or NVDA, in both languages and both themes (FR-035).
- [ ] T073 Commit and push to `main` with the `Upgrade-Note:` trailer of [research R17](research.md#r17-updating-an-installation-and-apps-from-before-this-feature). After the deploy, run [quickstart.md](quickstart.md) section 3 on the main installation, an Android phone and an iPhone (SC-002 to SC-005, SC-008).
- [X] T074 Set feature 7b's Status in `docs/roadmap.md` to what was checked, and update `AGENTS.md`'s project status.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: after Setup. It blocks every story.
- **US1 (Phase 3)**: after Phase 2.
- **US2 (Phase 4)**: after Phase 2. Its approval half needs T040 and T041 from US3.
- **US3 (Phase 5)**: after US2's `requests.ts` (T029) and notices (T032).
- **US4 (Phase 6)**: after US2 (T029, T034).
- **US5 (Phase 7)**: after Phase 2, and T040 from US3 (`createAccountFor`).
- **Polish (Phase 8)**: after the stories to be shipped.

### User Story Dependencies

- **US1**: independent once Phase 2 is done.
- **US2 and US3**: built in that order, and tested and shipped together.
- **US4**: builds on US2's request code and join page.
- **US5**: builds on US3's `createAccountFor`, and the join page.

### Within Each User Story

- Tests first, written to fail.
- Then server code before routes, and routes before screens.
- The story is complete before the next phase starts, except as noted for US2 and US3.

### Parallel Opportunities

- **Phase 2**:
  - T003, T004 and T005 in parallel after T002;
  - T008, T011 and T015 beside their implementation tasks.
- **Tests**: each story's tests marked [P] can be written in parallel with each other.
- **US1**: the server tasks (T022, T023) and the web tasks (T024 to T027) can run side by side.
- **US2**: T032 (notices) is independent of T030 and T031.
- **US4 and US5** can be built in parallel once US3 is done.

---

## Parallel Example: Phase 2

```text
After T002:
  T003 Extend admin.ts schemas
  T004 Extend invitations, me, push, handoff, errors schemas
  T005 Add translations
After T007:
  T008 Migration test
  T009 Settings (server)
After T010:
  T011 Join pass unit test
```

## Parallel Example: User Story 3

```text
Tests:
  T037 join-decide.test.ts
  T038 join-sweep.test.ts
Then server and web in two lanes:
  Server: T039 → T040 → T041 → T042 → T043 → T044 → T045
  Web:    T046, T047 → T048 → T049 → T050
```

## Parallel Example: User Stories 4 and 5

```text
US4: T051, T052 → T053 → T054 → T055 → T056 → T057
US5: T058, T059 → T060 → T061 → T062 → T063 → T064 → T065 → T066 → T067
```

---

## Implementation Strategy

### MVP First (User Stories 1 to 3)

1. Phase 1 and Phase 2.
2. US1: the invite-only messages and the "Run by" text.
3. US2 and US3: backed requests, decided with decision support.
4. **Stop and validate**: quickstart section 2, steps 1 to 4.
5. Deploy with the `Upgrade-Note`. From then on, Muni is invite-only, and new people come in through owners' invitations, approved by the administrator, or through the allowlist.

### Incremental Delivery

1. MVP (US1 to US3), as above.
2. US4: requests without a backer. Deploy.
3. US5: invitations to Muni. Deploy.
4. Polish: the full access table, the log scan, end to end and the phones.

Each step keeps every function from features 2 to 7 working for people who already have an account (FR-036).

## Notes

- [P] tasks touch different files and have no dependency on unfinished tasks.
- Every commit must pass `pnpm lint`, `pnpm build` and `pnpm test`, and in the pipeline `pnpm test:integration` and `pnpm test:e2e`.
- Every new text comes from the translation files, in both languages.
- No personal data in logs (ADR-014). The join pass, the fingerprint and the tokens are never logged.
