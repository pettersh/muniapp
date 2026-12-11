# Web app

Muni's PWA, built in React with Vite. See [ADR-010](../../docs/adr/0010-web-app-in-react-with-vite.md) and [ADR-011](../../docs/adr/0011-offline-first-with-local-database-and-change-queue.md).

Today it has the pages of feature 2 ([spec](../../specs/002-sign-in-and-access/spec.md)) and feature 3 ([spec](../../specs/003-lists-and-tasks-offline/spec.md)), in Bokmål or English:

- `/sign-in`: sign in with a personal Microsoft account. In an installed iPhone app, sign-in finishes in Safari, and a six-digit code carries it back to the app.
- `/`: the home page, with the user's lists and their number of incomplete tasks, and "New list".
- `/lists/:listId`: a list: its tasks in the chosen order, the "Completed" section, the list menu, and the field for new tasks at the bottom.
- `/lists/:listId/tasks/:taskId`: a task: title, due date, star and delete.
- `/settings`: the name, the language, "Confirm before deleting", the sync status, and signing out on this or all devices.
- `/admin`: only for the administrator.

## Offline first

The pages read and write only the device's copy, in IndexedDB through Dexie ([ADR-011](../../docs/adr/0011-offline-first-with-local-database-and-change-queue.md), [contract](../../specs/003-lists-and-tasks-offline/contracts/local-store.md)). Each change is written together with an entry in the outbox, and the sync engine sends the outbox to `POST /api/sync/push` and fetches what changed with `GET /api/sync/pull` ([contract](../../specs/003-lists-and-tasks-offline/contracts/sync-api.md)). It syncs at start, when the app comes to the foreground, when the network comes back, and half a second after a change. A service worker from `vite-plugin-pwa` lets the built app start without a network; there is none in development.

Every other page sends a user who is not signed in to `/sign-in`, and back after signing in. The server decides what a user may do; the web app only hides what the server would refuse.

## Contents

| Path | What it is |
| --- | --- |
| [src/main.tsx](src/main.tsx) | Entry point |
| [src/i18n.ts](src/i18n.ts) | Language choice and i18next, with the translations from `@muni/shared` |
| [src/app.tsx](src/app.tsx) | The routes, and the redirect to `/sign-in` |
| [src/session.tsx](src/session.tsx) | Who is signed in, from `/api/me`, and the language in use |
| [src/api.ts](src/api.ts) | Calls to `/api`, with offline and `401` handling |
| [src/sign-in-flow.ts](src/sign-in-flow.ts) | Remembers that a sign-in is under way, for the code entry |
| [src/pwa.ts](src/pwa.ts) | Registers the service worker, and asks to keep the device's data |
| [src/store/](src/store/) | The device's copy: the database, changes and the outbox, the sync engine, pulls, sorting and the live queries |
| [src/lists/](src/lists/) | Dates, list colors, saving with a "not saved" message, and sharing as text |
| [src/pages/](src/pages/) | The sign-in, home, list, task, settings and admin pages |
| [src/components/](src/components/) | The page frame, the task row and input, the date picker, drag and drop, the completed section, the list menu, the sync banner and messages, undo, and the screen reader announcer |
| [src/styles.css](src/styles.css) | Light and dark mode with the 8 list colors, sizes in rem |
| [tests/](tests/) | The pages and the store with a mocked API and an in-memory IndexedDB, in both languages with axe, keyboard navigation, and the contrast of the colours |
| [e2e/](e2e/) | End-to-end tests with Playwright: starting offline, changes made offline, and two devices |

## Run and test

```sh
pnpm --filter @muni/web dev     # http://localhost:5173, with /api and /health sent to the server on port 8080
pnpm --filter @muni/server dev:fake-microsoft   # http://localhost:8090, a fake Microsoft for signing in locally
pnpm --filter @muni/web test
pnpm --filter @muni/web build   # to dist/, which the server serves
pnpm test:e2e                   # after pnpm build; starts the built server on port 8081 and a fake Microsoft on 8091
```

The end-to-end tests need Chromium once: `pnpm --filter @muni/web exec playwright install chromium`.
