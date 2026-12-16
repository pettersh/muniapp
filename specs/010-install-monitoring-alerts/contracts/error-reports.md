# Contract: error reports from the app

How the web app reports unexpected errors to the server (OB-03, spec US8, FR-010 to FR-014). Decisions in [research R5](../research.md#r5-error-reports-what-is-caught-what-is-kept) and [R6](../research.md#r6-where-the-device-keeps-install-state-and-queued-error-reports).

## What the app catches

| Source | How | `source` |
| --- | --- | --- |
| An uncaught error | `window` `error` event | `error` |
| A failed promise nothing handled | `window` `unhandledrejection` event | `rejection` |
| An error while React renders | a root error boundary around `<App>`, which shows a short "Something went wrong" page with "Reload" | `render` |

Not caught, by design:

- errors the app already handles and shows, such as `OfflineError` and `ApiError` from `api.ts`;
- errors from browser extensions and other origins: an `error` event without a `filename` on the app's own origin is ignored;
- `ResizeObserver loop` warnings, which browsers report as errors and which do no harm;
- errors inside the reporter itself (FR-014): the reporter wraps all its work in `try`, and never reports its own failures.

## The report

Shared schema `clientErrorReport` in `packages/shared/src/api/client-errors.ts`. Every field is checked on the server with the same schema (constitution IV).

| Field | Type | Rule |
| --- | --- | --- |
| `source` | `error`, `rejection`, `render` | |
| `kind` | string, 1–60 | The error's `name`, such as `TypeError`. Only letters, digits, `_`, `.` and `$`; anything else becomes `Error` |
| `message` | string, 0–200 | The message after `scrubErrorMessage` (below) |
| `frame` | string, 0–200 | The top stack frame in the app's own files: the file name under `/assets/` and `line:column`. Nothing from other origins |
| `route` | string, 1–100 | The page after `routeOf` (below), such as `/lists/:id/tasks/:id` |
| `platform` | `ios`, `android`, `desktop`, `other` | From the same detection as feature 6's `readSupport`, matching `devicePlatforms` |
| `installed` | boolean | Whether the app runs from the home screen ([R4](../research.md#r4-knowing-that-muni-is-installed)) |
| `firstAt`, `lastAt` | number (ms) | When it first and last happened |
| `count` | integer, 1–10 000 | How many times, merged on the device |

The request body is `{ reports: clientErrorReport[] }`, with 1 to 10 reports. The whole body is at most 16 KB.

### `scrubErrorMessage`

A shared function, run by the app before queueing and again by the server before logging. It replaces, in this order:

1. anything in quotes (`'…'`, `"…"`, `` `…` ``) with `‹text›`;
2. URLs with `‹url›`, and email addresses with `‹email›`;
3. UUIDs with `‹id›`, and runs of 6 or more digits with `‹n›`;
4. then cuts the result to 200 characters.

Error messages from the browser and the libraries name properties and types, such as `Cannot read properties of undefined (reading 'title')`. After the scrub, that becomes `Cannot read properties of undefined (reading ‹text›)`. User text reaches a message only inside quotes or as a value the code put there, so step 1 removes it (FR-011, OB-02). The unit tests feed it messages with task titles, list names, email addresses and tokens in every form found in the code.

### `routeOf`

Replaces each path segment that is a UUID with `:id`, removes the query and the fragment, and cuts to 100 characters. The app's paths have no other variable segments.

## `POST /api/client-errors`

| | |
| --- | --- |
| Access | `public`, so that errors on the sign-in page can be reported (US8 scenario 6). Declared through `protectedRoute`, and in the access table |
| Origin | The existing origin check for `/api/*` applies, so another site cannot post |
| Body | `{ reports: [...] }`, checked with the shared schema; a body over 16 KB is refused before parsing |
| Answers | `202` accepted; `400 invalid`; `413 too_large`; `429 rate_limited` |

### Limits

Counted in the server's memory, per instance, in fixed windows of 10 minutes:

| Who | Limit |
| --- | --- |
| A signed-in session | 20 reports (each with its count as 1) per 10 minutes |
| Without a session | 5 per 10 minutes for each client address, held only as a keyed hash in memory, never logged |
| The whole server | 200 per 10 minutes |

Beyond a limit, the server answers `429`, and the app drops that batch and does not retry it. The limits are kept in memory only; a restart resets them.

### What the server does with a report

For each accepted report, it writes one log line at `warn` level, message `client error`, with the report's fields, the release the server runs (`version`), and `signedIn: true|false`. It adds the report's `count` to `HealthCounters.clientErrors` ([data-model.md](../data-model.md#health-counters-healthcounters-per-instance)). It does not store reports in the database.

The log line goes to Application Insights as a trace, like every log line (ADR-014). The log scan of SC-006 covers it.

## The app's queue

The queue's rules are in [data-model.md](../data-model.md#queued-error-reports-localstorage-key-munierrors). The reporter is started in `main.tsx` before the app renders, so it also catches errors during start. It never calls `setOffline`: a failed send keeps the queue and says nothing, because error reporting must never change what the user sees.
