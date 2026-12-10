# ADR-002: Hosting on Azure Container Apps

- **Status:** Superseded by ADR-023
- **Date:** 2026-11-30

## Context

The solution must be hosted on Azure and be cheap to run, with 4–20 users. It must also be possible to run the server elsewhere.

## Decision

The whole server runs in one container on Azure Container Apps, with consumption-based billing and a minimum of 0 and a maximum of 1 replica. The container serves the web app, the API and the real-time updates.

## Consequences

- The cost will probably stay within the monthly free grant, since the container sleeps when nobody uses the app.
- The first request after a pause takes a few seconds (cold start).
- No high availability. The server is gone for a few seconds after a crash and during updates.
- The same container can run on a VM, at another provider or locally.

## Alternatives considered

A fully serverless solution (Static Web Apps, Functions, Cosmos DB and Web PubSub) gave precise reminders, but more services and tighter coupling to Azure. A small VM was simpler, but more expensive. Kubernetes was too complex, and App Service too expensive or too limited.
