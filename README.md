# Muni

Muni is a simple app for shared lists, built as a progressive web app (PWA) for mobile. It is a simpler alternative to Microsoft To Do, with no ties to Microsoft 365.

The name comes from Munin ("memory"), one of Odin's two ravens.

> Status: Lists and tasks (feature 3) are built on top of sign-in and access (feature 2): lists with colors, tasks with due dates and stars, completing, sorting, moving, deleting, and sharing a list as text. Feature 3b gives the screens the look of Microsoft To Do: a profile header with the user's picture, one line per list, icons, and new tasks at the top. Everything works offline: changes are kept on the device and synced when there is a connection ([how sync works](specs/003-lists-and-tasks-offline/contracts/sync-api.md)). Checks on real phones are still pending. Sharing lists with other people comes next.

## Main features

- Lists and tasks with due dates, reminders and stars
- Sharing lists with family and friends, with real-time updates
- My Day: a personal daily list across lists
- Works offline, and can be added to the home screen on Android and iPhone
- Sign-in with a Microsoft account (and Google)

## Technology

| Part | Choice |
| --- | --- |
| Web app | React, Vite, React Aria, dnd-kit, Dexie, vite-plugin-pwa |
| Server | TypeScript on Node.js, Hono, Drizzle ORM, Better Auth, web-push |
| Database | SQLite, continuously replicated to Azure Blob Storage with Litestream |
| Hosting | Azure Container Apps (one container, one replica always running) |
| Monitoring | OpenTelemetry and Application Insights |

The reasons are given in the [architecture decision records](docs/adr/README.md).

## Structure

```
apps/
  web/        The web app (PWA)
  server/     API, sign-in, real-time updates and push
packages/
  shared/     Shared types and validation schemas
infra/        Azure setup as code, and the deploy and restore commands
scripts/      Release scripts used by the pipeline
docs/
  adr/        Architecture decision records
specs/        Feature specs, plans and tasks (Spec Kit)
.specify/     Spec Kit constitution, templates and scripts
```

## Getting started

To run Muni on your machine, you need Node.js 24 and Docker:

```sh
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

Then open <http://localhost:5173>. To sign in locally, set the sign-in variables in `.env` and run a fake Microsoft next to the app with `pnpm --filter @muni/server dev:fake-microsoft`: see [local development](docs/deployment.md#run-the-app-in-development-mode). The [local development](docs/deployment.md#local-development) section explains how to run the same image as in Azure, test on a phone and run the checks.

`pnpm test` runs the unit tests, and `pnpm test:e2e` runs the end-to-end tests in Chromium against the built app: run `pnpm build` first, and `pnpm exec playwright install chromium` once.

To run your own installation on Azure, follow [set up your own installation](docs/deployment.md#set-up-your-own-installation). You deploy a published release with one command, and need no fork.

## Documentation

- [Architecture decision records (ADR)](docs/adr/README.md)
- [Requirements](docs/requirements.md)
- [Roadmap](docs/roadmap.md)
- [Deployment](docs/deployment.md)
- [Guidelines for coding agents](AGENTS.md)

## License

[MIT](LICENSE)
