# ADR-013: Delt kode i ett repo

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

App og server må være helt enige om formatet på data, særlig i endringskøen og ved synkronisering (ADR-011).

## Beslutning

Webappen, serveren og en felles pakke med typer og valideringsskjemaer (for eksempel Zod) ligger i samme repo. Serveren validerer alle data fra appen med de samme skjemaene som appen bruker.

## Konsekvenser

- Endringer i dataformatet oppdages ved bygging, ikke i produksjon.
- Én pull request kan endre app, server og datamodell samtidig.
- Repoet krever et oppsett for flere pakker (pnpm workspaces).

## Alternativer som ble vurdert

Separate repoer for app og server ga mer koordinering og risiko for at formatet sklir ut.
