import { announce } from "../components/announcer";

/**
 * The browser's `beforeinstallprompt` event, kept for the install card and Settings (feature 8
 * research R2). `startInstallEvents()` runs in `main.tsx` before React renders, so an early event is
 * not lost. The event is kept in this module, not in state, and can be used once.
 */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

let kept: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
let started = false;

function notify(): void {
  for (const listener of [...listeners]) listener();
}

export function subscribeInstallEvent(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInstallEvent(): InstallPromptEvent | null {
  return kept;
}

export function clearInstallEvent(): void {
  if (kept === null) return;
  kept = null;
  notify();
}

/** The last time "Muni was installed" was announced, so that two paths do not say it twice. */
let lastInstalledAnnouncement = -Infinity;
let installedText: () => string = () => "";

/** Sets where the announcement's text comes from, once i18next is ready. */
export function setInstalledText(text: () => string): void {
  installedText = text;
}

/**
 * Says "Muni was installed" through the screen reader, at most once in 5 seconds, so that the card
 * and the `appinstalled` event do not both say it. `text` is given where i18next is at hand.
 */
export function announceInstalled(text?: string, now = Date.now()): void {
  if (now - lastInstalledAnnouncement < 5000) return;
  const said = text ?? installedText();
  if (!said) return;
  lastInstalledAnnouncement = now;
  announce(said);
}

/**
 * Listens for `beforeinstallprompt` and `appinstalled`. The first stops the browser's own mini bar
 * (Chrome's install banner and the address bar's icon still show, PWA-05) and keeps the event; the
 * second clears it and announces, whatever started the install.
 */
export function startInstallEvents(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    kept = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    clearInstallEvent();
    announceInstalled();
  });
}

/** For tests: forget the event, and listen again on the next start. */
export function resetInstallEvents(): void {
  kept = null;
  lastInstalledAnnouncement = -Infinity;
  installedText = () => "";
  notify();
}
