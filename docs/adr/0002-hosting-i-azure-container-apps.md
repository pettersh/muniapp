# ADR-002: Hosting i Azure Container Apps

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Løsningen skal hostes i Azure og koste lite, med 4–20 brukere. Serveren skal også kunne kjøres andre steder.

## Beslutning

Hele serveren kjører i én container i Azure Container Apps, med forbruksbasert fakturering, minimum 0 og maksimum 1 kopi. Containeren leverer både webappen, API-et og sanntidsoppdateringene.

## Konsekvenser

- Kostnaden holder seg trolig innenfor den månedlige gratiskvoten, siden containeren sover når ingen bruker appen.
- Første forespørsel etter en pause tar noen sekunder (kald start).
- Ingen høy tilgjengelighet. Serveren er borte i noen sekunder ved krasj og ved oppdatering.
- Den samme containeren kan kjøres på en VM, hos en annen leverandør eller lokalt.

## Alternativer som ble vurdert

En helt serverløs løsning (Static Web Apps, Functions, Cosmos DB og Web PubSub) ga presise påminnelser, men flere tjenester og tettere binding til Azure. En liten VM var enklere, men dyrere. Kubernetes var for komplekst, og App Service for dyrt eller for begrenset.
