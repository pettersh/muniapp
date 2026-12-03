# ADR-001: Progressive web app (PWA) instead of native apps

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The app must run on both Android and iPhone, be added to the home screen and work offline. It is built for personal use and a small circle of people, and must be cheap to develop and run.

## Decision

Muni is built as a progressive web app. It is installed by adding it to the home screen, and uses a service worker, IndexedDB and web push.

## Consequences

- One codebase for both platforms, with no Apple Developer account, TestFlight or store review.
- Updates reach everyone immediately.
- On iPhone, data does not sync in the background, and push only works when the app has been added to the home screen.
- Reminders must be sent from the server, so the phone must be online at the time.
- No widgets, Siri shortcuts or sharing from other apps on iPhone.

## Alternatives considered

Native apps for Android and iOS were rejected because of higher cost and more work. If the PWA falls short, the same code can be wrapped as a native app with Capacitor.
