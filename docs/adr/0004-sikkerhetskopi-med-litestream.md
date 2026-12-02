# ADR-004: Sikkerhetskopi med Litestream til Azure Blob Storage

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Disken i containeren forsvinner når containeren skrus av. SQLite bør ikke ligge på en nettverksdisk.

## Beslutning

Litestream kopierer alle endringer i databasen fortløpende til Azure Blob Storage, og henter databasen tilbake før serveren starter. Eldre versjoner beholdes i 30 dager.

## Konsekvenser

- Data overlever at containeren skrus av og startes på nytt.
- Ved krasj kan bare de siste sekundenes endringer gå tapt.
- Oppstarten tar litt lengre tid, og øker etter hvert som databasen vokser.
- Blob Storage koster noen få kroner i måneden.

## Alternativer som ble vurdert

Azure Files som fast disk ble forkastet fordi låsingen av filen fungerer dårlig for SQLite og kan ødelegge databasen. En egen database utenfor containeren er dekket av ADR-003.
