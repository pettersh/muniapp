# Implementation Plan: Sign-in and access

**Branch**: none, work on `main` (ADR-017) | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-sign-in-and-access/spec.md`

## Summary

Close the app to everyone who is not signed in, let only the administrator and allowlisted people create accounts, and put every request through one tested access layer.

- **Sign-in**: Better Auth 1.7 on the existing Hono server, with Microsoft personal accounts only (`tenantId: "consumers"`). It asks for `openid`, `profile` and `email` only, fetches no photo, and stores no tokens. Sessions live 90 days from last use, in an HttpOnly cookie ([R1](research.md#r1-sign-in-library-and-how-it-is-mounted), [R2](research.md#r2-microsoft-personal-accounts-only-name-and-email-only), [R4](research.md#r4-sessions-90-days-from-last-use-sign-out-sign-out-everywhere), [R7](research.md#r7-keeping-microsofts-data-out-of-the-database)).
- **Who gets in**: a user-create hook compares the email address with `ADMIN_EMAIL` and `ALLOWED_EMAILS`. Others are redirected with `not_invited`, and nothing is stored about them ([R5](research.md#r5-who-may-create-an-account)). A new sign-in account with a known email address is linked to the existing user ([R6](research.md#r6-linking-a-new-sign-in-account-to-an-existing-user)).
- **iPhone**: research shows the callback can land in a Safari sheet with its own cookies. A *sign-in handoff* confirms the session when the callback lands in the app's own cookie store, and otherwise shows a 6-digit code to type into the app. Every new session starts unconfirmed, which also replaces Better Auth's state cookie check ([R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone)).
- **Access layer**: a pure `decide(actor, action, target)` policy with the role table from requirements section 3, a middleware that builds the actor, and `protectedRoute` declarations that a test enforces for every `/api` route ([R13](research.md#r13-the-access-layer), [contracts/access-layer.md](contracts/access-layer.md)). An origin check guards every change against CSRF ([R9](research.md#r9-csrf-and-origin-checks)).
- **Web app**: React Router with the pages sign-in, home (empty), settings (display name, language, sign out, sign out on all devices) and admin. It uses React Aria components, both languages, and a minimal manifest so the installed app can be tested ([R15](research.md#r15-web-app-routing-components-and-language)).
- **Deployment**: the deploy command checks the sign-in secrets in Key Vault before deploying, without reading their values. It passes a stamp of their update times, so a changed allowlist takes effect by running the command again ([R10](research.md#r10-configuration-secrets-and-the-deploy-command), [contracts/deploy-command.md](contracts/deploy-command.md)).

## Technical Context

**Language/Version**: TypeScript 5.9 on Node.js 24 LTS (`engines: >=22`); Bash and Bicep for the deploy command and template

**Primary Dependencies** (new in this feature):

- **Server**: `better-auth` 1.7.x with its Drizzle adapter and Microsoft provider
- **Web app**: `react-router` 7 and `react-aria-components`
- **Shared**: Zod schemas for `me`, `session-status` and `handoff`

Existing: Hono, better-sqlite3, Drizzle, pino, OpenTelemetry, React 19, i18next.

**Storage**: SQLite, with the new tables `user`, `session`, `account`, `verification` and `sign_in_handoff` ([data-model.md](data-model.md)). All writes go through the write gate (ADR-022, [R8](research.md#r8-every-write-through-the-write-gate)).

**Testing**:

- **Unit (Vitest)**: the policy, the route guard, schemas, allowlist parsing and initials
- **Integration (Vitest)**: sign-in against a fake Microsoft authorize and token endpoint ([R12](research.md#r12-a-fake-microsoft-for-tests-and-local-development))
- **Accessibility**: `vitest-axe` and Testing Library for the pages
- **Infrastructure**: bats for check 7 of the deploy command
- **By hand**: real phones (quickstart section 4)

**Target Platform**: Linux container on Azure Container Apps, with one replica always running (ADR-023); Safari on iOS 17+ and Chrome on Android 10+, in the browser and installed on the home screen

**Project Type**: web service with a single-page app, in the pnpm monorepo

**Performance Goals**:

- Sign-in to the home page in under 1 minute (SC-001).
- One session read per request: a primary-key lookup in SQLite, with no cache, so that signing out everywhere takes effect at once.
- A session refresh writes at most once a day per device.

**Constraints**:

- **Access**: every `/api` route declares its access.
- **Privacy**: no personal data, tokens or codes in logs (OB-02); no Microsoft tokens or photo stored (AC-01, NF-13).
- **No new service**: no new cloud resource or always-on process (constitution VII).
- **Configuration**: secrets only in Key Vault.

**Scale/Scope**: under 20 users per installation, and 4 pages

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How this plan meets it |
| --- | --- | --- |
| I. Requirements and ADRs | Pass | The spec names AC-01, AC-04, AC-07 to AC-12, AD-01 and SV-01 to SV-06. AC-04, SH-05 and the data model were changed in `requirements.md` before the spec (profile pictures dropped, `language` added). The plan relies on ADR-007, 008, 009, 010, 011, 013, 014, 015, 021, 022 and 023. ADR-007's consequence that redirects "work in an installed PWA on iPhone" needs the handoff in [R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone); the decision itself is followed unchanged, so no new ADR is needed. |
| II. The server decides access | Pass | One access layer (`decide` plus middleware plus `protectedRoute`). A test fails on any undeclared `/api` route. Owner, editor and non-member are tested for every action in the role table. The administrator gets no list access. Sign-in is through Better Auth only, with no passwords, codes of our own or guest mode. The handoff's 6-digit code is not a sign-in method: it only carries a Microsoft sign-in that already happened, in another cookie store, back to the app. New accounts need the administrator address or the allowlist. |
| III. Offline first | Pass with stated reason | Sign-in needs Microsoft and cannot work offline, as the constitution allows. Offline, a signed-in user is not signed out. The local copy and the service worker come in feature 3. |
| IV. One contract | Pass | The `me`, `session-status` and `handoff` schemas, the display name rule and the initials live in `packages/shared`. The server validates every request body with them. |
| V. Accessible | Pass | React Aria components; axe in tests on all pages in both themes. Messages are in `role="alert"` or `role="status"`. Focus moves to `h1` on navigation. Keyboard and screen reader use is described in spec FR-035 and checked on devices (quickstart section 4). |
| VI. Privacy and secrets | Pass | Secrets are only in Key Vault. The deploy command reads names and timestamps, never values. Microsoft tokens, IP addresses, user agents and the photo are never stored. Logs contain IDs and reason codes only; an integration test scans captured logs for email addresses, names, tokens and codes. `.env.example` gains `MICROSOFT_AUTHORITY` and `MUNI_SECRETS_STAMP`. |
| VII. Simple and cheap | Pass | No new resource: Key Vault already exists, and its secrets cost a few øre. No new process: the fake Microsoft is a test and dev tool, never deployed. All writes go through the write gate. |
| VIII. Two languages | Pass | All texts, including Better Auth error codes mapped to messages and the server-rendered handoff code page, come from `packages/shared/src/i18n/{nb,en}.json`. The translation test covers both. |
| ADR-011 (UUIDs, deleted rows kept) | Pass with note | UUIDs are made in the app (`generateId: "uuid"`). Sessions, OAuth state and handoffs are deleted outright: they are short-lived, never synced to devices, and hold no user content. Users are not deleted in this feature (AC-05 comes in feature 4 with `deletedAt`). |
| Workflow | Pass | Work on `main`. `pnpm lint`, `pnpm build` and `pnpm test` must pass. The commit that turns on sign-in carries an `Upgrade-Note:` trailer for the Microsoft registration and the Key Vault secrets. |

**Post-design re-check (after Phase 1)**: all pass. The design adds:

- **Write endpoints**: `PATCH /api/me` and the handoff endpoints. All are behind the origin check and the write gate, and validated with shared schemas.
- **A table**: `sign_in_handoff`, short-lived and covered by the note on ADR-011.
- **A deploy check**: check 7, which reads no secret values.

## Project Structure

### Documentation (this feature)

```text
specs/002-sign-in-and-access/
├── plan.md              # This file
├── research.md          # Phase 0: decisions and sources (R1–R16)
├── data-model.md        # Phase 1: user, session, account, verification, sign_in_handoff
├── quickstart.md        # Phase 1: how to prove the feature works
├── contracts/
│   ├── http-api.md          # /api/me, /api/admin, /api/session-status, Better Auth and handoff endpoints
│   ├── access-layer.md      # actor, decide(), route declarations, SV-05 tests
│   ├── runtime-config.md    # new environment variables
│   └── deploy-command.md    # check 7 and the secrets stamp
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── api/
│   ├── me.ts                  # Me, UpdateMeRequest (display name 1–50, language)
│   ├── session-status.ts
│   ├── handoff.ts             # start, status, redeem
│   └── errors.ts              # ApiError bodies and sign-in error codes
├── profile/initials.ts
└── i18n/{nb,en}.json          # sign-in, settings, admin, handoff page, errors

apps/server/src/
├── auth/
│   ├── auth.ts                # betterAuth({...}): Microsoft, sessions, hooks, linking
│   ├── access-rules.ts        # admin and allowlist parsing and matching
│   ├── gated-adapter.ts       # Drizzle adapter with every write through WriteGate
│   ├── handoff-plugin.ts      # /api/auth/handoff/{start,complete,status,redeem}
│   └── handoff-page.ts        # server-rendered code page (nb/en)
├── access/
│   ├── policy.ts              # decide(), actions, role table
│   ├── actor.ts               # session → actor middleware, cookie refresh passthrough
│   ├── routes.ts              # protectedRoute()
│   └── origin-check.ts        # CSRF middleware
├── api/
│   ├── me.ts                  # GET and PATCH /api/me
│   ├── admin.ts               # GET /api/admin
│   └── session-status.ts
├── db/schema.ts               # + Better Auth tables, sign_in_handoff
├── config.ts                  # + APP_URL, auth and access variables
└── app.ts                     # mounts auth, access middleware, routes

apps/server/drizzle/0001_sign_in.sql
apps/server/scripts/fake-microsoft.ts      # dev-only fake, also used by the tests
apps/server/tests/
├── unit/access/{policy,routes}.test.ts
├── unit/auth/access-rules.test.ts
└── integration/{sign-in,handoff,access,me,logs}.test.ts

apps/web/
├── public/manifest.webmanifest
└── src/
    ├── main.tsx               # router, i18n, session provider
    ├── api.ts                 # fetch wrapper: 401 → /sign-in?next=, offline state
    ├── session.tsx            # current user, language in use
    ├── pages/{sign-in,home,settings,admin}-page.tsx
    └── components/{code-entry,user-initials,offline-notice}.tsx
apps/web/tests/*.test.tsx      # pages, axe, focus on navigation

infra/
├── main.bicep, modules/container-app.bicep   # Key Vault secret refs, APP_URL, MUNI_SECRETS_STAMP
├── lib/secrets.sh                            # check 7 and the stamp
├── deploy.sh                                 # calls check 7
└── tests/secrets.bats

docs/deployment.md   # Microsoft app registration, Key Vault Secrets Officer, secrets, changing the allowlist
.env.example         # + MICROSOFT_AUTHORITY, MUNI_SECRETS_STAMP
```

**Structure Decision**: the existing monorepo (ADR-013). Sign-in lives in `apps/server/src/auth/`, and the access layer in its own folder, `apps/server/src/access/`, which every later feature imports. `src/placeholder-page.tsx` is removed, and the home page takes its place.

## Order of work

1. **iPhone spike** on the main installation, with a throwaway registration: does a plain redirect return into the installed app, and which cookie store holds the cookie? Record the result in research R3. The handoff is built either way; the spike decides only how prominent the code path is in testing.
2. **Shared schemas and translations**, then the **access layer** and its tests. These need no sign-in.
3. **Better Auth** with the gated adapter, the fake Microsoft, hooks and integration tests.
4. **The handoff plugin** and its page.
5. **Web app pages**.
6. **Deploy command check 7**, the template and the guide. Set the secrets on the main installation **before** pushing the commit that references them.

## Complexity Tracking

No violations to justify. One choice is worth noting:

| Choice | Why needed | Simpler alternative rejected because |
| --- | --- | --- |
| Sign-in handoff with unconfirmed sessions and a 6-digit code | The callback can land in the iPhone Safari sheet's cookie store, where the app cannot use the session, and where Better Auth's state cookie is missing | A plain redirect: 2026 field reports show the app stays signed out on iPhone, and the spec requires sign-in in the installed app (FR-004, scenario 1.9) |
