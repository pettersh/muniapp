# ADR-012: Sanntid fra samme server

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Når én bruker endrer en delt liste, skal de andre se det innen 2 sekunder.

## Beslutning

Serveren sender endringer til tilkoblede apper med WebSockets eller Server-Sent Events. Meldinger sendes bare til medlemmer av listen som er endret.

## Konsekvenser

- Ingen egen sanntidstjeneste å betale for eller sette opp.
- Åpne forbindelser holder containeren våken mens noen bruker appen, noe som er greit siden den uansett er våken da.
- Fungerer bare med én kopi av serveren, noe som allerede er tilfelle (ADR-002).

## Alternativer som ble vurdert

Azure Web PubSub var nødvendig i den serverløse løsningen, men gir en ekstra tjeneste og binding til Azure. Jevnlig henting av endringer (polling) ga dårligere opplevelse og mer trafikk.
