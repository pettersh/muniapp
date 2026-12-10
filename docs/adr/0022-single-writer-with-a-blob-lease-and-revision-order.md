# ADR-022: Single writer with a blob lease, in revision order

- **Status:** Accepted
- **Date:** 2026-12-10
- **Supersedes:** ADR-020

## Context

The database is one SQLite file in the container (ADR-003), continuously copied to Blob Storage by Litestream (ADR-004). This is safe only if exactly one process writes the database and runs Litestream at a time. Litestream's documentation warns that two processes replicating to the same place can make the backup impossible to restore, and Litestream has no lock for Azure Blob Storage.

ADR-002 limits the app to one replica, but that does not ensure one writer ([research R1](../../specs/001-deployable-skeleton/research.md#r1-two-copies-of-the-app-can-run-at-once-during-a-deployment)):

- **During a deployment**, Container Apps keeps the old revision running until the new one is ready, and the replica limit applies to each revision. The old and the new version therefore run at the same time.
- **When the old version stops**: it gets its stop signal only after the new one is ready.
- **During platform maintenance**, extra replicas can also appear.
- **No setting** stops the old revision before the new one starts.

ADR-020 solved this with a blob lease that a new instance takes over from the old one. Validating the main installation (quickstart Q6, [research R23](../../specs/001-deployable-skeleton/research.md#r23-a-takeover-by-an-older-revision)) caused a 10-minute outage that ADR-020 allowed:

1. A deployment started a new revision. It took the lease and started.
2. While the new revision was still starting, **Container Apps started a replica of the old revision again**. ADR-020 lets every starting instance take over, so the old revision took the lease from the new one, and the new one drained.
3. The platform then stopped the old revision for good. Nobody held the lease, and the drained new instance stayed drained: ADR-020 restarts a drained instance only if *nobody* has taken the lease since it drained, and someone had.

So "the newest instance wins" is wrong when the platform restarts an old revision, and a drained instance must not depend on a holder that may itself go away.

## Decision

- **Only the lease holder writes.** The server holds an exclusive lease on a blob next to the backup (`writer.lock`). Only the holder may write to the database, run migrations or run Litestream. The lease lasts 15 seconds and is renewed every 5 seconds. (Unchanged from ADR-020.)
- **Revisions are ordered by when they first start.** Each instance records its Container Apps revision (`CONTAINER_APP_REVISION`) in a list next to the lease (`writer.revisions`) the first time that revision starts, and records it as the holder's revision when it takes the lease. A revision that is not in the list yet is newer than all revisions in it. A rollback is a new revision, so it counts as newer, whatever version it runs.
- **A new instance takes over, unless a newer revision holds the lease.** On start, an instance takes the lease, and breaks it if another instance holds it, then marks a handover as started. It waits until the old instance marks the handover complete, at most 45 seconds, before it restores the database and starts. But if the holder's revision is newer than its own, it does not break the lease: it waits until the lease is free, and takes it only then. An instance without a revision (local development and tests) or a holder without one takes over as before.
- **An instance that loses the lease drains.** It stops writes and Litestream at once (Litestream makes a final sync), marks the handover complete, and keeps serving reads but reports not ready until the platform stops it. (Unchanged from ADR-020.)
- **A drained instance whose lease nobody holds restarts.** A drained instance keeps checking the lease. If it has been drained for 60 seconds and no other instance has held the lease for the last 15 seconds, its liveness check fails, and the platform restarts it. On start it takes the free lease. This covers both a network blip with no takeover, and a holder that took over and then stopped.
- **No storage, no start.** An instance that cannot reach the lease blob or the backup when it starts does not start. (Unchanged from ADR-020.)

The server runs Litestream as a child process, so it can stop Litestream without stopping itself.

## Consequences

- At most one instance writes, also during deployments and platform maintenance.
- Nothing written before a handover is lost: the new instance restores only after the old one has made its final sync.
- Writes pause during a handover, typically for 10–20 seconds and at most about 60. Reads continue from the old instance. The web app's offline change queue (ADR-011) absorbs the pause.
- An old revision that the platform starts again during a deployment waits instead of taking over. It never becomes ready, so its startup probe fails and the platform restarts or stops it; this is expected and harmless.
- If every instance ends up drained or waiting, the installation heals itself: once nobody holds the lease, a drained instance restarts within about two minutes and takes it.
- The revision order relies on the platform naming each new revision differently, which Container Apps does. Outside Container Apps there is no revision, and the newest starting instance wins, as in ADR-020.
- The revision list grows by one entry per deployment. It keeps the last 100, which is far more than can run at once.
- Starting needs Blob Storage to be reachable, which it must be anyway to restore the database.
- Every feature that writes data must go through the server's write path, which checks the lease, and must not write the database in any other way.
- The handover logic is critical and subtle, so it is tested with two or more instances against the Azure Storage emulator (Azurite) in CI, including an old revision that starts again.

## Alternatives considered

- **Keep ADR-020:** a restarted old revision can take the lease from a new one, and leave the installation without a writer until someone restarts it by hand.
- **Only fix the drained instance, so it restarts once the lease is free:** the installation heals itself, but every such takeover still drains the new revision and pauses writes, and the old revision runs for a while.
- **Order by app version:** versions of the form `sha-<commit>` cannot be ordered, and a rollback deploys an older version that must still take over.
- **Ask Azure which revision is the latest:** the app would need rights to read its own Container App, another role assignment, and Azure Resource Manager to be reachable before it can start.
- **A drained instance takes the lease again by itself, without a restart:** it would have to restore the database and start Litestream again inside a running process. A restart reuses the normal start path, which is already tested.
- **Deactivate the old revision before deploying:** an outage on every deployment, and it does not cover extra replicas during platform maintenance. (Rejected in ADR-020.)
- **Let the new instance wait until the old lease expires:** deadlock, since the old instance is stopped only after the new one is ready. (Rejected in ADR-020.)
- **Litestream's own lease wrapper:** exists only for S3. (Rejected in ADR-020.)
- **A database outside the container**, such as Azure SQL or PostgreSQL: rejected in ADR-003 for cost and simplicity.
