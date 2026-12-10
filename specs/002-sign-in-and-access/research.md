# Research: Sign-in and access

Decisions made while planning feature 2, with their sources. Better Auth facts were checked against the published packages of **better-auth 1.7.30** (2026-12-07): the `better-auth` dist and the `@better-auth/core` source. iPhone facts come from the sources listed in R3.

## R1. Sign-in library and how it is mounted

**Decision**: Better Auth 1.7.x (ADR-007), mounted on the existing Hono app at `/api/auth/*` with `app.all("/api/auth/*", (c) => auth.handler(c.req.raw))`, before the `/api/*` not-found route. `baseURL` is `APP_URL`, which makes the app's own origin the only trusted origin. `secret` comes from `BETTER_AUTH_SECRET`. The Better Auth CLI is now the npm package `auth` (`pnpm dlx auth@latest generate`); its output is copied into `apps/server/src/db/schema.ts` and migrated with drizzle-kit like the start records.

**Rationale**: ADR-007 chose Better Auth. It has a Hono integration, a Drizzle adapter for SQLite, a Microsoft provider, rolling sessions and session revocation built in.

**Alternatives considered**: none; the library is decided in ADR-007.

## R2. Microsoft: personal accounts only, name and email only

**Decision**:

- `socialProviders.microsoft` with `tenantId: "consumers"`. Better Auth then rejects any ID token whose `tid` is not the personal-account tenant (`9188040d-6c67-4c5b-b112-36a304b66dad`) and checks the issuer. Work and school accounts cannot sign in at all: Microsoft's own page refuses them.
- `disableDefaultScope: true` with `scope: ["openid", "profile", "email"]`, and `disableProfilePhoto: true`. The defaults would also ask for `User.Read` and `offline_access`, and fetch the profile photo from Microsoft Graph. AC-01 allows only name and email.
- `mapProfileToUser` sets `image: undefined` and `emailVerified: true`, and takes the display name from `name`. If `name` is empty, it uses the part of the email address before `@`. The name is cut to 50 characters (FR-019).
- `user.validateUserInfo` checks again that `tid` is the personal-account tenant, as defence in depth. It returns `{ error: "personal_accounts_only" }`, which redirects to the error page with that code. `mapProfileToUser` must not be used as a gate: if it throws, the user gets a bare 500 instead of a redirect.
- An ID token without an email address gives Better Auth's `email_not_found` error. The sign-in page shows a message for it.
- The app registration in Microsoft Entra is for **personal Microsoft accounts only**. Its redirect URI is `https://<domain>/api/auth/callback/microsoft`.

**Rationale**: With `common`, a work account could reach our callback. A tenant administrator controls the email addresses of work accounts, so with automatic account linking (spec clarification 3) a work account could claim a personal user's address and be linked to that user. `consumers` closes that door at Microsoft, where Microsoft has checked that the person owns the address.

**Consequence for the spec**: acceptance scenario 1.7 is met by Microsoft's own page, not by a message from Muni. The spec is updated to say the refusal may come from Microsoft.

**Alternatives considered**: `common` with our own `tid` check. It would show our own message, but it opens the linking hole described above.

## R3. Sign-in in the app installed on the home screen of an iPhone

This answers the roadmap's open question for feature 2.

**Finding**:

- **Leaving the app**: when an installed web app on iPhone navigates to another origin, such as Microsoft's sign-in page, iOS opens it in an in-app Safari sheet (Safari View Controller). This has been documented since iOS 12, for example in WWDC23 session 10120 and on firt.dev.
- **Coming back**: older documentation (web.dev "Learn PWA: Windows") says the sheet closes and the app window loads the URL once the navigation comes back inside the app's scope. Field reports from September to December 2026 say otherwise: the callback runs **inside the sheet**, which has its own cookie storage, so the session cookie lands there and the app stays signed out (FlashCardApp PR #19, bulwarkmail issue #1267, wynteam PR #663). No source confirms either behaviour for iOS 18 or 26.
- **Installing**: since iOS 17.2, the cookies are copied from Safari once, when the user adds the app to the home screen (WebKit blog, Safari 17.2). After that the two cookie stores are separate.
- **Android**: Chrome on Android shares cookies between Chrome and the installed app, and the redirect comes back into the app window, so the problem does not occur there.
- **Better Auth's state cookie**: with the default `database` state strategy, Better Auth also checks a `state` cookie set in the browser that started the sign-in (`dist/state.mjs`). If the callback runs in the sheet, that cookie is missing, and the callback fails with `state_mismatch` before any session exists.

**Decision**: a **sign-in handoff** that works wherever the callback lands.

1. Before the redirect, the app asks the server to start a handoff. The server stores a handoff row with a hash of a random secret, the page to return to, and an expiry 10 minutes ahead. It puts `id.secret` in a short-lived cookie, `muni.handoff` (HttpOnly, Secure, SameSite=Lax, 10 minutes), in the app's own cookie store.
2. The app starts Better Auth's sign-in with `callbackURL = /api/auth/handoff/complete?h=<id>`. Better Auth runs with `account.skipStateCookieCheck: true`. The state itself is still kept in the database, is single-use, expires after 10 minutes, and carries the PKCE verifier, so the callback still only accepts a code from a flow this server started.
3. Every session Better Auth creates starts **unconfirmed**: `session.additionalFields.confirmedAt` is null. The access layer treats an unconfirmed session as no session.
4. `GET /api/auth/handoff/complete?h=<id>` then decides:
   - **Same cookie store** (browsers, Android, and iPhone if the sheet hands back): `muni.handoff` is present and matches `h`. The server confirms the session, deletes the handoff, clears the cookie, and redirects to the page the user wanted.
   - **Other cookie store** (the iPhone sheet): `muni.handoff` is missing. The server ties the handoff to the user, makes a 6-digit code (stored as a hash), and **deletes the session in this cookie store**. It then shows a page that says "Go back to Muni and enter this code", in Norwegian or English, and offers a Close button that tries `window.close()`.
5. When the app becomes visible again with a handoff in progress, it asks `GET /api/auth/handoff/status`. When the status is `code_needed`, it shows a field for the code. `POST /api/auth/handoff/redeem` checks the cookie, the code, the expiry, and at most 5 attempts. It then creates a confirmed session and sets the session cookie in the app's own store.

The handoff endpoints are a small Better Auth plugin (`createAuthEndpoint`). That gives them the context Better Auth needs to create a session and set its cookie (`internalAdapter.createSession`, `setSessionCookie`).

**Security**:

- **Turning off the state cookie check**: this re-opens *login CSRF*, where an attacker gets a victim's browser signed in to the attacker's account. The confirmation gate closes it again. A session only counts once it is confirmed, and confirming needs either the handoff cookie set in the same browser or a code typed into the app that holds that cookie.
- **A forged link**: if an attacker sends a victim a sign-in link the attacker started, the victim's sign-in ends on the code page. The code is useless without the attacker's handoff cookie, unless the victim is tricked into giving the code to the attacker. That residual phishing risk is accepted for a small circle of users, and the code page warns not to share the code.
- **Guessing the code**: 6 digits, 5 attempts per handoff and 10 minutes give at most a 5 in 1,000,000 chance.

**Test on a real iPhone later**: the project owner tests on Android first. When an iPhone is available, signing in from the installed app (iOS 18 or newer) shows whether the callback comes straight back or the code appears, and the result is recorded here. The handoff is built either way: if the sheet does hand back to the app, the code path stays as a fallback that costs nothing when it is not used.

**Consequences**:

- A minimal web app manifest (`display: standalone`, `scope: "/"`, `id: "/"`) is added in this feature, so that the installed app can be tested. PWA-01 completes it in feature 8.
- ADR-007's consequence "Redirects work in an installed PWA on iPhone" turns out to need this handoff. The decision itself (redirects, the server handles sign-in, a session cookie) is unchanged, so no new ADR is needed.

**Alternatives considered**:

- **Plain redirect only**: fails on iPhone according to the 2026 field reports.
- **`window.open`**: returns null in iOS web apps (web.dev).
- **Relying on the iOS 17.2 cookie copy**: only helps someone who signs in in Safari before installing, and only once.
- **Passkeys**: would replace Microsoft sign-in, which goes against ADR-007.

## R4. Sessions: 90 days from last use, sign out, sign out everywhere

**Decision**:

- `session.expiresIn = 90 days` and `session.updateAge = 1 day`. Better Auth moves the expiry forward when a session is used and more than a day has passed since the last refresh. So the 90 days count from the last use, to the day (spec clarification 1). The cookie's `Max-Age` follows the expiry; giving it one avoids an iOS 17 bug where cookies without an expiry are lost (WebKit bug 272325).
- `session.cookieCache` stays off, which is the default. Every request then reads the session row, so signing out everywhere takes effect at the next request (spec scenario 4.6).
- The refresh only happens when the session is read through `auth.api.getSession`. The access layer calls it with `returnHeaders: true` and passes the `set-cookie` header on.
- **Sign out**: Better Auth's `POST /api/auth/sign-out` deletes the current session row and clears the cookie.
- **Sign out on all devices**: `POST /api/auth/revoke-sessions` deletes all of the user's sessions, including the current one, and clears the cookie.
- Session rows also store `ipAddress` and `userAgent` by default. Both are cleared in `databaseHooks.session.create.before`, since nothing uses them (NF-13).

**Alternatives considered**: a fixed 90 days from sign-in, which was rejected in clarification.

## R5. Who may create an account

**Decision**:

- `databaseHooks.user.create.before` normalises the email address (trim, lower case). It then compares it with `ADMIN_EMAIL` and the allowlist, `ALLOWED_EMAILS`.
- **Match**: it returns `{ data: { registeredVia: "admin" | "allowlist" } }`.
- **No match**: it throws `new APIError("FORBIDDEN", { code: "not_invited" })`. Better Auth then redirects to the error URL with `error=not_invited`. The `code` must be set: without it, the user gets a JSON error instead of a redirect.
- **Invitations** come in feature 4, as a third branch in the same hook.
- **Linking**: when an existing user is linked to a new sign-in account (R6), the user create hook is not called, so the allowlist is not checked again (spec edge case).
- **Allowlist parsing**: entries are split on commas, semicolons and whitespace; empty entries are dropped. An entry without exactly one `@` is dropped and counted, and the server logs the count of invalid entries at start (never the entries themselves).
- **Administrator**: `isAdmin` is computed on each request as `normalise(user.email) === normalise(ADMIN_EMAIL)` (FR-025). It is not stored.

**Rationale**: the hook is the one point every new user passes. A throw with a `code` gives the redirect and message the spec asks for. Nothing about the rejected person is written, because the user row is never created and the hook logs only `{ outcome: "rejected", reason: "not_invited" }`.

## R6. Linking a new sign-in account to an existing user

**Decision**: `account.accountLinking = { enabled: true, trustedProviders: ["microsoft"] }` (spec clarification 3).

**How it works**: Better Auth links implicitly only when two things hold: the provider is trusted or says the email is verified, *and* the existing user has `emailVerified = true`. Microsoft rarely sends `email_verified`, so Microsoft is listed as trusted. Users are created with `emailVerified: true` (R2), because `consumers` accounts have addresses that Microsoft has checked.

**Consequences**:

- Linking creates an `account` row and calls `validateUserInfo` with `action: "link-account"`, so the personal-account check in R2 also applies to links.
- When Google sign-in comes (AC-02), whether to trust Google's `email_verified` is decided then.

## R7. Keeping Microsoft's data out of the database

**Decision**:

- **Tokens**: Better Auth stores Microsoft's access, refresh and ID tokens on the `account` row in plain text. Muni never uses them. `databaseHooks.account.create.before` and `update.before` set them to null, and `account.updateAccountOnSignIn` stays on, so a sign-in also clears tokens from older rows.
- **Picture**: the `image` column cannot be removed, because Better Auth's schema check requires it. It stays null: `disableProfilePhoto` is set, `mapProfileToUser` returns no image, and a `user.update.before` hook strips `image` from every update.
- **Display name**: `overrideUserInfoOnSignIn: true` keeps the email address up to date when it changes at Microsoft (spec edge case). The same `user.update.before` hook strips `name` from updates made during a sign-in callback, so the name the user chose is kept (FR-018).

**Rationale**: NF-13 (collect only what is needed) and AC-01.

## R8. Every write through the write gate

**Decision**: Better Auth gets a wrapped Drizzle adapter. The wrapper is a function `(options) => DBAdapter` that calls `drizzleAdapter(db, { provider: "sqlite", schema })` and runs every writing method through `WriteGate.run`: `create`, `update`, `updateMany`, `delete`, `deleteMany`, `consumeOne` and `incrementOne`. It also wraps `transaction`, including the adapter it hands to its callback. IDs are UUIDs made in the app (`advanced.database.generateId: "uuid"`, ADR-011). Better Auth's rate limit uses memory storage, so it does not write to the database.

**Verify**: an integration test checks that Better Auth's schema check still runs with the wrapper. If it does not, the test runs the check directly at start.

**Rationale**: ADR-022 requires that every write goes through the write path that checks the writer lease. Without the wrapper, a draining instance could create sessions.

**Alternatives considered**: `databaseHooks` only. They cover the four core tables, but not deletes made outside them, and they do not make it impossible to forget a model.

## R9. CSRF and origin checks

**Decision**: two layers.

- **Better Auth's endpoints**: Better Auth's own check requires `Origin` (or `Referer`) to be the app's origin on every state-changing request that carries cookies. The sign-in endpoints also block cross-site navigations using Fetch Metadata.
- **Muni's own `/api/*` endpoints**: Muni's middleware rejects any `POST`, `PUT`, `PATCH` or `DELETE` unless `Origin` equals the origin of `APP_URL`. If `Origin` is missing, `Sec-Fetch-Site: same-origin` is accepted instead. Bodies must be `application/json`, so a plain HTML form cannot send them.
- The session cookie is `SameSite=Lax`.

**Rationale**: SV-06. Checking the origin needs no token handling in the app, and Hono's built-in `csrf()` middleware only checks form content types.

## R10. Configuration, secrets and the deploy command

This answers the roadmap's other open question for feature 2.

**Decision**:

- **Secrets** live in Key Vault under these names:
  - Required for sign-in: `BETTER-AUTH-SECRET`, `MICROSOFT-CLIENT-ID`, `MICROSOFT-CLIENT-SECRET`, `ADMIN-EMAIL`
  - Optional: `ALLOWED-EMAILS`

  The administrator and the allowlist are personal data, so they are kept as secrets (feature 1 FR-005).
- **Container app**: it references each secret by URL without a version (`keyVaultUrl` with the managed identity), so a new revision always reads the latest value. Each is passed as an environment variable of the same name with `_` for `-`. `APP_URL` is set by the template: `https://<customDomain>` once the domain is bound, otherwise `https://<app>.<environment default domain>`.
- **The deploy command checks the secrets first.** It lists the secrets in the vault through Azure Resource Manager, which returns names and timestamps but never values. The deploy identity already has Contributor, which allows this; reading values would need a data-plane role it does not have.
  - **Existing installation, a required secret missing**: the command stops with exit code 1 and changes nothing. It names the missing secrets and prints the `az keyvault secret set` commands. This protects an update that needs secrets which have not been added yet.
  - **New installation** (no Key Vault yet), or nothing ever set: the command deploys without the sign-in secrets and prints what to set next. The app starts with sign-in turned off (R11).
  - **Optional secret** (`ALLOWED-EMAILS`): referenced only when it exists, since an empty Key Vault secret cannot be stored.
- **Changing a secret**, such as the allowlist, takes effect by running the deploy command again. The command passes a *secrets stamp* to the template: a hash of each secret's name and its last-updated time. The stamp is set as the environment variable `MUNI_SECRETS_STAMP`, so a changed secret gives a new revision that reads the new values. An unchanged stamp gives no new revision. This meets AC-12 (no code change, no build) and SC-006 (under 10 minutes).
- **The operator** needs the role *Key Vault Secrets Officer* on the vault to set secrets. The guide shows how an Owner of the resource group assigns it to themselves. The pipeline's deploy identity does not get it.
- **Upgrade note**: the commit that adds sign-in carries an `Upgrade-Note:` trailer that says to register the app at Microsoft and add the secrets before updating.

**Rationale**: feature 1 research R8 found that a revision referencing a missing Key Vault secret fails to start. Checking through Resource Manager needs no new role for the deploy identity and never reads a secret value.

**Alternatives considered**:

- Reading Key Vault from the app at runtime: changing the allowlist would need no new revision, but ADR-008 already accepts that it does, and the app would gain a dependency on Key Vault.
- Restarting the revision with `az containerapp revision restart`: this is a second command to remember, and it does not check anything.

## R11. Running without sign-in configured

**Decision**: if `BETTER_AUTH_SECRET`, `MICROSOFT_CLIENT_ID` or `MICROSOFT_CLIENT_SECRET` is missing, the server still starts, with sign-in turned off:

- `/api/auth/*` answers `503 { "error": "sign_in_not_configured" }`.
- `GET /api/session-status` (public) reports `{ "signIn": "not_configured" }`, and the sign-in page shows "Sign-in is not set up yet" in place of the button.
- Every protected endpoint answers 401 as usual.
- The server logs one warning at start that names the missing variables, never their values.
- `/health` stays healthy, so a first deployment can finish.

If `ADMIN_EMAIL` is missing, sign-in works, but nobody is the administrator, and only the allowlist can create accounts.

**Rationale**: the spec's edge case "Missing sign-in secrets", and a new installation, which has no secrets on its first deployment.

## R12. A fake Microsoft for tests and local development

**Decision**:

- The integration tests run a small fake of Microsoft's authorize and token endpoints (`apps/server/tests/support/fake-microsoft.ts`), and point Better Auth at it with the provider's `authority` option.
- The fake issues ID tokens with chosen `tid`, `oid`, `email` and `name` claims.
- The authority comes from the variable `MICROSOFT_AUTHORITY`. The server refuses any value other than the default when `NODE_ENV=production`.
- `pnpm dev` can run the same fake (`pnpm --filter @muni/server dev:fake-microsoft`). It shows a page where the developer picks an email address, so sign-in can be developed without a Microsoft app registration.

**Rationale**: tests must not depend on Microsoft (and SV-05 tests run on every change). Better Auth decodes the ID token it receives over the back channel from the token endpoint, so a fake token endpoint is enough.

## R13. The access layer

**Decision**: `apps/server/src/access/` holds three parts.

- **The policy**: a pure function `decide(actor, action, target) → allow | deny(reason)`, where `reason` is `not_signed_in` or `forbidden`.
  - The actions are the role table in section 3 of the requirements: `list.view`, `task.create`, `task.update`, `task.complete`, `task.delete`, `list.update`, `member.invite`, `member.remove`, `list.delete`, `list.transferOwnership` and `list.leave`, plus `admin.view` and `profile.update`.
  - The policy reads list roles through a `MembershipLookup` interface, `(userId, listId) => "owner" | "editor" | null`. Feature 3 provides the version that reads the database; the tests use one held in memory.
- **The actor**: a Hono middleware reads the session through Better Auth once per request. It builds `actor = { userId, isAdmin } | null`, where an unconfirmed session (R3) gives null.
- **Declared routes**: every route under `/api` is registered through `protectedRoute(app, { method, path, access, handler })`, where `access` is `"public"`, `"signedIn"`, `"admin"` or `{ list: action, listId: (c) => string }`.
  - A test lists all of Hono's routes and fails if any `/api` route outside `/api/auth/*` was registered without a declaration. That is how SV-03's "one layer for every request" is enforced.
  - Feature 4's real-time messages call the same `decide` function.

**Tests (SV-05)**: one table-driven test with every action against owner, editor, non-member, administrator (as non-member), and no session. Its expected values are copied from the role table in requirements section 3. A second test sends requests through Hono for each declared route, with no session, an unconfirmed session, a user and the administrator.

**Rationale**: SV-03, SV-05, constitution principle II. With lists not built yet, the role rules are tested against the policy, which is the part feature 3 reuses unchanged.

## R14. Validation with shared schemas

**Decision**:

- The request and response shapes live as Zod schemas in `packages/shared/src/api/`: `me.ts`, `session-status.ts` and `handoff.ts`.
- The display name is `z.string().trim().min(1).max(50)`, counted in Unicode code points with `[...value].length`, so an emoji counts as one character.
- The language is `z.enum(supportedLanguages)`.
- A small `validateJson(schema)` helper in the server answers `400 { "error": "invalid", "issues": [{ "path", "code" }] }`. It never echoes the input back.

**Rationale**: SV-04, constitution IV.

## R15. Web app: routing, components and language

**Decision**:

- **Routing**: React Router 7 in declarative mode (`BrowserRouter`), with the routes `/sign-in`, `/`, `/settings` and `/admin`. It is a common choice that will also carry lists in feature 3. On each route change, focus moves to the page's `h1` and the title is updated, so screen readers announce the new page.
- **Components**: `react-aria-components` (constitution V) for `Button`, `Form`, `TextField`, `RadioGroup` (language), `Link`, and `AlertDialog` (to confirm "Sign out on all devices").
- **Messages**: shown in an element with `role="alert"` or `role="status"`, so screen readers read them when they appear (FR-035).
- **Language** (spec clarification 2):
  - The app uses `user.language` when it is set, and otherwise the device language (feature 1's `pickLanguage`).
  - Choosing a language sends `PATCH /api/me` and switches i18next at once.
  - The last known account language is also kept in `localStorage`, so the sign-in page after a sign-out uses it.
- **Offline**:
  - A failed network request (not a 401) shows "You are offline" and does not sign the user out.
  - Sign-in when offline shows "Sign-in needs a connection".

**Alternatives considered**:

- **TanStack Router**: more than needed.
- **A hand-written router**: focus handling and history edge cases for no gain.

## R16. Last active

**Decision**:

- `user.lastActiveAt` is set when a session is created or refreshed, in `databaseHooks.session.create.after` and `update.after`. That is at most once a day per device, because of `updateAge` (R4).
- Feature 7 (AD-02) shows it.

**Rationale**: it needs no extra write on each request.

## R17. Limiting sign-in attempts

**Finding**: Better Auth limits requests per client IP address, but by default only when `NODE_ENV=production`. Its default rules allow 100 requests per 10 seconds, and 3 per 10 seconds on `/sign-in*`. It takes the address from `x-forwarded-for`. It ignores a header that holds several addresses unless trusted proxies are configured, and then has no address to count by. Behind the Container Apps ingress, `x-forwarded-for` can hold more than one address.

**Decision**:

- `rateLimit.enabled: true` in every environment, so the tests run with the same limits as production.
- Storage in memory. It resets when the app restarts, which is acceptable for one replica (ADR-023), and it never writes to the database.
- Configure Better Auth's client IP options (header `x-forwarded-for`, with the ingress as the trusted proxy), so that the address counted is the visitor's, as the ingress adds it.
- An integration test checks that two addresses are counted apart. In the test installation, a request log at debug level checks once which form `x-forwarded-for` takes behind the ingress. That log is removed afterwards and never kept, since IP addresses are personal data.
- The addresses live only in memory, and are never logged or stored (OB-02, NF-13).

**Rationale**:

- Without this, either every visitor shares one count, so 3 family members signing in within 10 seconds would block each other, or nothing is limited at all.
- 3 sign-in starts per 10 seconds per address is enough for a household, and slows down guessing.
- The handoff code has its own limit of 5 attempts per handoff (R3).

**Alternatives considered**: storing the counts in the database. Counts would survive restarts, but every sign-in attempt would write, and nothing is gained for one replica.
