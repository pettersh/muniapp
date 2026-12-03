# ADR-004: Backup with Litestream to Azure Blob Storage

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The container's disk disappears when the container shuts down. SQLite should not be placed on a network drive.

## Decision

Litestream continuously replicates all database changes to Azure Blob Storage, and restores the database before the server starts. Older versions are kept for 30 days.

## Consequences

- Data survives the container shutting down and starting again.
- After a crash, only the last few seconds of changes can be lost.
- Startup takes a little longer, and grows as the database grows.
- Blob Storage costs a few kroner a month.

## Alternatives considered

Azure Files as a persistent disk was rejected because its file locking works poorly with SQLite and can corrupt the database. A separate database outside the container is covered by ADR-003.
