# ADR-014: Overvåking med OpenTelemetry og Application Insights

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Feil hos brukerne må kunne oppdages og feilsøkes, uten personopplysninger i loggene og innenfor budsjettet.

## Beslutning

- Serveren bruker OpenTelemetry og sender logger, spor og målinger til Application Insights.
- Appen sender uventede feil til et eget endepunkt på serveren.
- Log Analytics har et daglig tak på 100 MB og 30 dagers lagring.
- Administratoren får e-postvarsel når Litestream eller påminnelsesjobben feiler, eller når feilraten øker kraftig.
- Det settes ikke opp eksterne oppetidstester.

## Konsekvenser

- Datamengden holder seg innenfor de gratis 5 GB per måned.
- Andre som kjører appen, kan sende dataene til et annet verktøy uten kodeendringer.
- Uten oppetidstester får containeren sove. Nedetid oppdages i stedet av feilvarslene.

## Alternativer som ble vurdert

Sentry for feil fra appen ble vurdert, men ga en ekstra tjeneste. Bare logger uten spor og målinger ga for lite innsikt i kald start, synkronisering og påminnelser.
