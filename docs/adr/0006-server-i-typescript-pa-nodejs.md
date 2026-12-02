# ADR-006: Server i TypeScript på Node.js

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Utvikleren kjenner både C#/.NET og TypeScript. Webappen skrives uansett i TypeScript, og serveren må starte raskt fordi containeren skalerer ned til null.

## Beslutning

Serveren skrives i TypeScript på Node.js (LTS), med Hono eller Fastify som rammeverk (velges ved oppstart), Drizzle ORM mot SQLite og biblioteket web-push for push-varsler.

## Konsekvenser

- Samme språk i app og server, slik at typer og validering kan deles (ADR-013).
- Rask oppstart gir kortere kald start.
- Skjema og migreringer ligger som kode i repoet.
- Sanntid, synkronisering og push må bygges selv.

## Alternativer som ble vurdert

.NET med ASP.NET Core, EF Core, SignalR og OpenIddict er modent og helhetlig, men starter tregere og deler ikke kode med webappen. PocketBase ga mest ferdig funksjonalitet, men lagrer tokener i nettleseren, er fortsatt under 1.0 og kan ikke være OAuth-server for en eventuell MCP-server senere.
