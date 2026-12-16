# Web app

Muni's PWA, built in React with Vite. See [ADR-010](../../docs/adr/0010-web-app-in-react-with-vite.md) and [ADR-011](../../docs/adr/0011-offline-first-with-local-database-and-change-queue.md).

Today it has the pages of feature 2 ([spec](../../specs/002-sign-in-and-access/spec.md)), feature 3 ([spec](../../specs/003-lists-and-tasks-offline/spec.md)) and feature 5 ([spec](../../specs/006-my-day/spec.md)), laid out like Microsoft To Do since feature 3b ([spec](../../specs/005-ux-update/spec.md)), in Bokmål or English:

- `/sign-in`: sign in with a personal Microsoft account. In an installed iPhone app, sign-in finishes in Safari, and a six-digit code carries it back to the app.
- `/`: the home page: the profile header with picture or initials, name and email address, which opens the profile menu with Settings and, for the administrator, Admin and Usage and health; then the smart lists My Day, Important and Planned, one line per list with its number of open tasks, and "New list".
- `/my-day`: the tasks the user has chosen for today from any list, with the date, the "Completed" section and the suggestions sheet. My Day is the user's own, also in shared lists, and empties at midnight on the device.
- `/important`: every open starred task, with the name of its list.
- `/planned`: every open task with a due date, under Earlier, Today, Tomorrow, This week and Later.
- `/lists/:listId`: a list: its tasks in the chosen order, new ones at the top, the "Completed" section, the list menu, and the field for new tasks at the bottom.
- `/lists/:listId/tasks/:taskId`: a task: title, which saves by itself, "Add to My Day", due date, star and delete. Opened from a smart list (`?from=my-day`, `important` or `planned`), its back arrow returns there.
- `/settings`: the name, the language, "Confirm before deleting", the sync status, and signing out on this or all devices.
- `/admin`: only for the administrator: new users, every user with how each got in and a block button, and the allowlist.
- `/admin/usage`: Usage and health, only for the administrator: users, activity, lists and tasks, tasks completed per day, use of features and devices, as counts and small charts.

Every page below home has an arrow back to its parent page, at the top left.

## Icons, text sizes and icon controls

- **Icons** are Microsoft's Fluent UI System Icons (MIT), the icons To Do uses ([research R1](../../specs/005-ux-update/research.md#r1-icons-fluent-ui-system-icons-generated-into-one-module)). Their paths are generated into [src/components/fluent-icons.ts](src/components/fluent-icons.ts), which is committed, and drawn with `<Icon name="…" />` from [src/components/icon.tsx](src/components/icon.tsx). To add one, add its Fluent name to the list in [scripts/icons.ts](scripts/icons.ts), run `pnpm --filter @muni/web icons`, and commit the result. A test fails when the committed module does not match what the script generates.
- **Text sizes** come from five tokens in [src/styles.css](src/styles.css): `--text-body`, `--text-list`, `--text-name`, `--text-title` and `--text-small`. Every `font-size` uses one of them, and a test checks it. They are in `rem`, so they follow the system text size on Android, and on iPhone through the `-apple-system-body` font, with `--rem-scale` keeping the sizes ([research R2](../../specs/005-ux-update/research.md#r2-text-sizes-that-follow-the-system-on-android-and-on-iphone)).
- **Icon controls** use the class `icon-button`: a 44 × 44 px target, the icon in `currentColor`, and a name for screen readers in `aria-label`, from the translation files. Buttons in dialogs keep their text.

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
| [src/push-sw.ts](src/push-sw.ts) | Push and notification clicks, built to `dist/push-sw.js` and loaded by `sw.js` with `importScripts` |
| [src/notifications/](src/notifications/) | This device's notification state, turning them on and off, and opening a tapped notification |
| [src/reminders/](src/reminders/) | A reminder's state, its times in words, the quick picks and the app-wide reminder times for the task rows |
| [src/store/](src/store/) | The device's copy: the database, changes and the outbox, the sync engine, pulls, sorting and the live queries |
| [src/lists/](src/lists/) | Dates, list colors, saving with a "not saved" message, and sharing as text |
| [src/pages/](src/pages/) | The sign-in, home, list, task, My Day, Important, Planned, settings, admin, and Usage and health pages |
| [src/components/](src/components/) | The page frame with the back arrow, the icons, the profile header and menu, the list row, the task row with the swipe to My Day and input, the smart lists and the suggestions sheet, the date picker, the reminder picker and the notifications card, drag and drop, the completed section, the list menu, deleting a task, the sync banner and messages, and the screen reader announcer |
| [scripts/icons.ts](scripts/icons.ts) | Generates the icon module from `@fluentui/svg-icons` |
| [src/styles.css](src/styles.css) | Light and dark mode with the 8 list colors, the text tokens, sizes in rem |
| [tests/](tests/) | The pages and the store with a mocked API and an in-memory IndexedDB, in both languages with axe, keyboard navigation, and the contrast of the colours |
| [e2e/](e2e/) | End-to-end tests with Playwright: starting offline, changes made offline, two devices, and new tasks at the top |

## Run and test

```sh
pnpm --filter @muni/web dev     # http://localhost:5173, with /api and /health sent to the server on port 8080
pnpm --filter @muni/server dev:fake-microsoft   # http://localhost:8090, a fake Microsoft for signing in locally
pnpm --filter @muni/web test
pnpm --filter @muni/web build   # to dist/, which the server serves
pnpm --filter @muni/web icons   # regenerates src/components/fluent-icons.ts
pnpm test:e2e                   # after pnpm build; starts the built server on port 8081 and a fake Microsoft on 8091
```

The end-to-end tests need Chromium once: `pnpm --filter @muni/web exec playwright install chromium`.
