# ADR-005: Reminders with a scheduled job and web push

- **Status:** Superseded by ADR-026
- **Date:** 2026-11-30

## Context

A PWA cannot schedule local notifications on the phone, so reminders must be sent from the server. The server sleeps when nobody uses the app (ADR-002).

## Decision

Push notifications are sent as standard web push with VAPID keys. When someone sets a reminder, the server stores the time of the next reminder in Blob Storage. A scheduled Container Apps Job checks this every 5 minutes, and wakes the server only when a reminder is due.

## Consequences

- Reminders can arrive up to 5 minutes after the chosen time.
- The server is awake only when needed, so the free grant holds.
- No need for an Apple Developer account or Firebase.
- The phone must be online when the reminder is sent.

## Alternatives considered

Waking the server every 10 minutes kept it awake for much of the day and could exceed the free grant. A server that is always on gave precise reminders, but at a higher cost.
