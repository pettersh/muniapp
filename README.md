# Muni

Muni is a simple app for shared lists, built as a progressive web app (PWA) for mobile. It is a simpler alternative to Microsoft To Do, with no ties to Microsoft 365.

The name comes from Munin ("memory"), one of Odin's two ravens.

> Status: Planning. No code has been written yet.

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
| Server | TypeScript on Node.js, Hono or Fastify, Drizzle ORM, Better Auth, web-push |
| Database | SQLite, continuously replicated to Azure Blob Storage with Litestream |
| Hosting | Azure Container Apps (one container, scales to zero) |
| Monitoring | OpenTelemetry and Application Insights |

The reasons are given in the [architecture decision records](docs/adr/README.md).

## Structure

```
apps/
  web/        The web app (PWA)
  server/     API, sign-in, real-time updates and push
packages/
  shared/     Shared types and validation schemas
infra/        Azure setup as code
docs/
  adr/        Architecture decision records
specs/        Feature specs, plans and tasks (Spec Kit)
.specify/     Spec Kit constitution, templates and scripts
```

## Documentation

- [Architecture decision records (ADR)](docs/adr/README.md)
- [Requirements](docs/requirements.md)
- [Roadmap](docs/roadmap.md)
- [Deployment](docs/deployment.md)
- [Guidelines for coding agents](AGENTS.md)

## License

[MIT](LICENSE)
