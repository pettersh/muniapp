# ADR-011: Offline first with a local database and change queue

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The app must work offline, and several users can change the same list at the same time.

## Decision

- The app keeps a local copy of the user's lists, memberships, tasks and My Day in IndexedDB.
- Changes are put in a local change queue and sent to the server when possible.
- All IDs are UUIDs generated in the app.
- The server sets the field `updated_at` on every row. The app fetches everything changed since the last sync, and deleted rows are kept with `deleted_at`.
- With concurrent changes, the last write wins.

## Consequences

- The app shows the lists immediately, also during a cold start on the server.
- On iPhone, changes only sync while the app is open.
- Whether conflicts are resolved per field or per task, and how rejected changes are shown, is not yet decided.

## Alternatives considered

A purely online app without local storage would not meet the offline requirement. More advanced merge mechanisms (CRDTs) were considered unnecessary for few users.
