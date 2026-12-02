# ADR-005: Påminnelser med tidsstyrt jobb og web push

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

En PWA kan ikke planlegge lokale varsler på telefonen, så påminnelser må sendes fra serveren. Serveren sover når ingen bruker appen (ADR-002).

## Beslutning

Push-varsler sendes som standard web push med VAPID-nøkler. Når noen setter en påminnelse, lagrer serveren tidspunktet for neste påminnelse i Blob Storage. En tidsstyrt Container Apps Job sjekker dette hvert 5. minutt, og vekker serveren bare når en påminnelse skal sendes.

## Konsekvenser

- Påminnelser kan komme inntil 5 minutter etter valgt tidspunkt.
- Serveren er våken bare når det trengs, så gratiskvoten holder.
- Ingen behov for Apple Developer-konto eller Firebase.
- Telefonen må være på nett når påminnelsen sendes.

## Alternativer som ble vurdert

Å vekke serveren fast hvert 10. minutt holdt den våken store deler av døgnet og kunne sprenge gratiskvoten. En server som alltid er på, ga presise påminnelser, men høyere kostnad.
