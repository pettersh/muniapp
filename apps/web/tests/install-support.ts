import { act } from "@testing-library/react";
import { vi } from "vitest";
import { resetInstallEvents, startInstallEvents } from "../src/install/prompt-event";

/** The user agents of the browsers the install guide tells apart (research R3). */
export const agents = {
  safari26:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  safari18:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1",
  chromeIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  edgeIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.2903.99 Mobile/15E148 Safari/605.1.15",
  firefoxIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15",
  ipadDesktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15",
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};


/** Gives the app a `beforeinstallprompt`, as Chrome does when Muni can be installed. */
export function offerInstall(outcome: "accepted" | "dismissed" = "accepted") {
  startInstallEvents();
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn(async () => undefined),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

/** Forgets the kept event and the stubs of one install test. */
export function resetInstallTest(): void {
  resetInstallEvents();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (navigator as { maxTouchPoints?: unknown }).maxTouchPoints;
  delete (navigator as { standalone?: unknown }).standalone;
}

/** Fakes `matchMedia` for the display modes. `set` changes the mode, and tells the listeners. */
export function fakeDisplayMode(initial: string | null = null) {
  let active = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: active !== null && query === `(display-mode: ${active})`,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return {
    set(mode: string | null) {
      active = mode;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

/** Makes this device an iPhone with the given browser, or an iPad when `maxTouchPoints` is set. */
export function fakeAppleDevice(userAgent: string, maxTouchPoints?: number): void {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  if (maxTouchPoints !== undefined) {
    Object.defineProperty(navigator, "maxTouchPoints", {
      configurable: true,
      value: maxTouchPoints,
    });
  }
}
