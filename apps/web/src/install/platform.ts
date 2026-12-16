import type { DevicePlatform } from "@muni/shared";

/**
 * What kind of device this is, and whether Muni runs installed (feature 8 research R3 and R4). One
 * place for the checks that notifications, the install prompts and the error reports share.
 */

const displayModes = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"] as const;

function nav(): Navigator & { standalone?: boolean } {
  return navigator as Navigator & { standalone?: boolean };
}

/** True when Muni runs from the home screen or as an installed app. */
export function isInstalled(): boolean {
  if (nav().standalone === true) return true;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return displayModes.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches);
}

/**
 * Calls `listener` when the display mode changes, for example when Muni is installed from the
 * address bar. Returns the function that stops listening.
 */
export function onInstalledChange(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const lists = displayModes.map((mode) => window.matchMedia(`(display-mode: ${mode})`));
  for (const list of lists) list.addEventListener?.("change", listener);
  return () => {
    for (const list of lists) list.removeEventListener?.("change", listener);
  };
}

/** An iPhone, iPod or iPad. An iPad asking for desktop pages reports a Mac with touch. */
export function isAppleMobile(): boolean {
  const userAgent = nav().userAgent ?? "";
  return (
    /iPhone|iPad|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && (nav().maxTouchPoints ?? 0) > 1)
  );
}

export function platformOf(): DevicePlatform {
  if (isAppleMobile()) return "ios";
  const userAgent = nav().userAgent ?? "";
  if (/Android/.test(userAgent)) return "android";
  if (/Windows|Macintosh|Linux|CrOS|X11/.test(userAgent)) return "desktop";
  return "other";
}

export type AppleBrowser = "safari26" | "safari" | "chrome-edge" | "other";

/**
 * Which browser on an iPhone or iPad, from the user agent. The Safari version comes from `Version/`,
 * not from the OS version, which Safari 26 no longer raises.
 */
export function appleBrowser(): AppleBrowser {
  const userAgent = nav().userAgent ?? "";
  if (/CriOS|EdgiOS/.test(userAgent)) return "chrome-edge";
  if (/FxiOS|OPiOS|GSA\//.test(userAgent)) return "other";
  const version = /Version\/(\d+)/.exec(userAgent);
  if (version && /Safari\//.test(userAgent)) {
    return Number(version[1]) >= 26 ? "safari26" : "safari";
  }
  return "other";
}
