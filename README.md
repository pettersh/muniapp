# Muni

Muni is a simple app for shared lists, built as a progressive web app (PWA) for mobile. It is a simpler alternative to Microsoft To Do, with no ties to Microsoft 365.

The name comes from Munin ("memory"), one of Odin's two ravens.

> Status: The deployable skeleton (feature 1) is being built: a placeholder page, deployed to Azure on every push that changes it, with continuous backup. Lists and tasks come next.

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

Then open <http://localhost:5173>. The [local development](docs/deployment.md#local-development) section explains how to run the same image as in Azure, test on a phone and run the checks.

To run your own installation on Azure, follow [set up your own installation](docs/deployment.md#set-up-your-own-installation). You deploy a published release with one command, and need no fork.

## Documentation

- [Architecture decision records (ADR)](docs/adr/README.md)
- [Requirements](docs/requirements.md)
- [Roadmap](docs/roadmap.md)
- [Deployment](docs/deployment.md)
- [Guidelines for coding agents](AGENTS.md)

## License

[MIT](LICENSE)
