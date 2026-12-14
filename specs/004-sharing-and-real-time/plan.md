# Implementation Plan: Sharing and real-time updates

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/004-sharing-and-real-time/spec.md`

## Summary

Let owners share a list with an invitation link, show every member the others' changes within 2 seconds, and let people leave lists, hand them over or delete their account. Move the allowlist from Key Vault to the admin page (ADR-024).

- **Invitations** ([R4](research.md#r4-invitation-links-a-secret-in-the-links-fragment-only-its-hash-on-the-server), [R5](research.md#r5-carrying-the-invitation-through-sign-in-and-creating-the-account)):
  - the link is `/invite#<token>`, and the server stores only the token's hash;
  - the link can be used once, lasts 7 days, and the owner can revoke it;
  - a person without an account signs in with the token carried in Better Auth's server-trusted OAuth state, so the user-create hook can let them in through the invitation;
  - the new account claims the link, so one link can make only one account;
  - "Join" is a separate step, and "No thanks" by a person who had no account deletes the new account.
- **Members** ([R6](research.md#r6-members-leaving-removal-and-how-a-device-learns-of-it)):
  - accepting, removing, leaving and transferring ownership are online-only HTTP endpoints, each one transaction that raises sync versions;
  - an ended membership is kept with `deleted_at` and `removed_by`;
  - the pull sends a user their own ended membership, so the device removes the list and says why.
- **Live updates** ([R1–R3](research.md#r1-live-updates-server-sent-events-that-say-pull-now), [contracts/live-updates.md](contracts/live-updates.md)):
  - `GET /api/live` is a Server-Sent Events stream that says only "changed, version N";
  - the app then runs feature 3's pull, so access, the merge and per-field last write wins stay in one place;
  - the hub checks `decide(actor, "list.view")` for each stream and each event;
  - the app keeps one stream, in one tab, while visible.
- **Who did what** ([R9](research.md#r9-names-of-other-members-on-the-device)): the pull sends `people` (id, name, deleted) in full. Screens show who added and completed tasks in shared lists, with "Deleted user" for deleted accounts.
- **Deleting an account** ([R8](research.md#r8-deleting-an-account)):
  - one transaction: the user's private lists are deleted, shared lists pass to the longest member, memberships end, and invitations are revoked;
  - the user row stays without name or email address, and sign-in accounts and sessions are deleted;
  - other devices learn of it through `401` and `session-status`.
- **Allowlist** ([R7](research.md#r7-the-allowlist-in-the-database-adr-024)):
  - the `allowed_email` table and admin endpoints, with the address cleared on removal;
  - `ALLOWED_EMAILS` is removed from configuration, the deploy command and the guide, with an `Upgrade-Note:`.
- **Screens** ([R11](research.md#r11-sharing-controls-and-screens)): the sharing control in the list header, the shared icon on the home page, the members page, the invitation page, the delete-account page, and the allowlist on the admin page.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`)

**Primary Dependencies**: no new packages.

- **Live updates on the server**: `streamSSE` from `hono/streaming`.
- **Live updates in the app**: the browser's `EventSource`.
- **Invitations through sign-in**: Better Auth's `addOAuthServerContext` and `getOAuthState` (1.7).
- **Existing**: Hono, Better Auth, better-sqlite3, Drizzle, Zod, pino, OpenTelemetry, React 19, React Router 7, React Aria Components, i18next, Dexie 4, dnd-kit.

**Storage**:

- **Server**: SQLite, migration `0003_sharing.sql`:
  - new tables `invitation` and `allowed_email`;
  - `user.invited_by` and `user.deleted_at`;
  - `membership.removed_by`.

  All writes go through the write gate (ADR-022).
- **Device**: Dexie version 2 adds `people`.

**Testing**:

- **Unit (Vitest)**: shared schemas; the policy, the live hub's recipient rule, and the next-owner rule; the store rules and the live client with a fake `EventSource`.
- **Integration (Vitest)**: invitations, members, account deletion, the allowlist, sign-in through a link with the fake Microsoft, the live stream, the access tests for every actor, and the log scan.
- **End to end (Playwright, Chromium)**: two users, invite, join, a live change, and removal.
- **Accessibility**: axe on the new pages.
- **Infra**: bats for check 7.
- **By hand**: two real phones.

**Target Platform**: Linux container on Azure Container Apps, one replica always running (ADR-023); Safari on iOS 17+ and Chrome on Android 10+

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- A change shows on other members' open apps within 2 seconds on a normal network (CO-01, SC-003): one event right after commit, then one pull.
- Events are combined per stream for 50 ms.
- Back in step within 5 seconds after a break in live updates (SC-007).

**Constraints**:

- **Access**: every new route and every live event goes through the access layer.
- **Privacy**:
  - no tokens, names, email addresses, list names or task titles in logs (OB-02);
  - members see each other's names, never their email addresses;
  - account deletion leaves no name or email address outside the administrator's allowlist.
- **No new service** (constitution VII): the live stream is served by the same process, and no message broker or WebSocket service is added (ADR-012).
- **Offline first**: shared lists work offline as in feature 3. Only the actions that change who may see a list need a connection, as the spec states.

**Scale/Scope**: under 20 users per installation, so at most a few dozen open streams; lists with a handful of members; 3 new pages (members, invitation, delete account) and 2 changed (admin, settings).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names SH-01 to SH-07, CO-01 to CO-03, L-04, UX-04, AC-05 and AC-12. It adds transferring ownership from the role table in section 3, and four clarifications confirm the defaults. The plan relies on ADR-009, 010, 011, 012, 013, 014, 015, 021, 022, 023 and 024. ADR-024 is carried out as decided, and its open point (clearing the address) is answered by clarification 1. SSE is one of the two options ADR-012 names, so no new ADR is needed. |
| II. The server decides access | Pass | Every new route is declared, and list routes use `decide` with the database lookup. Two user actions are added (`invitation.use`, `account.delete`), and the member service checks the target. Live events are checked with `decide(actor, "list.view")` per stream, and go only to members, plus the one message a user gets about their own membership. A removed member is refused at once by the existing lookup. Account creation through an invitation still requires a valid invitation (ADR-024 keeps ADR-008's invitations). The tests cover owner, editor, non-member, removed member, administrator and no session. |
| III. Offline first | Pass | Task and list changes in shared lists use the outbox as before. Inviting, joining, leaving, removing, transferring, deleting an account and the allowlist need a connection, and the spec states why: the server must decide who may see a list at once. Ended memberships and deleted users are kept as rows (ADR-011). Conflicts stay last write wins per field, because live updates only start the pull. |
| IV. One contract | Pass | Schemas for every new endpoint, the live events, `people`, `removedBy` and the allowlist address rule live in `packages/shared`. The server validates with them. The pull's schema change comes first, then both sides. |
| V. Accessible | Pass | React Aria for the new controls. The sharing icons have names, and initials are read as names. Joining, leaving, removal, revoking, transfer and losing access are announced, and changes from others are not announced one by one. axe runs on the new pages in both themes. Keyboard and screen reader use is in spec FR-049. |
| VI. Privacy and secrets | Pass | Tokens appear only in the fragment and in request bodies, and only their hash is stored. Account deletion clears name, email address, sign-in accounts and sessions. A removed allowlist address is cleared. Logs have outcomes and counts, and the log scan covers tokens, names and email addresses. No new secret or environment variable: one is removed (`ALLOWED_EMAILS`), with `.env.example` updated. |
| VII. Simple and cheap | Pass | No new resource or process. The live stream runs in the one replica (ADR-012, ADR-023). Open streams keep the container busy only while someone has the app open, which ADR-012 accepts. The new tables are in the same SQLite file and are replicated by Litestream. |
| VIII. Two languages | Pass | All new texts come from `packages/shared/src/i18n/{nb,en}.json`: the share text, the invitation page, member roles, losing access, "Deleted user", account deletion and the allowlist. Dates are formatted for the language. The translation test covers both. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build`, `pnpm test`, and in CI `pnpm test:integration` and `pnpm test:e2e`, must pass. The migration runs at start. The allowlist move needs an `Upgrade-Note:` (AGENTS.md). |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Endpoints** ([contracts/http-api.md](contracts/http-api.md)), all declared, validated with shared schemas, behind the origin check, and writing through the write gate:
  - invitations: create, list, revoke, look up, accept and decline;
  - members: remove, leave and transfer;
  - `DELETE /api/me`;
  - the allowlist: `GET`, `POST` and `DELETE`;
  - `GET /api/live`.
- **Tables**:
  - `invitation`: token hashes only;
  - `allowed_email`: the address is cleared on removal;
  - new columns on `user` and `membership`.

  None is synced except `membership`, whose new column travels in the pull.
- **A change to the deploy command**: check 7 drops `ALLOWED-EMAILS`, and ignores names the template no longer uses when it looks for missing secrets. Covered by bats.
- **A spec change during planning**: SC-008's database search now excludes the allowlist, which the administrator manages, as the spec's edge cases already said ([R8](research.md#r8-deleting-an-account)).

## Project Structure

### Documentation (this feature)

```text
specs/004-sharing-and-real-time/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R12)
├── data-model.md        # Phase 1: invitation, allowed_email, user and membership changes, pull, Dexie v2
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── http-api.md          # invitations, members, account, allowlist, pull changes, pages
│   ├── live-updates.md      # GET /api/live, events, recipients, the app's client
│   ├── access-layer.md      # new actions, target rules, live checks, tests
│   └── local-store.md       # Dexie v2, people, own ended membership, account gone
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/
│   ├── invitations.ts        # create, list, lookup, accept, decline
│   ├── members.ts            # transfer body
│   ├── account.ts            # delete body, session-status account field
│   ├── allowlist.ts          # entries, add body, address rule
│   ├── live.ts               # event names and data
│   └── sync.ts               # + people, membership.removedBy
├── profile/initials.ts       # used for people
└── i18n/{nb,en}.json         # sharing, invitation, members, account deletion, allowlist

apps/server/src/
├── access/
│   ├── policy.ts             # + invitation.use, account.delete
│   └── membership.ts         # + ownEndedMemberships, peopleFor
├── sharing/
│   ├── invitations.ts        # tokens, states, routes, claim and decline
│   ├── members.ts            # remove, leave, transfer, next owner
│   └── versions.ts           # raising versions for rows written outside push
├── live/
│   ├── hub.ts                # streams per user, notify(), recipient check, 50 ms combining
│   └── route.ts              # GET /api/live with streamSSE, ping, session re-check
├── account/delete.ts         # DELETE /api/me and the deletion transaction
├── auth/
│   ├── auth.ts               # + hooks.before on /sign-in/social, invitation route in user.create
│   ├── access-rules.ts       # allowlist from the database (AllowlistStore)
│   └── allowlist-store.ts    # reads and writes allowed_email
├── api/
│   ├── admin.ts              # + allowlist routes
│   └── session-status.ts     # + account: "deleted"
├── sync/
│   ├── pull.ts               # + own ended memberships, people
│   └── push.ts               # + liveHub.notify after applied changes
├── db/schema.ts              # + invitation, allowed_email, user and membership columns
├── config.ts                 # − ALLOWED_EMAILS
├── main.ts                   # live hub, close streams on drain and shutdown
└── app.ts                    # registers the new routes

apps/server/drizzle/0003_sharing.sql
apps/server/tests/
├── unit/{access/policy,live/hub,sharing/members,sharing/invitations}.test.ts
└── integration/{invitations,members,account-delete,allowlist,live,sharing-access,logs}.test.ts

apps/web/src/
├── store/
│   ├── db.ts                 # Dexie version 2: people
│   ├── pull.ts               # people, own ended membership (rules 9, 10)
│   ├── live.ts               # EventSource, Web Lock muni-live, visibility, back-off
│   ├── sharing.ts            # online-only calls (rule 11)
│   └── account.ts            # the "account is gone" path
├── pages/
│   ├── members-page.tsx      # members, invitations, invite, remove, transfer, leave
│   ├── invite-page.tsx       # /invite: join or decline
│   ├── delete-account-page.tsx
│   ├── admin-page.tsx        # + allowlist section
│   ├── home-page.tsx         # + shared icon
│   ├── list-page.tsx         # + sharing control, delete text for shared lists
│   └── task-page.tsx         # + added by / completed by, drafts kept while focused
├── components/
│   ├── sharing-button.tsx    # UX-04
│   ├── person-name.tsx       # name and initials from people, "Deleted user"
│   ├── allowlist.tsx
│   ├── completed-section.tsx # + completed by, in shared lists
│   └── sortable-tasks.tsx    # keep order during a drag
├── sign-in-flow.ts           # + additionalData.invitation
└── app.tsx                   # + routes
apps/web/tests/*.test.tsx       # pages, axe, store, live client
apps/web/e2e/sharing.spec.ts    # two users: invite, join, live change, removal

infra/lib/secrets.sh, infra/tests/secrets.bats   # − ALLOWED-EMAILS
.env.example, docs/deployment.md                 # − ALLOWED_EMAILS, allowlist on the admin page
specs/002-sign-in-and-access/contracts/runtime-config.md  # note that ALLOWED_EMAILS was removed in feature 4
```

**Structure Decision**: the existing monorepo (ADR-013). The new server code is split by what it does:

- `sharing/`: invitations and members;
- `live/`: the stream and the hub;
- `account/`: deleting an account.

Each routes its access through `access/` as before. The live hub is created in `main.ts` and passed to every writer, so tests can give each app its own hub.

## Order of work

1. **Shared**: schemas, `people` and `removedBy` in the pull, translations.
2. **Server, foundation**: the migration and schema, the policy's new actions, `versions.ts`, and the live hub and route, with their unit tests.
3. **Invitations and sign-in** (US1): the endpoints, the `serverContext` hook, the claim and decline, and the integration tests with the fake Microsoft. Check the Better Auth hook first, because the rest of US1 depends on it.
4. **Live updates in the app** (US2): `live.ts`, and immediate sync on events. Then who added and completed tasks, the drafts kept while editing, and order kept during a drag.
5. **Members** (US3, US4): the endpoints, own ended memberships in the pull, the store's rule 10, and the members page.
6. **Account deletion** (US5): the transaction, `session-status`, the device's "account is gone" path, and the page.
7. **Allowlist** (US6): the table, the store, the admin endpoints, the sign-in hook, the admin page section, and removing `ALLOWED_EMAILS` from config, the deploy command, `.env.example` and the guide. Commit with the `Upgrade-Note:`.
8. **End to end, main installation and phones**: Playwright with two users; quickstart sections 3 and 4.

## Complexity Tracking

No violations to justify. Three choices are worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| Live events carry only a version, and the app pulls | One place decides what a user may see and how changes merge | Rows on the stream would repeat the access rules, the 30-day window and the merge, and a mistake would leak content |
| An invitation is claimed by the account it creates | One link must create at most one account, while "Join" stays a separate step (clarification 3) | Without a claim, one unused link could create any number of accounts |
| The deleted user's row stays without personal data | Tasks keep valid `created_by` and `completed_by`, and devices get a tombstone | Deleting the row would mean clearing those columns, or dropping the foreign keys |
