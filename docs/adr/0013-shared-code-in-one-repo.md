# ADR-013: Shared code in one repo

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

App and server must agree exactly on the data format, especially in the change queue and during sync (ADR-011).

## Decision

The web app, the server and a shared package with types and validation schemas (for example Zod) live in the same repo. The server validates all data from the app with the same schemas the app uses.

## Consequences

- Changes to the data format are caught at build time, not in production.
- One pull request can change app, server and data model together.
- The repo needs a multi-package setup (pnpm workspaces).

## Alternatives considered

Separate repos for app and server meant more coordination and a risk of the format drifting apart.
