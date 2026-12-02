# ADR-015: Åpen kildekode under MIT-lisens

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Appen lages til eget bruk, men andre skal kunne kjøre sin egen installasjon. Det er ikke et mål å bygge en kommersiell tjeneste.

## Beslutning

All kildekode ligger i et offentlig GitHub-repo under MIT-lisensen. Oppsettet av Azure-ressursene beskrives som kode (Bicep eller Terraform) i repoet.

## Konsekvenser

- Kort og enkel lisens som alle kjenner.
- Andre kan også bruke koden i lukkede eller kommersielle produkter.
- Ingen hemmeligheter kan ligge i koden. Alt slikt settes som miljøvariabler.
- GitHub Actions og GitHub Container Registry er gratis for offentlige repoer.

## Alternativer som ble vurdert

Apache 2.0 ga en uttrykkelig patentlisens, men lite ekstra for et lite prosjekt. AGPL-3.0 ville hindret lukkede tjenester basert på koden, men gir flere regler å følge og skremmer bort noen bidragsytere.
