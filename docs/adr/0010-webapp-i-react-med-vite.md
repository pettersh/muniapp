# ADR-010: Webapp i React med Vite

- **Status:** Vedtatt
- **Dato:** 2026-11-30

## Kontekst

Webappen skal være en offline-PWA bak innlogging, oppfylle WCAG 2.1 AA og støtte dra og slipp på mobil.

## Beslutning

Webappen lages i React med Vite som en ren enkeltsideapp (SPA), og leveres som statiske filer fra serveren. Den bruker React Aria for tilgjengelige komponenter, dnd-kit for dra og slipp, Dexie for IndexedDB og vite-plugin-pwa for service worker og manifest.

## Konsekvenser

- Stort økosystem, og det rammeverket kodeassistenter kjenner best.
- React Aria gjør det enklere å oppfylle kravene til universell utforming.
- Ingen sidegenerering på serveren, noe som gir et enklere oppsett.
- Større filer enn med Svelte.

## Alternativer som ble vurdert

Svelte 5 gir mindre kode og mindre filer, men har et mindre økosystem og mangler et like komplett bibliotek for universell utforming. Vue ga ingen klar fordel. Next.js og lignende med sidegenerering på serveren gir ingen gevinst for en offline-app bak innlogging.
