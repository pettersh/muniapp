# ADR-007: Innlogging via Microsoft og Google, uten egne passord

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Brukerne er privatpersoner. Appen skal ikke håndtere passord eller sende e-post.

## Beslutning

- Innlogging med privat Microsoft-konto er påkrevd, Google er ønsket, og Apple kommer i en senere versjon.
- Det finnes ingen egne brukernavn, passord eller engangskoder, og ingen gjestemodus.
- Serveren gjør hele innloggingen med Better Auth, med omdirigering og ikke popup-vindu. Appen får en sesjons-cookie (HttpOnly, Secure, SameSite=Lax) som varer i 90 dager.

## Konsekvenser

- Ingen tilgangstokener i JavaScript, og dermed mindre å stjele ved et eventuelt XSS-angrep.
- Ingen tjeneste for å sende e-post trengs.
- Omdirigering fungerer i en installert PWA på iPhone, men brukeren må logge inn på nytt etter installering, fordi appen har egen lagring.
- Endepunkter som endrer data, må beskyttes mot CSRF.
- Apple-innlogging krever Apple Developer-konto (99 USD per år) og er derfor utsatt.

## Alternativer som ble vurdert

E-post med engangskode krevde en e-posttjeneste og ble droppet. Innebygd innlogging i Container Apps ble vurdert, men gir mindre kontroll. Static Web Apps sin innlogging krevde betalt plan for egne leverandører.
