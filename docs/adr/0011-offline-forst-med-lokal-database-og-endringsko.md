# ADR-011: Offline først med lokal database og endringskø

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Appen skal virke uten nett, og flere brukere kan endre samme liste samtidig.

## Beslutning

- Appen har en lokal kopi av brukerens lister, medlemskap, oppgaver og Min dag i IndexedDB.
- Endringer legges i en lokal endringskø og sendes til serveren når det er mulig.
- Alle ID-er er UUID-er som lages i appen.
- Serveren setter feltet `endret` på hver rad. Appen henter alt som er endret siden forrige synkronisering, og slettede rader beholdes med `slettet_tid`.
- Ved samtidige endringer vinner den siste.

## Konsekvenser

- Appen viser listene umiddelbart, også under kald start på serveren.
- På iPhone synkroniseres endringer bare når appen er åpen.
- Om konflikter skal løses per felt eller per oppgave, og hvordan avviste endringer vises, er ikke avklart ennå.

## Alternativer som ble vurdert

En ren nettbasert app uten lokal lagring ville ikke oppfylle kravet om bruk uten nett. Mer avanserte mekanismer for sammenslåing (CRDT) ble vurdert som unødvendige for få brukere.
