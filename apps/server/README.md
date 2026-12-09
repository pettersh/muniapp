# Server

API, sign-in, real-time updates and push, written in TypeScript on Node.js with Hono. See [ADR-006](../../docs/adr/0006-server-in-typescript-on-nodejs.md) and [ADR-007](../../docs/adr/0007-sign-in-with-microsoft-and-google.md).

Today it serves the web app, `GET /health` and `GET /api/version` ([contract](../../specs/001-deployable-skeleton/contracts/http-api.md)), and writes a start record each time it starts.

## Contents

| Path | What it is |
| --- | --- |
| [src/main.ts](src/main.ts) | The start sequence: writer lease, restore, migrate, replicate, start record, listen. Drained mode and shutdown. |
| [src/app.ts](src/app.ts) | The Hono app: routes, static files, correlation ID and request log |
| [src/config.ts](src/config.ts) | Environment variables ([contract](../../specs/001-deployable-skeleton/contracts/runtime-config.md)) |
| [src/health.ts](src/health.ts) | Readiness and liveness for `/health` |
| [src/db/](src/db/) | SQLite with Drizzle, the migrations runner, and the write gate that every write goes through |
| [src/storage/](src/storage/) | The writer lease on Blob Storage ([ADR-020](../../docs/adr/0020-single-writer-with-a-blob-lease.md)) and Litestream as a child process |
| [src/telemetry.ts](src/telemetry.ts) | OpenTelemetry, loaded with `node --import` before the app |
| [drizzle/](drizzle/) | Generated migrations |
| [litestream.yml.template](litestream.yml.template) | Litestream's configuration, rendered at start |
| [scripts/install-litestream.sh](scripts/install-litestream.sh) | Downloads the pinned Litestream for the integration tests |

## Run and test

```sh
pnpm --filter @muni/server dev                # with BACKUP_MODE=none from the root .env
pnpm --filter @muni/server test               # unit tests
pnpm --filter @muni/server test:integration   # against Azurite in Docker; run pnpm build first
pnpm --filter @muni/server db:generate        # after changing src/db/schema.ts
```

Every database write must go through the write gate in [src/db/write-gate.ts](src/db/write-gate.ts), so that only the instance that holds the writer lease writes.
