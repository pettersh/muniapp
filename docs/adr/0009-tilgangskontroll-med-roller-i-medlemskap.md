# ADR-009: Tilgangskontroll med roller i medlemskap

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Lister deles mellom brukere med ulike rettigheter. Appen kan skjule knapper, men det må være serveren som avgjør hva som er lov.

## Beslutning

- Tabellen Medlemskap kobler brukere til lister med rollen eier eller redigerer. Nøyaktig ett medlemskap per liste har rollen eier.
- Bare eieren kan invitere nye medlemmer, fjerne medlemmer, slette listen og overføre eierskap.
- Ett felles lag på serveren sjekker medlemskap og rolle for hver forespørsel og hver sanntidsmelding.
- Administratorrollen gjelder hele installasjonen, og gir ingen tilgang til lister.

## Konsekvenser

- All tilgangslogikk ligger ett sted og har automatiske tester per rolle.
- En Leser-rolle kan legges til senere med en ny verdi i rollefeltet.

## Alternativer som ble vurdert

Tilgangsregler per tabell, slik PocketBase har, ble forkastet sammen med PocketBase (ADR-006).
