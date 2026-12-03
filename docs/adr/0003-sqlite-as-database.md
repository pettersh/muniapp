# ADR-003: SQLite as the database

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The data model is relational, with a many-to-many relationship between users and lists. Every request must check membership. The amount of data is small.

## Decision

Data is stored in SQLite, as a file in the container.

## Consequences

- No separate database service to pay for or operate.
- Foreign keys and joins make access control and queries across lists simple.
- Only one process can write, hence a maximum of one container replica (ADR-002).
- The database must be copied out of the container, since its disk is ephemeral (ADR-004).

## Alternatives considered

Azure Database for PostgreSQL alone cost about the whole budget. Cosmos DB has a free tier, but ties the solution to Azure, and the document model fits poorly with shared lists and concurrent changes. Azure Table Storage is very cheap, but lacks indexes and joins, and requires duplicating data.
