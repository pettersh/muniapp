# ADR-006: Server in TypeScript on Node.js

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The developer knows both C#/.NET and TypeScript. The web app is written in TypeScript regardless, and the server must start fast because the container scales to zero.

## Decision

The server is written in TypeScript on Node.js (LTS), with Hono or Fastify as the framework (chosen when work starts), Drizzle ORM against SQLite and the web-push library for push notifications.

## Consequences

- The same language in app and server, so types and validation can be shared (ADR-013).
- Fast startup gives shorter cold starts.
- Schema and migrations live as code in the repo.
- Real-time updates, sync and push must be built by hand.

## Alternatives considered

.NET with ASP.NET Core, EF Core, SignalR and OpenIddict is mature and complete, but starts slower and shares no code with the web app. PocketBase offered the most ready-made functionality, but stores tokens in the browser, is still below 1.0 and cannot act as an OAuth server for a possible MCP server later.
