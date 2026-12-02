# Muni

Muni er en enkel app for delte lister, laget som en progressiv webapp (PWA) for mobil. Den er et enklere alternativ til Microsoft To Do, uten koblinger til Microsoft 365.

Navnet kommer fra Munin («minne»), en av Odins to ravner.

> Status: Planlegging. Koden er ikke skrevet ennå.

## Hovedfunksjoner

- Lister og oppgaver med forfallsdato, påminnelser og stjernemerking
- Deling av lister med familie og venner, med sanntidsoppdatering
- Min dag: en personlig dagsliste på tvers av lister
- Virker uten nett, og legges på startskjermen på Android og iPhone
- Innlogging med Microsoft-konto (og Google)

## Teknologi

| Del | Valg |
| --- | --- |
| Webapp | React, Vite, React Aria, dnd-kit, Dexie, vite-plugin-pwa |
| Server | TypeScript på Node.js, Hono eller Fastify, Drizzle ORM, Better Auth, web-push |
| Database | SQLite, kopiert fortløpende til Azure Blob Storage med Litestream |
| Hosting | Azure Container Apps (én container, skalerer ned til null) |
| Overvåking | OpenTelemetry og Application Insights |

Begrunnelsene står i [arkitekturbeslutningene](docs/adr/README.md).

## Struktur

```
apps/
  web/        Webappen (PWA)
  server/     API, innlogging, sanntid og push
packages/
  shared/     Felles typer og valideringsskjemaer
infra/        Azure-oppsett som kode
docs/
  adr/        Arkitekturbeslutninger
```

## Dokumentasjon

- [Arkitekturbeslutninger (ADR)](docs/adr/README.md)
- [Kravspesifikasjon](docs/kravspesifikasjon.md)

## Lisens

[MIT](LICENSE)
