# ADR-001: Progressiv webapp (PWA) i stedet for native apper

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Appen skal brukes på både Android og iPhone, legges på startskjermen og virke uten nett. Den lages til eget bruk og for en liten krets, og skal koste lite å utvikle og drifte.

## Beslutning

Muni lages som en progressiv webapp. Den installeres ved å legge den til på startskjermen, og bruker service worker, IndexedDB og web push.

## Konsekvenser

- Én kodebase for begge plattformer, uten Apple Developer-konto, TestFlight eller butikkgodkjenning.
- Oppdateringer når alle med en gang.
- På iPhone synkroniseres ikke data i bakgrunnen, og push virker bare når appen er lagt på startskjermen.
- Påminnelser må sendes fra serveren, så telefonen må være på nett på tidspunktet.
- Ingen widgets, Siri-snarveier eller deling fra andre apper på iPhone.

## Alternativer som ble vurdert

Native apper for Android og iOS ble forkastet på grunn av høyere kostnad og mer arbeid. Hvis PWA-en ikke strekker til, kan den samme koden pakkes inn som native app med Capacitor.
