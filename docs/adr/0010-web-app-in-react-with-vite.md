# ADR-010: Web app in React with Vite

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The web app must be an offline PWA behind sign-in, meet WCAG 2.1 AA and support drag and drop on mobile.

## Decision

The web app is built in React with Vite as a pure single-page app (SPA), and is served as static files from the server. It uses React Aria for accessible components, dnd-kit for drag and drop, Dexie for IndexedDB and vite-plugin-pwa for the service worker and manifest.

## Consequences

- A large ecosystem, and the framework coding assistants know best.
- React Aria makes it easier to meet the accessibility requirements.
- No server-side rendering, which gives a simpler setup.
- Larger bundles than with Svelte.

## Alternatives considered

Svelte 5 gives less code and smaller bundles, but has a smaller ecosystem and lacks an equally complete accessibility library. Vue gave no clear advantage. Next.js and similar frameworks with server-side rendering give no benefit for an offline app behind sign-in.
