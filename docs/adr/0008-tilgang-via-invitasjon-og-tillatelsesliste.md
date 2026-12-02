# ADR-008: Tilgang til appen via invitasjon og tillatelsesliste

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Microsoft og Google lar alle med en privat konto logge inn. Appen skal bare brukes av en kjent krets.

## Beslutning

- En ny konto opprettes bare når personen kommer via en gyldig invitasjonslenke, eller har en e-postadresse på tillatelseslisten.
- Administratoren og tillatelseslisten settes som miljøvariabler.
- Administratoren har en egen admin-side med oversikt over brukere og registreringer, men ingen tilgang til andres lister.

## Konsekvenser

- Fremmede kommer ikke inn, selv om de finner appen.
- Invitasjoner fungerer også for Apple-brukere med skjult e-postadresse.
- Endringer i tillatelseslisten krever ny revisjon i Container Apps, men ingen ny bygging av koden.

## Alternativer som ble vurdert

Godkjenning av hver ny bruker krevde mer å bygge. Begrensning hos Microsoft og Google fungerer ikke for private kontoer, eller bare midlertidig.
