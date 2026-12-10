# ADR-020: Single writer with a blob lease

- **Status:** Superseded by ADR-022
- **Date:** 2026-12-09

## Context

The database is one SQLite file in the container (ADR-003), continuously copied to Blob Storage by Litestream (ADR-004). This is safe only if exactly one process writes the database and runs Litestream at a time. Litestream's documentation warns that two processes replicating to the same place can make the backup impossible to restore, and Litestream has no lock for Azure Blob Storage.

ADR-002 limits the app to one replica, but that does not ensure one writer. When feature 1 was planned ([research R1](../../specs/001-deployable-skeleton/research.md#r1-two-copies-of-the-app-can-run-at-once-during-a-deployment)), it turned out that:

- **During a deployment**, Container Apps keeps the old revision running until the new one is ready, and the replica limit applies to each revision. The old and the new version therefore run at the same time.
- **When the old version stops**: it gets its stop signal only after the new one is ready.
- **During platform maintenance**, extra replicas can also appear.
- **No setting** stops the old revision before the new one starts.

## Decision

- **Only the lease holder writes.** The server holds an exclusive lease on a blob next to the backup (`writer.lock`). Only the holder may write to the database, run migrations or run Litestream. The lease lasts 15 seconds and is renewed every 5 seconds.
- **A new instance takes over.** On start, it takes the lease, and breaks it if another instance holds it, then marks a handover as started. It waits until the old instance marks the handover complete, at most 45 seconds, before it restores the database and starts.
- **An instance that loses the lease drains.** It stops writes and Litestream at once (Litestream makes a final sync), marks the handover complete, and keeps serving reads but reports not ready until the platform stops it.
- **Losing the lease without a takeover means a restart.** If an instance has lost its lease and no other instance takes it within 60 seconds (for example after a network blip), its liveness check fails, and the platform restarts it.
- **No storage, no start.** An instance that cannot reach the lease blob or the backup when it starts does not start.

The server runs Litestream as a child process, so it can stop Litestream without stopping itself.

## Consequences

- At most one instance writes, also during deployments and platform maintenance.
- Nothing written before a handover is lost: the new instance restores only after the old one has made its final sync.
- Writes pause during a handover, typically for 10–20 seconds and at most about 60. Reads continue from the old instance. The web app's offline change queue (ADR-011) absorbs the pause.
- Starting needs Blob Storage to be reachable, which it must be anyway to restore the database.
- Every feature that writes data must go through the server's write path, which checks the lease, and must not write the database in any other way.
- The handover logic is critical and subtle, so it is tested with two instances against the Azure Storage emulator (Azurite) in CI.

## Alternatives considered

- **Deactivate the old revision before deploying:** an outage on every deployment, and it does not cover extra replicas during platform maintenance.
- **Let the new instance wait until the old lease expires:** deadlock, since the old instance is stopped only after the new one is ready.
- **Litestream's own lease wrapper:** exists only for S3.
- **A database outside the container**, such as Azure SQL or PostgreSQL: rejected in ADR-003 for cost and simplicity.
