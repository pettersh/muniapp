# ADR-003: SQLite som database

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Datamodellen er relasjonell, med mange-til-mange mellom brukere og lister. Hver forespørsel må sjekke medlemskap. Datamengden er liten.

## Beslutning

Data lagres i SQLite, som en fil i containeren.

## Konsekvenser

- Ingen egen databasetjeneste å betale for eller drifte.
- Fremmednøkler og join gjør tilgangskontroll og spørringer på tvers av lister enkle.
- Bare én prosess kan skrive, derfor maksimum én kopi av containeren (ADR-002).
- Databasen må kopieres ut av containeren, siden disken der er midlertidig (ADR-004).

## Alternativer som ble vurdert

Azure Database for PostgreSQL kostet alene rundt hele budsjettet. Cosmos DB har et gratisnivå, men binder løsningen til Azure, og dokumentmodellen passer dårlig til delte lister med samtidige endringer. Azure Table Storage er svært billig, men mangler indekser og join, og krever duplisering av data.
