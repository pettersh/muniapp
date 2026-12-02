# ADR-016: Eget domene: muniapp.no

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Innlogging hos Microsoft og Google trenger faste tilbakeadresser, og appen heter Muni.

## Beslutning

Appen bruker domenet muniapp.no, med gratis HTTPS-sertifikat fra Container Apps. Alle tilbakeadresser for innlogging bruker dette domenet.

## Konsekvenser

- Adressen endres ikke om hostingen flyttes til en annen tjeneste eller leverandør.
- Domenet må registreres og fornyes hvert år.
- Apple-innlogging, som kommer senere, krever et domene du kontrollerer.

## Alternativer som ble vurdert

Adressen Azure gir (`*.azurecontainerapps.io`) er gratis, men endres hvis ressursen opprettes på nytt. muniapp.com var allerede tatt.
