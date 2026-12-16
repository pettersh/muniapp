# Server

API, sign-in, real-time updates and push, written in TypeScript on Node.js with Hono. See [ADR-006](../../docs/adr/0006-server-in-typescript-on-nodejs.md) and [ADR-007](../../docs/adr/0007-sign-in-with-microsoft-and-google.md).

Today it serves the web app, `GET /health` and `GET /api/version` ([contract](../../specs/001-deployable-skeleton/contracts/http-api.md)), sign-in and access (feature 2), and the sync of lists, tasks and each user's My Day (features 3 and 5): `POST /api/sync/push`, `GET /api/sync/pull` and `GET /api/lists/:listId/completed` ([contract](../../specs/003-lists-and-tasks-offline/contracts/sync-api.md)). It writes a start record each time it starts.

## How sync works

Devices send changes, not rows. Each change is applied in its own transaction, sets only the fields it names, and is recorded by its ID, so a change sent twice is applied once (FR-030). Every write raises one version counter, and a pull returns the rows changed after the version the device last saw, in pages that never split one change's rows. A first pull leaves out deleted lists and tasks completed more than 30 days ago; older completed tasks are fetched a page at a time from the completed endpoint. Each change is checked by the access layer, with the list's membership, before it is applied.

My Day (feature 5) is one `my_day_item` row per user and task, changed with `myDay.add` and `myDay.remove`. Those rows go only to the user's own devices, and their live notice only to the user's own streams; a first pull brings only entries from the last two days. Leaving a list, being removed from it or deleting the account ends the user's entries for its tasks.

Reminders and push (feature 6) are one `reminder` row per user and task, changed with `reminder.set` and `reminder.remove`, and one `push_subscription` row per device, tied to its session. Reminder rows go only to the user's own devices. A timer in the always-running server ([ADR-026](../../docs/adr/README.md)) fires one second after each whole minute while the write gate is open, claims the due reminders, sends them through `web-push` and records the outcome (`sent`, `missed` or `skipped`). With no VAPID keys, push is off. Removing a member and deleting a list also send a notification to the people who lose access. Nothing personal is logged: no endpoints, keys, titles, list names or times.

## Contents

| Path | What it is |
| --- | --- |
| [src/main.ts](src/main.ts) | The start sequence: writer lease, restore, migrate, replicate, start record, listen. Drained mode and shutdown. |
| [src/app.ts](src/app.ts) | The Hono app: routes, static files, correlation ID and request log |
| [src/config.ts](src/config.ts) | Environment variables ([contract](../../specs/001-deployable-skeleton/contracts/runtime-config.md), with sign-in from [feature 2](../../specs/002-sign-in-and-access/contracts/runtime-config.md)) |
| [src/health.ts](src/health.ts) | Readiness and liveness for `/health` |
| [src/auth/](src/auth/) | Better Auth with Microsoft, the allowlist, and the sign-in handoff for the installed iPhone app ([contract](../../specs/002-sign-in-and-access/contracts/http-api.md)) |
| [src/access/](src/access/) | The access layer: the role table, the route registry, the actor and the origin check ([contract](../../specs/002-sign-in-and-access/contracts/access-layer.md)) |
| [src/admin/](src/admin/) | The admin page's logic: the users with their way in (`users.ts`), blocking and unblocking (`block.ts`) and the usage figures (`stats.ts`) |
| [src/api/](src/api/) | The `/api` routes: session status, me, admin and completed tasks |
| [src/push/](src/push/) | Sending web push (`send.ts`), the subscription routes `/api/push`, payloads, and the list notices |
| [src/reminders/](src/reminders/) | The timer that sends due reminders (`sender.ts`) |
| [src/sync/](src/sync/) | Push and pull: applying changes, recorded outcomes, and reading changed rows |
| [src/db/](src/db/) | SQLite with Drizzle, the migrations runner, and the write gate that every write goes through |
| [src/storage/](src/storage/) | The writer lease on Blob Storage ([ADR-020](../../docs/adr/0020-single-writer-with-a-blob-lease.md)) and Litestream as a child process |
| [src/telemetry.ts](src/telemetry.ts) | OpenTelemetry, loaded with `node --import` before the app |
| [drizzle/](drizzle/) | Generated migrations |
| [litestream.yml.template](litestream.yml.template) | Litestream's configuration, rendered at start |
| [scripts/fake-microsoft.ts](scripts/fake-microsoft.ts) | A fake Microsoft sign-in for local development and the integration tests |
| [scripts/install-litestream.sh](scripts/install-litestream.sh) | Downloads the pinned Litestream for the integration tests |
| [scripts/seed-completed.ts](scripts/seed-completed.ts) | Adds many completed tasks to a list, for the speed check of the completed section (SC-005) |
| [scripts/seed-open-tasks.ts](scripts/seed-open-tasks.ts) | Adds 5 lists with 1,000 open tasks for a user, some starred or due, for the speed checks of the smart lists (feature 5 SC-008, SC-012) |

## Run and test

```sh
pnpm --filter @muni/server dev                # with BACKUP_MODE=none from the root .env
pnpm --filter @muni/server test               # unit tests
pnpm --filter @muni/server test:integration   # against Azurite in Docker; run pnpm build first
pnpm --filter @muni/server db:generate        # after changing src/db/schema.ts
pnpm --filter @muni/server seed:completed --list <list ID> --count 5000 --older 300
                                              # completed tasks in DATABASE_PATH, with the server stopped
pnpm --filter @muni/server seed:open-tasks --user <user ID or email> --count 1000
                                              # open tasks in 5 new lists, with the server stopped
```

Every database write must go through the write gate in [src/db/write-gate.ts](src/db/write-gate.ts), so that only the instance that holds the writer lease writes.
