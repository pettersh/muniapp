# Web app

Muni's PWA, built in React with Vite. See [ADR-010](../../docs/adr/0010-web-app-in-react-with-vite.md) and [ADR-011](../../docs/adr/0011-offline-first-with-local-database-and-change-queue.md).

Today it is a placeholder page that shows the app name, a coming-soon line and the running version, in Bokmål or English by the browser's language.

## Contents

| Path | What it is |
| --- | --- |
| [src/main.tsx](src/main.tsx) | Entry point |
| [src/i18n.ts](src/i18n.ts) | Language choice and i18next, with the translations from `@muni/shared` |
| [src/placeholder-page.tsx](src/placeholder-page.tsx) | The placeholder page |
| [src/styles.css](src/styles.css) | Light and dark mode, sizes in rem |
| [tests/](tests/) | The page in both languages with axe, and the contrast of the colours |

## Run and test

```sh
pnpm --filter @muni/web dev     # http://localhost:5173, with /api and /health sent to the server on port 8080
pnpm --filter @muni/web test
pnpm --filter @muni/web build   # to dist/, which the server serves
```
