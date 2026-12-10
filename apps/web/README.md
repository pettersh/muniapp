# Web app

Muni's PWA, built in React with Vite. See [ADR-010](../../docs/adr/0010-web-app-in-react-with-vite.md) and [ADR-011](../../docs/adr/0011-offline-first-with-local-database-and-change-queue.md).

Today it has the pages of feature 2 ([spec](../../specs/002-sign-in-and-access/spec.md)), in Bokmål or English:

- `/sign-in`: sign in with a personal Microsoft account. In an installed iPhone app, sign-in finishes in Safari, and a six-digit code carries it back to the app.
- `/`: the home page, with the user's initials and name.
- `/settings`: the name, the language, and signing out on this or all devices.
- `/admin`: only for the administrator.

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
| [src/pages/](src/pages/) | The sign-in, home, settings and admin pages |
| [src/components/](src/components/) | The page frame, the code entry, the initials and the offline notice |
| [src/styles.css](src/styles.css) | Light and dark mode, sizes in rem |
| [tests/](tests/) | The pages with a mocked API, in both languages with axe, keyboard navigation, and the contrast of the colours |

## Run and test

```sh
pnpm --filter @muni/web dev     # http://localhost:5173, with /api and /health sent to the server on port 8080
pnpm --filter @muni/server dev:fake-microsoft   # http://localhost:8090, a fake Microsoft for signing in locally
pnpm --filter @muni/web test
pnpm --filter @muni/web build   # to dist/, which the server serves
```
