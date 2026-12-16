# Contract: HTTP endpoints (feature 2)

This adds to [feature 1's HTTP contract](../../001-deployable-skeleton/contracts/http-api.md). `/health`, `/api/version` and static files stay public and unchanged.

## Shared rules

- **Schemas**: request and response bodies are Zod schemas in `packages/shared/src/api/`. The server validates every request body with them (SV-04).
- **Access**: every `/api` route outside `/api/auth/*` declares its access as `public`, `signedIn` or `admin` ([access-layer.md](access-layer.md)). A route without a declaration fails a test.
- **Errors**: refusals use these bodies, and never echo input:

  | Status | Body | When |
  | --- | --- | --- |
  | `400` | `{ "error": "invalid", "issues": [{ "path": "displayName", "code": "too_big" }] }` | The body does not match the schema |
  | `401` | `{ "error": "not_signed_in" }` | No session, an expired session, or an unconfirmed one (FR-032) |
  | `403` | `{ "error": "forbidden" }` | Signed in, but not allowed (FR-032) |
  | `403` | `{ "error": "invalid_origin" }` | A change from another site (SV-06) |
  | `415` | `{ "error": "unsupported_media_type" }` | A change whose body is not `application/json` |
  | `503` | `{ "error": "sign_in_not_configured" }` | `/api/auth/*` when sign-in secrets are missing ([R11](../research.md#r11-running-without-sign-in-configured)) |
  | `503` | `{ "error": "unavailable" }` | A write on an instance that does not hold the writer lease |

- **CSRF**: every `POST`, `PUT`, `PATCH` and `DELETE` must carry `Origin` equal to the origin of `APP_URL`. Without `Origin`, `Sec-Fetch-Site: same-origin` is accepted instead. Otherwise the server answers `403 invalid_origin` ([R9](../research.md#r9-csrf-and-origin-checks)).
- **Cookies**:

  | Cookie | Attributes | Lifetime |
  | --- | --- | --- |
  | `__Secure-better-auth.session_token` (`better-auth.session_token` on plain-HTTP localhost) | HttpOnly, Secure, SameSite=Lax, Path=/ | `Max-Age` 90 days, renewed when the session is refreshed |
  | `__Secure-muni.handoff` | HttpOnly, Secure, SameSite=Lax, Path=/api/auth (widened from `/api/auth/handoff` in feature 7b, so the sign-in callback can see it) | `Max-Age` 600 |

- **Caching and privacy**: every `/api` response is `Cache-Control: no-store`. The request log keeps only the route pattern, status and duration (feature 1). Paths with handoff IDs are logged by their pattern.

## App pages

`/sign-in`, `/`, `/settings` and `/admin` all serve `index.html`, and the web app decides what to show. Each page fetches its data through the endpoints below. Without a valid session, every page except `/sign-in` sends the user to `/sign-in?next=<path>`. `/admin` without the administrator role shows a "not available" message, and has no data to show.

`/manifest.webmanifest` is new and public. It sets `id: "/"`, `scope: "/"`, `start_url: "/"`, `display: "standalone"`, and the name. PWA-01 completes it in feature 8.

## Muni's endpoints

### `GET /api/session-status` (public)

Tells the sign-in page whether sign-in is available.

```json
{ "signIn": "available" }
```

| Field | Values |
| --- | --- |
| `signIn` | `available`, or `not_configured` when sign-in secrets are missing |

### `GET /api/me` (signedIn)

```json
{
  "id": "6f1c…",
  "displayName": "Kari Nordmann",
  "initials": "KN",
  "email": "kari@outlook.com",
  "language": "nb",
  "isAdmin": false
}
```

| Field | Notes |
| --- | --- |
| `language` | `nb`, `en` or `null` (no choice yet) |
| `isAdmin` | Computed for this request from `ADMIN_EMAIL` (FR-025) |

Feature 3b added the scope `User.Read` at sign-in and the field `picture`, the user's own profile picture, to this answer ([feature 3b contract](../../005-ux-update/contracts/me-api.md), ADR-025).

### `PATCH /api/me` (signedIn)

Body: any of these fields.

```json
{ "displayName": "Kari", "language": "en" }
```

| Field | Rule |
| --- | --- |
| `displayName` | Trimmed, then 1–50 code points (FR-019) |
| `language` | `nb` or `en` |

At least one field is required. On success the server answers `200` with the same body as `GET /api/me`.

### `GET /api/admin` (admin)

The admin page's data. In this feature it holds only what the page needs to show that it works:

```json
{ "ok": true }
```

Feature 7 fills it with the user overview (AD-02 to AD-05). Anyone but the administrator gets `403 forbidden` on every request (AD-01).

## Better Auth's endpoints (under `/api/auth`)

These are mounted from Better Auth 1.7. Only the endpoints below are used by the app. Other Better Auth endpoints answer as Better Auth defines them, and all of them pass the write gate and Better Auth's origin check.

| Method and path | Used for |
| --- | --- |
| `POST /api/auth/sign-in/social` | Starts sign-in. Body `{ "provider": "microsoft", "callbackURL": "/api/auth/handoff/complete?h=<id>", "errorCallbackURL": "/sign-in" }`. Answers `{ "url": "https://login.microsoftonline.com/consumers/…", "redirect": true }`, and the app sets `window.location` to `url` (SV-02). |
| `GET /api/auth/callback/microsoft` | Microsoft's redirect URI. Creates the user (if allowed) and an unconfirmed session, then redirects to the `callbackURL`. On error it redirects to `/sign-in?error=<code>`. |
| `POST /api/auth/sign-out` | Signs out this device (FR-009) |
| `POST /api/auth/revoke-sessions` | Signs out on all devices, including this one (FR-009) |

**Error codes** shown on the sign-in page:

| `error` | Shown as |
| --- | --- |
| `not_invited` | You need an invitation from someone who uses Muni (FR-012) |
| `personal_accounts_only` | Only personal Microsoft accounts can be used (FR-001) |
| `email_not_found` | Your Microsoft account has no email address that Muni can use |
| `access_denied` | Sign-in was cancelled |
| `state_not_found`, `state_mismatch`, `invalid_code`, `handoff_expired` | The sign-in took too long or was interrupted. Try again. |
| anything else | Sign-in failed. Try again. |

### The sign-in handoff ([R3](../research.md#r3-sign-in-in-the-app-installed-on-the-home-screen-of-an-iphone))

These are Muni endpoints, built as a Better Auth plugin so that they can create sessions.

#### `POST /api/auth/handoff/start`

Body:

```json
{ "returnTo": "/settings" }
```

`returnTo` must start with `/` and not with `//`; otherwise `/` is used.

The server creates a handoff and sets the `muni.handoff` cookie. Answer:

```json
{ "handoffId": "b7e2…" }
```

#### `GET /api/auth/handoff/complete?h=<id>`

Better Auth's callback redirects here. The answer depends on where the callback landed:

| Case | Answer |
| --- | --- |
| The `muni.handoff` cookie matches `h` | Confirms the session, deletes the handoff, clears the cookie. Answers `302` to `returnTo`. |
| No matching cookie, and the handoff is valid | Ties the handoff to the user, deletes the session in this cookie store, and makes a code. Answers `200` with a small server-rendered HTML page in the user's language that shows the 6-digit code, says to go back to Muni and type it, warns not to share it, and has a Close button. The page has `lang`, an `h1`, and the code read digit by digit by screen readers. |
| The handoff is missing or expired | Answers `302` to `/sign-in?error=handoff_expired` |
| No session (Better Auth failed earlier) | Answers `302` to `/sign-in?error=…` |

#### `GET /api/auth/handoff/status`

The app calls this with the cookie when it becomes visible again during a sign-in.

```json
{ "state": "code_needed" }
```

| `state` | Meaning |
| --- | --- |
| `waiting` | The callback has not happened yet |
| `code_needed` | The callback landed elsewhere; show the code field |
| `none` | No handoff, or it expired. The app checks `/api/me`. |

#### `POST /api/auth/handoff/redeem`

Body:

```json
{ "code": "482913" }
```

The code is exactly 6 digits.

| Case | Answer |
| --- | --- |
| The right code, within 10 minutes, with the cookie | `200 { "ok": true }`. Sets the session cookie for a new confirmed session, deletes the handoff, and clears the handoff cookie. |
| A wrong code | `400 { "error": "wrong_code", "attemptsLeft": 3 }` |
| The fifth wrong code, or an expired handoff | `400 { "error": "handoff_expired" }`, and the handoff is deleted |
| No cookie | `401 { "error": "not_signed_in" }` |
