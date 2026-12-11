---

description: "Task list for feature 2, sign-in and access"
---

# Tasks: Sign-in and access

**Input**: Design documents from `specs/002-sign-in-and-access/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. The spec requires automated tests for the access layer (SV-05, FR-029, SC-004), and measurable checks for rejected sign-ins, logs and accessibility (SC-002, SC-008, SC-009).

**Organization**: Tasks are grouped by user story, so that each story can be built and tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1 to US6 in [spec.md](spec.md))

## Path Conventions

This is a pnpm monorepo (ADR-013):

- `packages/shared/src/` for shared schemas, translations and helpers
- `apps/server/src/` and `apps/server/tests/{unit,integration}/` for the server
- `apps/web/src/` and `apps/web/tests/` for the web app
- `infra/` for the template and the deploy command

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: The new dependencies and the configuration.

- [X] T001 Add the dependencies.
  - `better-auth` (1.7.x) to `apps/server/package.json`.
  - `react-router` (7.x) and `react-aria-components` to `apps/web/package.json`.
  - A `dev:fake-microsoft` script to `apps/server/package.json` that runs `tsx scripts/fake-microsoft.ts`.
  - Then run `pnpm install` and commit `pnpm-lock.yaml`.
- [X] T002 [P] Update `.env.example` following [contracts/runtime-config.md](contracts/runtime-config.md).
  - Add `MICROSOFT_AUTHORITY` (empty, with a comment that it is for the fake Microsoft only) and `MUNI_SECRETS_STAMP` (empty, set by the deploy command).
  - Update the comments on `APP_URL`, `ADMIN_EMAIL` and `ALLOWED_EMAILS` (separated by commas, semicolons or whitespace).
- [X] T003 [P] Add a minimal web app manifest in `apps/web/public/manifest.webmanifest`, following [contracts/http-api.md](contracts/http-api.md) "App pages", and link it from `apps/web/index.html`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Configuration, shared schemas, the database tables, Better Auth with the write gate, and the request pipeline. Every story needs these.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T004 Extend `apps/server/src/config.ts` with the variables in [contracts/runtime-config.md](contracts/runtime-config.md).
  - `APP_URL`, with the default `http://localhost:8080`.
  - `BETTER_AUTH_SECRET` (at least 32 characters), `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_AUTHORITY`, `ADMIN_EMAIL`, `ALLOWED_EMAILS` and `MUNI_SECRETS_STAMP`.
  - Expose `signIn: { mode: "configured", … } | { mode: "not_configured", missing: string[] }` ([research R11](research.md#r11-running-without-sign-in-configured)).
  - Refuse a non-default `MICROSOFT_AUTHORITY` when `NODE_ENV=production`.
  - Extend `apps/server/tests/unit/config.test.ts`. Error messages must never contain values.
- [X] T005 [P] Create `packages/shared/src/api/errors.ts`:
  - the API error bodies and the sign-in error codes in [contracts/http-api.md](contracts/http-api.md) (`not_signed_in`, `forbidden`, `invalid`, `invalid_origin`, `unsupported_media_type`, `sign_in_not_configured`, `unavailable`, `not_invited`, `personal_accounts_only`, `email_not_found`, `handoff_expired`, `wrong_code`);
  - `sessionStatusResponse` in `packages/shared/src/api/session-status.ts`.
  - Export both from `packages/shared/src/index.ts`.
- [X] T006 [P] Create `packages/shared/src/api/me.ts` with `meResponse` and `updateMeRequest`.
  - `displayName` follows data-model.md `User.name`. Narrowing: the length is counted in code points with `[...value].length`.
  - `language` follows data-model.md `User.language`.
  - `updateMeRequest` requires at least one field.
  - Add `packages/shared/src/profile/initials.ts`, following data-model.md "Derived values: Initials".
  - Tests in `packages/shared/tests/me.test.ts` and `packages/shared/tests/initials.test.ts`: 50 and 51 characters, emoji, only spaces, one word, no letters.
- [X] T007 [P] Create `packages/shared/src/api/handoff.ts`:
  - `handoffStartRequest`, where `returnTo` follows data-model.md `SignInHandoff.returnTo`: it must start with `/` and not `//`, and falls back to `/`;
  - `handoffStartResponse`, `handoffStatusResponse` (`waiting`, `code_needed`, `none`);
  - `handoffRedeemRequest`, with a code of exactly 6 digits.
  - Tests in `packages/shared/tests/handoff.test.ts`.
- [X] T008 [P] Add the translation keys to `packages/shared/src/i18n/nb.json` and `packages/shared/src/i18n/en.json`:
  - the sign-in page: title, button, "Sign-in needs a connection", "Sign-in is not set up yet", and one message per error code in contracts/http-api.md;
  - the code entry field;
  - the handoff code page: heading, instruction, warning not to share the code, and the Close button;
  - the home page greeting;
  - settings: display name, language, sign out, sign out on all devices, and the confirmation dialog;
  - the admin page: title, "more will come" and "not available";
  - the offline notice and the validation messages.
  - Remove the `placeholder.*` keys. The existing translation test must pass with both languages complete (FR-034).
- [X] T009 Add the Better Auth tables and the handoff table to `apps/server/src/db/schema.ts`, following data-model.md.
  - Generate the core tables with `pnpm dlx auth@latest generate` and copy them in ([research R1](research.md#r1-sign-in-library-and-how-it-is-mounted)).
  - Add the extra fields data-model.md `User.language`, `User.registeredVia`, `User.lastActiveAt` and `Session.confirmedAt`.
  - Check that the generated `account` table has a unique index on data-model.md `Account.providerId` together with `Account.accountId`, and add one if it does not. Keep data-model.md `Account.password` as a nullable column that nothing writes.
  - Add the table `sign_in_handoff` with data-model.md `SignInHandoff.id`, `SignInHandoff.secretHash`, `SignInHandoff.returnTo`, `SignInHandoff.userId`, `SignInHandoff.codeHash`, `SignInHandoff.attempts`, `SignInHandoff.expiresAt` and `SignInHandoff.createdAt`.
  - Generate `apps/server/drizzle/0001_sign_in.sql` with `pnpm --filter @muni/server db:generate`.
- [X] T010 Implement `apps/server/src/auth/gated-adapter.ts`, following [research R8](research.md#r8-every-write-through-the-write-gate).
  - It wraps `drizzleAdapter(db, { provider: "sqlite", schema })`, and runs `create`, `update`, `updateMany`, `delete`, `deleteMany`, `consumeOne` and `incrementOne` through `WriteGate.run`.
  - It also wraps `transaction`, including the adapter passed to its callback.
  - Map `WriteNotAllowedError` to `503 unavailable` in `apps/server/src/app.ts`.
  - Unit test in `apps/server/tests/unit/auth/gated-adapter.test.ts`: with a closed gate, every write method throws and no row changes.
- [X] T011 Implement `apps/server/src/auth/auth.ts`: `createAuth({ config, db, gate, logger })` returns the Better Auth instance with:
  - `baseURL: APP_URL`, `secret`, `basePath: "/api/auth"`, `advanced.database.generateId: "uuid"`, and the gated adapter;
  - `socialProviders.microsoft`, following [research R2](research.md#r2-microsoft-personal-accounts-only-name-and-email-only): `tenantId: "consumers"`, `authority` from config, `disableDefaultScope: true`, scope `openid profile email`, `disableProfilePhoto: true`, and `mapProfileToUser`, which sets data-model.md `User.name` from `name` or the email's local part cut to 50 code points, `User.image` to undefined and `User.emailVerified` to true;
  - `user.validateUserInfo`, which checks `tid`;
  - `session.expiresIn` 90 days and `updateAge` 1 day, with no cookie cache, following [research R4](research.md#r4-sessions-90-days-from-last-use-sign-out-sign-out-everywhere);
  - `account.skipStateCookieCheck: true`, following [research R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone);
  - `additionalFields` for data-model.md `User.language`, `User.registeredVia`, `User.lastActiveAt` (each `input: false`) and `Session.confirmedAt`;
  - `databaseHooks`:
    - `account.create.before` and `account.update.before` set data-model.md `Account.accessToken`, `Account.refreshToken` and `Account.idToken` to null;
    - `session.create.before` clears data-model.md `Session.ipAddress` and `Session.userAgent`, and, unless `Session.confirmedAt` is given, sets `Session.expiresAt` 10 minutes ahead;
    - `user.update.before` strips `image`, and also `name` during the OAuth callback ([research R7](research.md#r7-keeping-microsofts-data-out-of-the-database)), and lower-cases data-model.md `User.email` when an update changes it;
    - `session.create.after` and `session.update.after` set data-model.md `User.lastActiveAt` ([research R16](research.md#r16-last-active)).
  - `overrideUserInfoOnSignIn: true`.
  - Limiting sign-in attempts, following [research R17](research.md#r17-limiting-sign-in-attempts): `rateLimit.enabled: true` in every environment, memory storage, and Better Auth's client IP options set so the address comes from the `x-forwarded-for` header that Container Apps sets.
  - When `config.signIn.mode` is `not_configured`, return null instead of an instance.
- [X] T012 Implement `apps/server/src/access/origin-check.ts`, following [research R9](research.md#r9-csrf-and-origin-checks) and contracts/http-api.md "CSRF".
  - On `POST`, `PUT`, `PATCH` and `DELETE` to `/api/*` outside `/api/auth/*`: `403 invalid_origin` unless `Origin` equals the origin of `APP_URL` (or there is no `Origin` and `Sec-Fetch-Site: same-origin`).
  - `415 unsupported_media_type` unless the body is `application/json`.
  - Unit tests in `apps/server/tests/unit/access/origin-check.test.ts`.
- [X] T013 Implement `apps/server/src/access/actor.ts`, following [contracts/access-layer.md](contracts/access-layer.md) "The actor".
  - Middleware that calls `auth.api.getSession({ headers, returnHeaders: true })` once per request, and passes on any `set-cookie` header.
  - It sets `actor` to null for no session, an expired session, or a null data-model.md `Session.confirmedAt`.
  - It computes `isAdmin` by comparing the normalised data-model.md `User.email` with `ADMIN_EMAIL`, using `apps/server/src/auth/access-rules.ts` (T014).
- [X] T014 [P] Implement `apps/server/src/auth/access-rules.ts`, following [research R5](research.md#r5-who-may-create-an-account).
  - `normaliseEmail`, `parseAllowlist` (split on commas, semicolons and whitespace; drop empty entries; drop and count entries without exactly one `@`), and `isAdmin(email)`.
  - `newAccountRoute(email)`, which returns `"admin" | "allowlist" | null`.
  - Tests in `apps/server/tests/unit/auth/access-rules.test.ts`: case and spaces, invalid entries, empty `ADMIN_EMAIL`, and an administrator not on the allowlist.
- [X] T015 Implement `apps/server/src/access/policy.ts` and `apps/server/src/access/routes.ts`, following contracts/access-layer.md.
  - The `Action` type and `decide(actor, action, target?)`, with the actions that do not depend on a list (`profile.update`, `admin.view`) and the `MembershipLookup` interface. The list actions come in US3.
  - `protectedRoute(app, { method, path, access, handler })`, which records each declaration in a registry and answers `401 not_signed_in` or `403 forbidden`.
- [X] T016 Wire it together in `apps/server/src/app.ts` and `apps/server/src/main.ts`.
  - Pass `auth` (or null) into `createApp`.
  - Mount `app.all("/api/auth/*")`: the Better Auth handler, or `503 sign_in_not_configured` when `auth` is null. Mount it before the `/api/*` not-found route.
  - Add the origin check and the actor middleware.
  - Set `Cache-Control: no-store` on every `/api` response.
  - Register `GET /api/session-status` as `public` in `apps/server/src/api/session-status.ts`, and register feature 1's `GET /api/version` as `public` through `protectedRoute` too.
  - Register the `/api/*` not-found route through `protectedRoute` with access `public`, so every `/api` route has a declaration.
  - In `main.ts`, log one warning at start that names the missing sign-in variables and gives the count of invalid allowlist entries, without values. Delete expired handoff rows at start.
- [X] T017 Create `apps/server/scripts/fake-microsoft.ts`, following [research R12](research.md#r12-a-fake-microsoft-for-tests-and-local-development).
  - A small Hono server with `/consumers/oauth2/v2.0/authorize`, which shows a form to pick an email, a name and a `tid`, and redirects with a code.
  - `/consumers/oauth2/v2.0/token`, which returns an unsigned-but-well-formed `id_token` with `tid`, `oid`, `iss`, `email` and `name`, matching what Better Auth's `verifyClaims` checks.
  - Export `startFakeMicrosoft({ port })` for the tests, and add `apps/server/tests/support/fake-microsoft.ts`, which starts it and drives sign-in with `fetch`, following redirects and keeping cookies per simulated browser.
- [X] T018 Set up the web app shell in `apps/web/src/main.tsx`, `apps/web/src/api.ts` and `apps/web/src/session.tsx`.
  - React Router with the routes `/sign-in`, `/`, `/settings` and `/admin`.
  - `api.ts`: a fetch wrapper that sends JSON, sends a 401 to `/sign-in?next=<path>`, and reports network failures as offline without signing out.
  - `session.tsx`: loads `GET /api/me`, holds the user, and sets the language in use (data-model.md "Derived values: Language in use").
  - On each route change, focus moves to the page's `h1` and the document title is updated.
  - Delete `apps/web/src/placeholder-page.tsx` and `apps/web/tests/placeholder-page.test.tsx`.
  - Add `apps/web/src/components/offline-notice.tsx` (`role="status"`).

**Checkpoint**: the server starts with or without sign-in secrets, `/api/auth/*` is mounted, every `/api` request passes the origin check and gets an actor, and the web app routes to empty pages.

---

## Phase 3: User Story 1 - Sign in with a Microsoft account (Priority: P1) 🎯 MVP

**Goal**: An allowlisted person signs in with a personal Microsoft account, comes back to the app signed in (also from the app installed on iPhone, through the handoff), and stays signed in for 90 days from last use.

**Independent Test**: Quickstart section 2, the steps "Open `/`" and "Sign in as `kari@example.com`", then close and reopen. Quickstart section 4, the Android rows (the iPhone rows when an iPhone is available).

### Tests for User Story 1

- [X] T019 [P] [US1] Write `apps/server/tests/integration/sign-in.test.ts` against the fake Microsoft (T017), with `ALLOWED_EMAILS` set. It covers:
  - the first sign-in creates one user and one session, and lands on `returnTo` (scenario 1.3);
  - a second sign-in reuses the user (scenario 1.4, FR-007);
  - a `tid` other than the personal-account tenant redirects to `/sign-in?error=personal_accounts_only` with no user row;
  - a token without an email redirects with `email_not_found`;
  - after sign-in, data-model.md `User.image`, `Account.accessToken`, `Account.refreshToken`, `Account.idToken`, `Session.ipAddress` and `Session.userAgent` are null;
  - the session cookie is HttpOnly and SameSite=Lax, and has a `Max-Age` of 90 days (FR-005);
  - a session read more than a day after its last refresh moves data-model.md `Session.expiresAt` forward, and an expired session gets `401` (scenario 1.5, SC-005; use a controllable clock);
  - a changed email at the fake Microsoft updates data-model.md `User.email` in lower case, and keeps a `User.name` the user changed (edge case, FR-018);
  - the `account` row has data-model.md `Account.providerId` `microsoft`, `Account.accountId` equal to the token's `oid`, and a null `Account.password`; and `POST /api/auth/sign-up/email` and `POST /api/auth/sign-in/email` are refused, because Better Auth's email-and-password sign-in is not turned on (FR-003, AC-08);
  - two sign-ins for the same new allowlisted address that reach the callback at the same time create exactly one user: the second ends signed in to that user, or on `/sign-in` with an error it can retry (edge case "Two tabs or devices");
  - limiting sign-in attempts ([research R17](research.md#r17-limiting-sign-in-attempts)): with `x-forwarded-for` as Container Apps sends it, a fourth sign-in start from one address within 10 seconds gets `429`, while a start from another address in the same window succeeds.
- [X] T020 [P] [US1] Write `apps/server/tests/integration/handoff.test.ts`, following [contracts/http-api.md](contracts/http-api.md) "The sign-in handoff", with two simulated cookie stores:
  - **the same store**: the session is confirmed and `/api/me` answers `200`;
  - **another store**: `/complete` shows the code page and deletes that store's session; `status` gives `code_needed`; the right code signs in the store holding the handoff cookie;
  - **the attempts limit**: 4 wrong codes leave one attempt, and the fifth deletes the handoff (data-model.md `SignInHandoff.attempts`);
  - **expiry**: an expired handoff gives `handoff_expired` (data-model.md `SignInHandoff.expiresAt`);
  - **an unconfirmed session** gets `401` on `/api/me`;
  - **an unknown handoff**: Better Auth's callback with a `callbackURL` other than `/complete` leaves the session unconfirmed (login CSRF, [research R3](research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone)).
- [X] T021 [P] [US1] Write `apps/web/tests/sign-in-page.test.tsx`:
  - the page shows the Microsoft button;
  - with `signIn: not_configured` it shows the "not set up" text instead;
  - every `?error=` code shows its message in `role="alert"`;
  - offline it shows "Sign-in needs a connection";
  - the code entry appears when `status` is `code_needed`;
  - axe finds no violations in either language or theme.

### Implementation for User Story 1

- [X] T022 [US1] Implement `apps/server/src/auth/handoff-plugin.ts`, a Better Auth plugin with `createAuthEndpoint`, following contracts/http-api.md "The sign-in handoff" and the state diagram in data-model.md "Sign-in handoff".
  - **`start`**: stores data-model.md `SignInHandoff.secretHash` (SHA-256 of 32 random bytes) and `SignInHandoff.returnTo`, and sets the `muni.handoff` cookie (Path `/api/auth/handoff`, 600 s).
  - **`complete`**: confirms data-model.md `Session.confirmedAt` and sets `Session.expiresAt` to 90 days ahead in the same store. Otherwise it sets `SignInHandoff.userId` and `SignInHandoff.codeHash`, deletes the session, and renders the code page.
  - **`status`**: reports the handoff's state.
  - **`redeem`**: compares in constant time and counts `SignInHandoff.attempts`. On the right code it creates a confirmed session with `internalAdapter.createSession` and `setSessionCookie`.
  - Delete expired handoffs whenever one is read. Register the plugin in `apps/server/src/auth/auth.ts`.
- [X] T023 [US1] Implement `apps/server/src/auth/handoff-page.ts`.
  - A server-rendered HTML page in the language of the request's `Accept-Language` (`nb` or `en`, as `pickLanguage` decides), with the texts from T008.
  - `lang`, an `h1`, the code grouped as `482 913` with an `aria-label` that spells it digit by digit, the warning, and a Close button that calls `window.close()`.
  - Inline CSS with WCAG AA contrast in light and dark mode, and no script except the button.
  - Unit test with axe in `apps/server/tests/unit/auth/handoff-page.test.ts`.
- [X] T024 [US1] Implement the sign-in page in `apps/web/src/pages/sign-in-page.tsx`.
  - Read `GET /api/session-status`.
  - The button (React Aria `Button`) calls `POST /api/auth/handoff/start` with `returnTo` from `?next=`, then `POST /api/auth/sign-in/social` with `callbackURL: /api/auth/handoff/complete?h=<id>` and `errorCallbackURL: /sign-in`, then sets `window.location` to the returned `url`.
  - Store "sign-in in progress" in `sessionStorage`.
  - Show the error messages from `?error=` (T008) in `role="alert"`.
- [X] T025 [US1] Implement `apps/web/src/components/code-entry.tsx` and use it on the sign-in page.
  - On `visibilitychange` to visible, while a sign-in is in progress, call `GET /api/auth/handoff/status`.
  - On `code_needed`, show a React Aria `TextField` (`inputMode="numeric"`, `autocomplete="one-time-code"`) and a submit `Button`, which call `POST /api/auth/handoff/redeem`.
  - Show `wrong_code` with the attempts left, and `handoff_expired` with a "Start again" button, in `role="alert"`.
  - On success, load `/api/me` and go to `returnTo`.
- [X] T026 [US1] Implement the home page in `apps/web/src/pages/home-page.tsx`: an `h1` greeting with the display name, and a React Aria `Link` to `/settings`. Add `apps/web/src/components/user-initials.tsx`, which shows the initials from `packages/shared/src/profile/initials.ts`, hidden from screen readers next to the visible name, or with `aria-label` set to the name when it stands alone (FR-035).

**Checkpoint**: sign-in works end to end locally against the fake Microsoft, including the code path. US1 is demonstrable on its own.

---

## Phase 4: User Story 2 - Only invited people get an account (Priority: P1)

**Goal**: Only the administrator and allowlisted addresses can create accounts. Others get a message, and nothing is stored about them. A changed allowlist takes effect by running the deploy command again.

**Independent Test**: Quickstart section 2, the step "Sign in as `ola@example.com`". Quickstart section 3, steps 3 and 4.

### Tests for User Story 2

- [X] T027 [P] [US2] Extend `apps/server/tests/integration/sign-in.test.ts`:
  - an address that is neither administrator nor allowlisted redirects to `/sign-in?error=not_invited`, and creates no user, account or session row (scenario 2.1, SC-002);
  - the administrator who is not on the allowlist gets data-model.md `User.registeredVia` `admin` (scenario 2.2);
  - an allowlisted address in different case gets `allowlist` (scenario 2.5);
  - a user whose address is removed from the allowlist can still sign in (scenario 2.4);
  - a new Microsoft account with an existing user's email is linked to that user, and no second user is created (clarification 3);
  - an empty allowlist lets only the administrator in.
- [X] T028 [P] [US2] Write `infra/tests/secrets.bats`, with `az` stubbed in the style of the existing bats tests, for check 7 in [contracts/deploy-command.md](contracts/deploy-command.md):
  - a new installation;
  - an existing vault with none of the secrets;
  - some secrets missing (exit 1, names printed, no deployment);
  - the running app references a secret that is now missing (exit 1);
  - all secrets, with and without `ALLOWED-EMAILS`;
  - the stamp changes when one update time changes;
  - no secret value is ever printed.

### Implementation for User Story 2

- [X] T029 [US2] Add the user-create gate to `apps/server/src/auth/auth.ts`, following [research R5](research.md#r5-who-may-create-an-account).
  - `databaseHooks.user.create.before` normalises data-model.md `User.email`, and uses `newAccountRoute` (T014) to return `{ data: { email, registeredVia } }` for data-model.md `User.registeredVia`.
  - Otherwise it throws `new APIError("FORBIDDEN", { code: "not_invited" })`, and logs only `{ outcome: "rejected", reason: "not_invited" }`.
  - Configure `account.accountLinking = { enabled: true, trustedProviders: ["microsoft"] }` ([research R6](research.md#r6-linking-a-new-sign-in-account-to-an-existing-user)).
- [X] T030 [US2] Implement `infra/lib/secrets.sh`, following contracts/deploy-command.md "Check 7".
  - List `Microsoft.KeyVault/vaults/secrets` for the installation's vault through Resource Manager (`az resource list` or `az rest`): names and `attributes.updated` only.
  - Read which secrets the running container app references (`az containerapp show`, secret names only).
  - Decide continue, sign-in not set up, or stop. Compute `signInSecrets` and `secretsStamp`.
  - Call it from `infra/deploy.sh` after check 6, and include it in `--what-if` and in the `--json` field `signIn`.
- [X] T031 [US2] Update the template, following [research R10](research.md#r10-configuration-secrets-and-the-deploy-command) and [contracts/runtime-config.md](contracts/runtime-config.md).
  - Add the parameters `signInSecrets` (array) and `secretsStamp` (string) in `infra/main.bicep`, and pass them and the Key Vault URI to `infra/modules/container-app.bicep`.
  - In the module, add a `keyVaultUrl` secret (with the app's identity, no version) for each name in `signInSecrets`, and the matching environment variable (`-` becomes `_`).
  - Set `APP_URL` (the custom domain when bound, otherwise `https://<app>.<environment default domain>`) and `MUNI_SECRETS_STAMP`.
  - Check with `az bicep build` and the linter.
- [X] T032 [US2] Update `docs/deployment.md` for operators.
  - Register the app at Microsoft: personal accounts only, the redirect URI `https://<domain>/api/auth/callback/microsoft`, the delegated permissions `openid`, `profile` and `email`, and a client secret with its expiry date noted.
  - Give yourself *Key Vault Secrets Officer* on the vault, and set the five secrets (`BETTER-AUTH-SECRET` with `openssl rand -base64 48`).
  - Change the allowlist or the administrator: set the secret, then run the deploy command with the running version.
  - What happens when a secret is missing.
  - Renew the client secret before it expires.
  - Update `specs/001-deployable-skeleton/contracts/deploy-command.md` with a link to [contracts/deploy-command.md](contracts/deploy-command.md).

**Checkpoint**: strangers are turned away with nothing stored, and the deploy command refuses to deploy with sign-in secrets half-set.

---

## Phase 5: User Story 3 - The server checks access on every request (Priority: P1)

**Goal**: One access layer with the full role table, tested for owner, editor and non-member, and enforced for every `/api` route.

**Independent Test**: `pnpm test` runs `policy.test.ts` and `routes.test.ts`, and `pnpm test:integration` runs `access.test.ts` (quickstart section 1, "The access layer").

### Tests for User Story 3

- [X] T033 [P] [US3] Write `apps/server/tests/unit/access/policy.test.ts`, a table-driven test.
  - Its expected values are the two tables in [contracts/access-layer.md](contracts/access-layer.md), copied from requirements section 3.
  - It runs every action for owner, editor, non-member, administrator as non-member, and `null` actor, with an in-memory `MembershipLookup` (SV-05, FR-029, SC-004).
- [X] T034 [P] [US3] Write `apps/server/tests/unit/access/routes.test.ts`. It builds the app and lists every route Hono has registered. It fails if any route under `/api` outside `/api/auth/*` lacks a `protectedRoute` declaration, and names the route. It must pass with `/api/version`, `/api/session-status` and the `/api/*` not-found route (T016).
- [X] T035 [P] [US3] Write `apps/server/tests/integration/access.test.ts`.
  - For every declared route: no session (`401`), an unconfirmed session (`401`), a user (`200` or `403` as declared) and the administrator.
  - A `PATCH /api/me` with a foreign `Origin` gets `403 invalid_origin`, without `Origin` and without `Sec-Fetch-Site` gets `403`, and as a form gets `415` (scenario 3.3, SV-06).
  - A body that does not match `updateMeRequest` gets `400 invalid`, with issues that do not contain the input (scenario 3.4, SV-04).

### Implementation for User Story 3

- [X] T036 [US3] Complete `apps/server/src/access/policy.ts` with the list actions, following contracts/access-layer.md:
  - `list.view`, `task.create`, `task.update`, `task.complete`, `task.delete`, `list.update`, `member.invite`, `member.remove`, `list.delete`, `list.transferOwnership` and `list.leave`;
  - the `{ list: Action; listId }` access in `apps/server/src/access/routes.ts`, using an injected `MembershipLookup`;
  - administrator status never changes a list decision (FR-026);
  - document in a comment that feature 3 provides the database lookup and feature 4 calls `decide` for real-time messages.
- [X] T037 [US3] Add `validateJson(schema)` in `apps/server/src/api/validate.ts`, following [research R14](research.md#r14-validation-with-shared-schemas). It answers `400 { error: "invalid", issues: [{ path, code }] }` without echoing input. Use it for every Muni endpoint with a body.

**Checkpoint**: the role table is proven in tests, and a new `/api` route cannot be added without an access declaration.

---

## Phase 6: User Story 4 - Manage display name, language and sign-out (Priority: P2)

**Goal**: The settings page shows the profile, and lets the user change the display name and the language, sign out, and sign out on all devices.

**Independent Test**: Quickstart section 2, the settings steps and "Sign out on all devices".

### Tests for User Story 4

- [X] T038 [P] [US4] Write `apps/server/tests/integration/me.test.ts`:
  - `GET /api/me` returns the fields in [contracts/http-api.md](contracts/http-api.md);
  - `PATCH` a display name of 1 and 50 code points works; empty, only spaces and 51 are refused (data-model.md `User.name`, scenario 4.3);
  - `PATCH` `language` `en` is stored, and `fr` is refused (data-model.md `User.language`, scenario 4.4);
  - `POST /api/auth/sign-out` ends only this session (scenario 4.5);
  - `POST /api/auth/revoke-sessions` ends all of the user's sessions, and the next request from each gets `401` (scenario 4.6).
- [X] T039 [P] [US4] Write `apps/web/tests/settings-page.test.tsx`:
  - the name field shows a validation message in `role="alert"`;
  - choosing a language switches i18next and `<html lang>` at once;
  - "Sign out on all devices" asks for confirmation in an `AlertDialog`;
  - signing out goes to `/sign-in`;
  - the whole page works by keyboard;
  - axe finds no violations in either language or theme.

### Implementation for User Story 4

- [X] T040 [US4] Implement `GET /api/me` and `PATCH /api/me` in `apps/server/src/api/me.ts`, both `signedIn`, following contracts/http-api.md.
  - `PATCH` validates with `updateMeRequest` and writes data-model.md `User.name` and `User.language` through the write gate.
  - The response includes `initials` and `isAdmin`. Register both routes in `apps/server/src/app.ts`.
- [X] T041 [US4] Implement the settings page in `apps/web/src/pages/settings-page.tsx`.
  - **Profile**: initials and name, and a React Aria `Form` and `TextField` for the display name, validated with `updateMeRequest` before sending.
  - **Language**: a React Aria `RadioGroup` (Bokmål, English). It sends `PATCH /api/me`, switches i18next and `<html lang>`, and keeps the account language in `localStorage` for the sign-in page ([research R15](research.md#r15-web-app-routing-components-and-language)).
  - **Sign out**: a `Button` that calls `POST /api/auth/sign-out`.
  - **Sign out on all devices**: a `Button` with an `AlertDialog` that calls `POST /api/auth/revoke-sessions`.
  - The success and error messages are in `role="status"` and `role="alert"`.

**Checkpoint**: users can manage their profile and sessions. US4 is testable without US6.

---

## Phase 7: User Story 5 - Use the same account on several devices (Priority: P2)

**Goal**: One account on several devices, each with its own session, and the profile the same everywhere.

**Independent Test**: Quickstart section 2, two browsers as Kari. Quickstart section 4, two phones.

- [X] T042 [P] [US5] Extend `apps/server/tests/integration/sign-in.test.ts`:
  - the same Microsoft account in two simulated browsers gives one user and two sessions (scenario 5.1);
  - ending one session leaves the other working (scenario 5.2);
  - a name and language changed in one browser are returned by `/api/me` in the other (FR-021, clarification 2).
- [X] T043 [US5] In `apps/web/src/session.tsx`, reload `/api/me` when the app becomes visible again (`visibilitychange`), so that a display name or language changed on another device is shown without a manual reload.

**Checkpoint**: multi-device use is proven in tests. Feature 3 builds on it.

---

## Phase 8: User Story 6 - The administrator has a page of their own (Priority: P3)

**Goal**: Only the administrator sees and can open the admin page. The server refuses everyone else.

**Independent Test**: Quickstart section 2, the `/admin` steps as Kari and as the administrator.

- [X] T044 [P] [US6] Extend `apps/server/tests/integration/access.test.ts`:
  - `GET /api/admin` gives `200` for the administrator and `403` for another user, also when called with `fetch` outside the app (scenario 6.3);
  - after `ADMIN_EMAIL` changes (a new app instance with new config), the former administrator gets `403` and the new one `200` (scenario 6.4, FR-025);
  - the administrator gets `forbidden` on a list action as a non-member (scenario 3.5, FR-026).
- [X] T045 [US6] Implement `GET /api/admin` in `apps/server/src/api/admin.ts` as an `admin` route, following contracts/http-api.md. It returns `{ ok: true }`.
- [X] T046 [US6] Implement the admin page in `apps/web/src/pages/admin-page.tsx`.
  - An `h1` and the "more will come" text, shown after `GET /api/admin` answers `200`.
  - "Not available" on `403`.
  - A React Aria `Link` to `/admin` in settings, only when `isAdmin` is true (scenarios 6.1 and 6.2).
  - Test in `apps/web/tests/admin-page.test.tsx`, with axe.

**Checkpoint**: all six stories work.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T047 [P] Write `apps/server/tests/integration/logs.test.ts`, following FR-033 and SC-008.
  - Capture pino's output through sign-ins, a rejected sign-in, the handoff with a code, a profile change and sign-outs.
  - Fail if the output contains the test email addresses, names, data-model.md `Session.token`, the handoff secret or the code.
- [X] T048 [P] Write `apps/web/tests/navigation.test.tsx`: focus moves to the `h1` on each route change, and the document title changes. Also check the offline notice: a network error shows it, and the user is not sent to `/sign-in`.
- [X] T049 [P] Update `README.md` and `apps/web/README.md`: sign-in, the fake Microsoft for local development (`pnpm --filter @muni/server dev:fake-microsoft`), and the pages.
- [X] T050 Run `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm test:integration` and `pnpm test:infra`, and fix everything until they pass (quickstart section 1).
- [X] T051 Main installation: once US2 is pushed (so the allowlist gate is live), set the Key Vault secrets (quickstart section 3, step 1), and run the deploy command with the running version so sign-in turns on. Commit the change that adds check 7 and the secret references (T030, T031) with the trailer `Upgrade-Note: Register the app at Microsoft (personal accounts only) and add the Key Vault secrets BETTER-AUTH-SECRET, MICROSOFT-CLIENT-ID, MICROSOFT-CLIENT-SECRET and ADMIN-EMAIL (and optionally ALLOWED-EMAILS) before updating. See docs/deployment.md.`. After the secrets are set, confirm that the pipeline's next deploy passes check 7 and the app reports healthy with sign-in available.
- [X] T052 Run quickstart section 3, steps 4 and 5, on the main installation: change the allowlist, and search the logs for personal data. The step that removes a secret is done in a temporary test installation, which is deleted afterwards.
  - Done 2026-12-11: the logs of the last 24 hours in `log-muni-prod` held no email address, name, sign-in code, token, cookie, public IP address or user agent (SC-008).
  - The allowlist change moved to feature 4 with ADR-024.
  - The test installation was skipped (validate only on the main installation): `secrets.bats` covers check 7 stopping, and check 7 stopped a real deploy on the main installation on 2026-12-10.
- [X] T053 Run quickstart section 4 on a real Android phone, including TalkBack. The iPhone rows, including VoiceOver, can wait until an iPhone is available: then record in research R3, under **iPhone result** with the iOS version and date, whether sign-in from the installed app came straight back or showed the code.
  - Done 2026-12-11 on Android with Chrome: signed in, still signed in after closing and reopening, and from the home screen.
  - TalkBack did not work on the test phone. The project owner dropped the manual TalkBack check from SC-009 (2026-12-11); NF-15 is unchanged.
  - The iPhone rows are pending until an iPhone is available.
- [X] T054 Update `docs/roadmap.md`. When every row of quickstart section 4 is done, set feature 2's status to Done. While the iPhone rows of T053 are pending, set it to "Done, iPhone check pending", and keep an open question for feature 2 that names what is unchecked: the iPhone parts of SC-001 and SC-009, and scenario 1.9. Also add any new open question found in T053.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: T001 blocks everything else.
- **Foundational (Phase 2)**: depends on T001. It blocks all user stories.
- **US1 (Phase 3)**: depends on Phase 2.
- **US2 (Phase 4)**:
  - T027 and T029 depend on US1's sign-in path (T022), because rejected sign-ins go through the same callback.
  - T028 and T030 to T032 (the deploy command) depend only on Phase 1 and can start at once.
- **US3 (Phase 5)**: depends only on Phase 2 (T015). It can run in parallel with US1.
- **US4 (Phase 6)**: depends on US1 (a signed-in user) and T037.
- **US5 (Phase 7)**: depends on US1 and US4 (profile changes to observe).
- **US6 (Phase 8)**: depends on US1 and on T015 for the `admin` access.
- **Polish (Phase 9)**: after the stories it checks. T051 needs T030 to T032 and all code.

### Within each story

Tests come first and must fail, then shared schemas, then the server, then the web app.

### Parallel opportunities

- **Phase 1**: T002 and T003.
- **Phase 2**: T005, T006, T007, T008 and T014 can run together. T012 and T017 can run in parallel once T004 is done.
- **Across stories**: US3 (T033 to T037) next to US1. The deploy command work in US2 (T028, T030 to T032) next to everything else.
- **Within stories**: every task marked [P].

## Parallel Example: User Story 1

```text
# Tests for US1 together:
T019 apps/server/tests/integration/sign-in.test.ts
T020 apps/server/tests/integration/handoff.test.ts
T021 apps/web/tests/sign-in-page.test.tsx

# Then the server and the web side can proceed side by side:
T022 → T023   (server: handoff plugin, then its page)
T024 → T025 → T026   (web: sign-in page, code entry, home page)
```

## Parallel Example: User Stories 2 and 3

```text
# Deploy command (US2) next to the access layer (US3):
T028 infra/tests/secrets.bats      T033 policy.test.ts
T030 infra/lib/secrets.sh          T034 routes.test.ts
T031 infra/main.bicep              T036 access/policy.ts
```

## Implementation Strategy

### MVP first

1. Phase 1 and Phase 2.
2. US1 (sign-in) and US3 (the access layer) together. Stop and validate against the fake Microsoft (quickstart section 2).
3. US2 (the allowlist gate and the deploy check). Sign-in is not turned on in the main installation before US2 is done: without the gate, anyone with a Microsoft account could create an account.

### Incremental delivery

- **Deploying**: every commit must pass `pnpm lint`, `pnpm build` and `pnpm test`, and pushes to `main` deploy. While the main installation has none of the sign-in secrets, check 7 deploys with sign-in turned off ([research R11](research.md#r11-running-without-sign-in-configured)), so pushing unfinished stories is safe. Set the secrets only after US2 is pushed (T051). Never set some secrets and not others: check 7 then stops every deployment.
- **After US2**: US4, US5 and US6 each add something visible and can be pushed one at a time.

## Notes

- [P] tasks touch different files and have no unfinished dependencies.
- The data-model.md fields that tasks cite: `User.email`, `User.emailVerified`, `User.name`, `User.image`, `User.language`, `User.registeredVia`, `User.lastActiveAt`; `Account.accessToken`, `Account.refreshToken`, `Account.idToken`; `Session.expiresAt`, `Session.confirmedAt`, `Session.ipAddress`, `Session.userAgent`; `SignInHandoff.id`, `.secretHash`, `.returnTo`, `.userId`, `.codeHash`, `.attempts`, `.expiresAt`, `.createdAt`.
- Mark each task `[X]` when it is done, and commit after each task or logical group.
