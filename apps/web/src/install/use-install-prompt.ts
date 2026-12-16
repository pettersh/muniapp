import { useCallback, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { installState, type InstallState } from "@muni/shared";
import {
  announceInstalled,
  clearInstallEvent,
  getInstallEvent,
  subscribeInstallEvent,
} from "./prompt-event";
import { isAppleMobile, isInstalled, onInstalledChange } from "./platform";

/**
 * What to show about installing (feature 8 contracts/screens.md, research R2 to R4): one hook for the
 * home page card, the iPhone guide and Settings.
 */
export type InstallMode = "installed" | "prompt" | "apple" | "none";

/** The card and the guide stay hidden this long after they are closed (FR-005, FR-007). */
export const installHiddenMs = 14 * 24 * 60 * 60 * 1000;

export const installStorageKey = "muni.install";

// The state lives in localStorage, not in Dexie, so it survives sign-out (data-model.md). The cache
// keeps the snapshot the same object while the stored text is the same.
let cache: { raw: string | null; value: InstallState } = { raw: null, value: {} };
const stateListeners = new Set<() => void>();

function readState(): InstallState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(installStorageKey);
  } catch {
    return cache.value;
  }
  if (raw === cache.raw) return cache.value;
  let value: InstallState = {};
  try {
    const parsed = raw ? installState.safeParse(JSON.parse(raw)) : null;
    if (parsed?.success) value = parsed.data;
  } catch {
    // A value that does not parse counts as absent.
  }
  cache = { raw, value };
  return value;
}

function writeState(changes: InstallState): void {
  const next = { ...readState(), ...changes };
  try {
    localStorage.setItem(installStorageKey, JSON.stringify(next));
  } catch {
    // Storage may be unavailable; the card is then hidden for this visit only.
    cache = { raw: cache.raw, value: next };
  }
  for (const listener of [...stateListeners]) listener();
}

function subscribeState(listener: () => void): () => void {
  stateListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    stateListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Whether something closed at `closedAt` is still hidden. A time in the future counts as closed. */
export function hiddenAfterClose(closedAt: number | undefined, now = Date.now()): boolean {
  if (closedAt === undefined) return false;
  return closedAt > now || now - closedAt < installHiddenMs;
}

export interface InstallPrompt {
  mode: InstallMode;
  /** The card on the home page: `prompt`, and not closed in the last 14 days. */
  showCard: boolean;
  /** The guide on the home page: `apple`, and not closed in the last 14 days. */
  showGuide: boolean;
  /** Asks the browser to install. Resolves with the user's choice, or null with nothing to ask. */
  install(): Promise<"accepted" | "dismissed" | null>;
  closeCard(): void;
  closeGuide(): void;
}

export function useInstallPrompt(): InstallPrompt {
  const { t } = useTranslation();
  const event = useSyncExternalStore(subscribeInstallEvent, getInstallEvent, () => null);
  const installed = useSyncExternalStore(onInstalledChange, isInstalled, () => false);
  const state = useSyncExternalStore(subscribeState, readState, () => ({}) as InstallState);
  const apple = isAppleMobile();

  const mode: InstallMode = installed ? "installed" : event ? "prompt" : apple ? "apple" : "none";

  const closeCard = useCallback(() => writeState({ cardClosedAt: Date.now() }), []);
  const closeGuide = useCallback(() => writeState({ guideClosedAt: Date.now() }), []);

  const install = useCallback(async () => {
    const kept = getInstallEvent();
    if (!kept) return null;
    try {
      await kept.prompt();
      const { outcome } = await kept.userChoice;
      // The event can be used once.
      clearInstallEvent();
      if (outcome === "accepted") announceInstalled(t("install.done"));
      else writeState({ cardClosedAt: Date.now() });
      return outcome;
    } catch {
      clearInstallEvent();
      return null;
    }
  }, [t]);

  return {
    mode,
    showCard: mode === "prompt" && !hiddenAfterClose(state.cardClosedAt),
    showGuide: mode === "apple" && !hiddenAfterClose(state.guideClosedAt),
    install,
    closeCard,
    closeGuide,
  };
}
