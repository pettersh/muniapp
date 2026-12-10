# Contract: HTTP endpoints

Every endpoint in this feature is public and read-only. The response schemas are Zod schemas in `packages/shared/src/api/` (constitution IV). Every response carries the header `x-correlation-id` (OB-01).

## `GET /` and other paths without a file extension

Serves the web app's `index.html`. The placeholder page shows:

- the app name, Muni
- a short line saying the app is coming soon, from the translation files, in Bokmål or English by the browser's language
- the running version, from `/api/version`

The `<html lang>` attribute matches the language shown (FR-020).

Static files (`/assets/*`) are served with long cache headers. `index.html` is served with `no-cache`.

## `GET /api/version`

`200 OK`:

```json
{ "version": "muniapp-2026-12-09_1432" }
```

| Field | Type | Notes |
| --- | --- | --- |
| `version` | string, not empty | The value of `APP_VERSION`, or `dev` when running locally without it |

## `GET /health`

Used by the startup and readiness probes (OB-06).

| Status | When |
| --- | --- |
| `200 OK` | the database is restored, the migrations have run, the instance holds the writer lease, a test write to the database succeeds, and Litestream is running |
| `503 Service Unavailable` | any of those is not true, including while starting and in drained mode |

The body, in both cases:

```json
{
  "status": "ok",
  "version": "muniapp-2026-12-09_1432",
  "checks": {
    "restored": true,
    "writable": true,
    "writerLease": true,
    "replicating": true
  }
}
```

| Field | Values |
| --- | --- |
| `status` | `ok`, `starting` or `drained` |
| `checks` | each check `true` or `false` |

The body contains no hostnames, paths, errors with personal data, or secrets.

## `GET /health?probe=live`

Used by the liveness probe.

| Status | When |
| --- | --- |
| `200 OK` | the process is working, including while starting and in drained mode |
| `503 Service Unavailable` | only when the instance has been drained for 60 s and no other instance holds the writer lease now (not seen holding it for 15 s), so that the platform restarts it and it takes the free lease ([ADR-022](../../../docs/adr/0022-single-writer-with-a-blob-lease-and-revision-order.md), [research R23](../research.md#r23-a-takeover-by-an-older-revision)) |
