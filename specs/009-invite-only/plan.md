# Implementation Plan: Invite only and requests to join

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/009-invite-only/spec.md`

## Summary

Make Muni invite-only (ADR-027). Only the administrator lets new people in:

- through the allowlist;
- through a new one-time invitation to Muni;
- or by approving a request to join.

A list invitation to a person without an account becomes a request backed by the owner. A person without an invitation can ask without a backer. The administrator decides each request on the admin page, with decision support, and gets a push notification for each new one.

The parts of the design:

- **Who a person without an account is** ([R1](research.md#r1-the-join-pass-who-a-person-without-an-account-is) to [R4](research.md#r4-login-csrf-only-an-own-pass-creates-an-account), [contracts/join-api.md](contracts/join-api.md)):
  - Better Auth's user create hook now allows only the administrator and the allowlist.
  - Everyone else is refused with `join_needed`, and gets a **join pass**: a signed, `HttpOnly` cookie that lives 30 minutes. It holds the Microsoft subject, the name, the email address, and the invitation the sign-in carried.
  - `validateUserInfo` hands the subject to the hook through `AsyncLocalStorage`.
  - On the iPhone, the pass reaches the installed app through the sign-in handoff, which gains a `join` state.
  - Only an "own" pass, one in the browser that started the sign-in, can create an account.
- **Requests** ([R5](research.md#r5-the-request-one-table-cleared-once-decided), [R6](research.md#r6-a-backed-request-holds-the-invitation), [R8](research.md#r8-expiry-read-as-expired-at-once-swept-every-hour)):
  - A new `join_request` table holds a request.
  - Its name, email address, subject and message are cleared when it leaves `open`.
  - A keyed fingerprint of the subject is kept 30 days after a decline or expiry.
  - A backed request uses up its list invitation. The owner sees it as "Waiting for approval", and revoking the invitation withdraws the request.
  - Requests expire after 14 days. They are read as expired at once, and swept every hour by a timer in the server.
- **Deciding** ([R7](research.md#r7-approval-creates-the-user-and-the-microsoft-account-row), [R9](research.md#r9-notifications-to-the-administrator-and-to-the-backer), [R10](research.md#r10-decision-support-counted-when-shown-judged-by-one-shared-function), [R13](research.md#r13-the-soft-user-limit-a-warning-that-the-app-confirms), [contracts/admin-api.md](contracts/admin-api.md)):
  - Approving creates the `user` and its Microsoft `account` row in one transaction, adds the list membership, and closes the request. The person's next sign-in finds the account as for any user.
  - The decision support is counted when the requests are read, and judged by one shared function, `assessJoinRequest`, that feature 8 can extend.
  - The user limit is soft: a `409 over_limit` that the app confirms.
  - New push kinds, `joinRequest` and `joinDecided`, hold no names.
- **The invitation to Muni** ([R11](research.md#r11-the-invitation-to-muni-its-own-table-joined-through-the-pass)):
  - It has its own table, `muni_invitation`, and the link `/welcome#<token>`.
  - A new person signs in, is refused with a pass that names the invitation, and taps "Join".
  - "Join" calls a small Better Auth plugin endpoint, `POST /api/auth/join/accept`, which creates the account and a confirmed session.
- **Settings and the "Run by" text** ([R12](research.md#r12-installation-settings-and-the-public-run-by-text)):
  - A one-row `installation_settings` table holds the user limit, the switch for requests without a backer, and the "Run by" text.
  - `GET /api/about` is public, and gives the administrator's name only to users.
- **Access** ([R14](research.md#r14-access-the-join-pass-in-the-access-layer-and-three-admin-actions), [contracts/access-layer.md](contracts/access-layer.md)):
  - a `joinPass` access variant, with a requester rule in the policy;
  - three admin-only actions.
- **Screens** ([R16](research.md#r16-screens), [contracts/screens.md](contracts/screens.md)):
  - a new `/join` page for every state of a person without an account;
  - `/welcome`;
  - the invite-only line on the sign-in page, the share sheet and Settings;
  - "Waiting for approval" in the members view;
  - three new sections on the admin page: requests, invitations to Muni, and settings.

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`)

**Primary Dependencies**:

- **No new package**, on the server or in the web app.
- **From Node**: `node:crypto` (HKDF, HMAC) and `node:async_hooks` (`AsyncLocalStorage`).
- **Existing**: Hono, better-sqlite3, Drizzle, Zod, pino, OpenTelemetry, Better Auth 1.7, web-push, React 19, React Router 7, React Aria Components, i18next, and `Intl`.

**Storage**:

- **Server**: SQLite, migration `0007_invite_only.sql` ([data-model.md](data-model.md)):
  - the tables `join_request`, `muni_invitation` and `installation_settings`, with one row;
  - the column `sign_in_handoff.join_pass`.

  All writes go through the write gate (ADR-022).
- **Device**: the join pass is an `HttpOnly` cookie. The tokens of `/welcome` stay in the tab, as feature 4's do. Nothing new goes in IndexedDB.
- **Configuration**: no new variable. The pass and fingerprint keys are derived from `BETTER_AUTH_SECRET`.

**Testing**:

- **Unit (Vitest)**:
  - the shared schemas and limits, and `assessJoinRequest`;
  - signing and reading the pass, and the fingerprint;
  - the request state, with an injected clock;
  - `decideRequester` and the new actions;
  - the migration `0007` on a feature 7 database.
- **Integration (Vitest)**:
  - sign-in through the fake Microsoft, for every way in;
  - the handoff's `join` state;
  - backed requests and requests without a backer;
  - approve and decline, including FR-017 and a race;
  - expiry and the sweep;
  - invitations to Muni, and the user limit;
  - `GET /api/about`;
  - the access table, the log scan, and the database search for personal data after decisions.
- **Component (Vitest, Testing Library, axe)**:
  - the join page's states, `/welcome`, and the sign-in page;
  - the members view, the share sheet, and Settings;
  - the admin page's three sections and dialogs.
- **End to end (Playwright, Chromium)**: a backed request, approved, then the list; and a join through an invitation to Muni.
- **By hand**: the main installation, an Android phone and an iPhone ([quickstart.md](quickstart.md)).

**Target Platform**: Linux container on Azure Container Apps, one replica always running (ADR-023). Safari on iOS 17+ and Chrome on Android 10+, installed and in the browser.

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- The administrator gets a new request within 1 minute (SC-002). The notification is sent at once after the commit.
- The requests section reads and shows on a phone within 2 seconds, with up to 20 open requests. One answer is counted with a few aggregate queries.
- An approved person is in the list within 1 minute of opening the link again (SC-004). That is one sign-in, with no extra step.

**Constraints**:

- **No account before approval** (FR-001). The three places that create an account are listed in [contracts/access-layer.md](contracts/access-layer.md#who-creates-an-account), and the tests try every way around them.
- **Privacy**:
  - personal data of a requester lives only on their own device (the pass) until they ask, and in the request until it is decided;
  - the fingerprint is keyed;
  - no names, addresses, messages, subjects, tokens or list names go in logs or notifications (FR-032).
- **The administrator's name** goes only to signed-in users (FR-003).
- **Old app versions**:
  - unknown sign-in codes and handoff states fall back to what they did before;
  - the invitation list only gains fields;
  - the admin page of an old app can fail to read the new ways in until it updates ([R17](research.md#r17-updating-an-installation-and-apps-from-before-this-feature)).
- **No new service**, job or Azure resource (constitution VII). The sweep is a timer in the server, like the removal of old applied changes.

**Scale/Scope**: under 20 users per installation, and at most a few open requests. The feature adds:

- 3 new tables and 1 new column;
- 14 new routes, 1 new Better Auth endpoint, and 6 changed routes;
- 3 new admin actions, and 1 new access variant;
- 2 new push kinds;
- 2 new pages, 3 new admin sections, and changes to 5 screens.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names AD-06, AD-10, AD-11, AD-13 to AD-15, and the changes to SH-02 and AC-10, with AC-13 replaced. All follow ADR-027. The plan relies on ADR-007, 009, 010, 011, 012, 013, 014, 015, 022, 023, 025, 026 and 027, and goes against none. Two design details change documents, and need no ADR: the invitation to Muni gets its own table instead of a nullable `list_id` ([R11](research.md#r11-the-invitation-to-muni-its-own-table-joined-through-the-pass)), so section 10 of the requirements and the spec's key entity "Invitation" are updated; and section 10 gains the settings and the new JoinRequest columns. |
| II. The server decides access | Pass | Only the administrator, the allowlist, an approved request and the administrator's invitation create an account, in three places in the code, all on the server. Better Auth's hook refuses everyone else. A requester never becomes an actor, and reaches only their own request, through the `joinPass` access and `decideRequester`. Admin routes use `admin` or the three new admin-only actions through `protectedRoute`. The administrator still has no list access. The access table covers every route for the seven roles of FR-031. |
| III. Offline first | Pass | The spec says why asking, deciding, inviting and the settings need a connection (FR-033), as the constitution allows for "a request to join". None of the new tables is synced. Approval writes the membership through `VersionedWrites`, so the new member's devices and the owner's get it by the usual sync. Requests keep their rows, without personal data (ADR-011, NF-13). |
| IV. One contract | Pass | `join.ts` (the join states, request body, limits and `assessJoinRequest`), the additions to `admin.ts`, `invitations.ts`, `me.ts`, `push.ts`, `handoff.ts` and `errors.ts` all live in `packages/shared`. The server checks bodies with them, and the tests check answers against the strict schemas. |
| V. Accessible | Pass | React Aria for the text fields, the switch, buttons and dialogs. The verdict is text with an icon, read first. Results are announced, and focus moves on after a decision. The spec's FR-035 and [contracts/screens.md](contracts/screens.md#keyboard-and-screen-reader) state keyboard and screen reader use. axe runs on every new page and section, in both themes and languages. |
| VI. Privacy and secrets | Pass | A request's personal data is cleared when it is decided. The fingerprint is keyed, and cleared after 30 days. The pass lives on the person's own device for 30 minutes. In `sign_in_handoff`, it lives at most 10 minutes. The log scan and the database search cover every new path. No new secret: the keys come from `BETTER_AUTH_SECRET` by HKDF. |
| VII. Simple and cheap | Pass | No new service, process, package or Azure resource. Three small tables in the same SQLite file, replicated by Litestream. The sweep is an hourly timer in the server, run only by the instance with the writer lease, like the removal of old applied changes (ADR-026's rule: no scheduled job). |
| VIII. Two languages | Pass | Every new text, including the push bodies, share texts, and the join and welcome pages, comes from `packages/shared/src/i18n/{nb,en}.json` ([contracts/screens.md](contracts/screens.md#new-translation-keys)). A requester gets the language of their device. The translation test covers both. |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build`, `pnpm test`, and in CI `pnpm test:integration` and `pnpm test:e2e`, must pass. The migration runs at start. The commit gets an `Upgrade-Note:` saying that open list invitations to new people now lead to requests ([R17](research.md#r17-updating-an-installation-and-apps-from-before-this-feature)). |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Routes**:
  - for requesters: `GET /api/join`, `POST` and `DELETE /api/join/request`, and `DELETE /api/join`;
  - `GET /api/about`, and `POST /api/muni-invitations/lookup`;
  - for the administrator: `GET /api/admin/requests`, approve and decline, the three routes for invitations to Muni, and `GET` and `PATCH /api/admin/settings`;
  - the Better Auth endpoint `POST /api/auth/join/accept`;
  - changes to `GET /api/me`, the list invitations, `POST /api/admin/allowlist`, `GET /api/admin`, and the handoff's status.
- **Access**: the `joinPass` variant, `decideRequester`, and `joinRequest.decide`, `muniInvitation.manage` and `installation.update`.
- **Tables**: `join_request`, `muni_invitation`, `installation_settings`, and `sign_in_handoff.join_pass`.
- **Screens**: `/join`, `/welcome`, the admin page's three sections, and the invite-only lines.
- **Document updates**:
  - the spec's key entity "Invitation";
  - section 10 of the requirements;
  - the roadmap's status.

## Project Structure

### Documentation (this feature)

```text
specs/009-invite-only/
├── plan.md              # This file
├── research.md          # Phase 0: decisions (R1–R18)
├── data-model.md        # Phase 1: join_request, muni_invitation, installation_settings, changes
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── join-api.md          # the join pass, sign-in changes, /api/join, accept, about, invitations
│   ├── admin-api.md         # requests, invitations to Muni, settings, the allowlist's limit
│   ├── access-layer.md      # joinPass, decideRequester, the new actions, tests
│   └── screens.md           # /join, /welcome, sharing, Settings, the admin page
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/join.ts               # join states, request body, limits, assessJoinRequest
├── api/admin.ts              # + requests, signals, settings, Muni invitations, over_limit; via kinds
├── api/invitations.ts        # + state, requesterName on invitationEntry
├── api/me.ts                 # + openJoinRequests
├── api/push.ts               # + joinRequest, joinDecided
├── api/handoff.ts            # + the join state
├── api/errors.ts             # + join_needed
├── index.ts                  # + export join
└── i18n/{nb,en}.json         # inviteOnly, join, welcome, settings.about, members.waiting, admin.*, notification.*
packages/shared/tests/{join,api-schemas,i18n}.test.ts   # limits, assessJoinRequest, the schemas, both languages

apps/server/src/
├── db/schema.ts              # + joinRequest, muniInvitation, installationSettings; signInHandoff.joinPass
├── access/
│   ├── policy.ts             # + three admin actions; Requester, decideRequester
│   ├── routes.ts             # + "joinPass" access
│   └── join-pass.ts          # sign, read, fingerprintOf; the cookie
├── auth/
│   ├── auth.ts               # create hook: admin and allowlist only, else join_needed with a pass;
│   │                         #   validateUserInfo keeps the subject; before hook: muniInvitation;
│   │                         #   create.after: withdraw an open request; no more claiming
│   ├── sign-in-scope.ts      # AsyncLocalStorage around Better Auth's handler
│   ├── handoff-plugin.ts     # status: the join state
│   └── join-plugin.ts        # POST /api/auth/join/accept
├── join/
│   ├── state.ts              # the person's state from the pass (GET /api/join's order)
│   ├── requests.ts           # create, withdraw, approve, decline; clearing; the transactions
│   ├── accounts.ts           # createAccountFor: the user and Microsoft account rows
│   ├── signals.ts            # the decision support counts
│   ├── settings.ts           # installation settings, and the user limit check
│   ├── muni-invitations.ts   # create, list, revoke, find
│   ├── notices.ts            # joinRequest and joinDecided through PushSender
│   └── sweep.ts              # expiry and fingerprint clearing, hourly
├── api/join.ts               # /api/join routes, /api/about, /api/muni-invitations/lookup
├── api/admin.ts              # + requests, invitations, settings; the allowlist's over_limit
├── api/me.ts                 # + openJoinRequests
├── admin/users.ts            # + the request and muniInvitation ways in
├── sharing/invitations.ts    # list: waiting entries; revoke: withdraw the request
├── push/payload.ts           # + joinRequestPayload, joinDecidedPayload
├── app.ts                    # register the join routes; wrap auth.handler in the sign-in scope
└── main.ts                   # start the sweep

apps/server/drizzle/0007_invite_only.sql
apps/server/tests/
├── unit/{access/policy,access/join-pass,join/state,migration-0007}.test.ts
└── integration/{sign-in,handoff,join-requests,join-decide,join-sweep,muni-invitations,
                 invite-only-access,invitations,admin,about,logs}.test.ts

apps/web/src/
├── pages/join-page.tsx       # every state, the message field, the actions
├── pages/welcome-page.tsx    # /welcome#<token>
├── pages/sign-in-page.tsx    # the invite-only line, Run by, join_needed → /join
├── components/code-entry.tsx # the handoff's join state → /join
├── components/sharing-button.tsx, pages/members-page.tsx   # the approval line; waiting entries
├── lists/share-text.ts       # the new sentence
├── pages/settings-page.tsx   # About this Muni; the admin badge
├── pages/admin-page.tsx      # the three new sections, ?request=
├── components/
│   ├── join-request-card.tsx # one request: verdict, person, numbers, actions
│   ├── muni-invitations.tsx  # Invite to Muni and the list
│   ├── invite-only-settings.tsx
│   ├── over-limit-dialog.tsx # shared by approve, invite and the allowlist
│   └── allowlist.tsx         # + over_limit
├── store/join.ts             # the join API calls; the Muni invitation token in the tab
├── sign-in-flow.ts           # + additionalData.muniInvitation
├── app.tsx                   # + /join and /welcome, outside the session guard
└── styles.css                # cards, verdict, badge
apps/web/tests/{join-page,welcome-page,sign-in-page,members-page,sharing-button,settings-page,
                admin-page,join-request-card,contrast}.test.tsx
apps/web/e2e/invite-only.spec.ts

specs/009-invite-only/spec.md   # key entity "Invitation" (updated with this plan)
docs/requirements.md            # section 10 (updated with this plan)
```

**Structure Decision**: the existing monorepo (ADR-013).

- **The requests' server logic gets its own folder, `join/`**, beside `admin/` and `sharing/`. It is used from sign-in, from the requester routes, from the admin routes and from the sweep, so it belongs to none of them.
- **`api/join.ts` and `api/admin.ts` stay routes only.**
- **The join pass sits in `access/`**, because the access guard reads it.
- **The join plugin sits in `auth/`, beside the handoff plugin**, since both must create sessions inside Better Auth.
- **On the device**, the admin page gets one component per section, and a shared over-limit dialog.

## Order of work

1. **Shared**: `join.ts` with the limits and `assessJoinRequest`, the schema changes, `join_needed`, the push kinds and the translations, with their unit tests.
2. **Server, schema and access**: the migration and schema, `join-pass.ts`, `decideRequester`, the three actions and the `joinPass` variant, and the access table's rows.
3. **Server, sign-in** (US1, US2, US4): the sign-in scope, the create hook's `join_needed` with the pass, the before hook's `muniInvitation`, the handoff's `join` state, and removing the claim.
4. **Server, requests** (US2, US4): `state.ts`, `requests.ts` and the `/api/join` routes; the invitation list's waiting entries, and revoke; the `joinRequest` notification.
5. **Server, deciding** (US3): `signals.ts`, `accounts.ts`, approve and decline, the user limit, `joinDecided`, the sweep, and `openJoinRequests` in `me`.
6. **Server, invitations to Muni and settings** (US5, US1): `muni-invitations.ts`, the join plugin's `accept`, `settings.ts`, `GET /api/about`, the allowlist's limit, and the new ways in on `GET /api/admin`.
7. **Web, the join flow** (US1, US2, US4, US5): the sign-in page, the code entry, `/join`, `/welcome`, and `sign-in-flow.ts`, with axe.
8. **Web, owners and users** (US1, US2): the share sheet, the share text, the members view, and Settings.
9. **Web, the admin page** (US3, US5, US1): the requests section, the cards and dialogs, invitations to Muni, the settings section, and the allowlist's dialog, with axe and the contrast test.
10. **End to end, main installation and phones**: Playwright, then [quickstart.md](quickstart.md) section 3.
11. **Docs**: the roadmap's status, and AGENTS.md's project status. The spec's key entity and section 10 of the requirements were updated with this plan.

## Complexity Tracking

There are no violations to justify. Five choices are worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| A signed join pass instead of an account or a session | A requester must be known across several requests without having an account (FR-001, FR-030) | A pending account would be an account, and every query would need to leave it out; a database row would keep personal data of people who never ask |
| `AsyncLocalStorage` around Better Auth's handler | The create hook does not get the Microsoft subject, which approval needs for the account row | Matching by email at the next sign-in trusts the address more than the identity Microsoft gives, and section 10 names `external_id` |
| The handoff's `join` state | On the iPhone, the refused callback lands in the Safari sheet, not in the app | Finishing in the sheet leaves the app waiting for a code that never comes |
| A Better Auth plugin endpoint for joining through an invitation to Muni | The person should be signed in at once, and only Better Auth can create the session | A second sign-in after joining means the Safari sheet and a code again on the iPhone |
| `muni_invitation` as its own table | Feature 4's invitation code assumes a list everywhere | A nullable `list_id` needs a table rebuild in SQLite, and a check in every query that joins `list` |
