# ADR-012: Real-time updates from the same server

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

When one user changes a shared list, the others must see it within 2 seconds.

## Decision

The server pushes changes to connected apps with WebSockets or Server-Sent Events. Messages are sent only to members of the list that changed.

## Consequences

- No separate real-time service to pay for or set up.
- Open connections keep the container awake while someone uses the app, which is fine since it is awake then anyway.
- Only works with one server replica, which is already the case (ADR-002).

## Alternatives considered

Azure Web PubSub was needed in the serverless solution, but adds a service and coupling to Azure. Regular polling for changes gave a worse experience and more traffic.
