/**
 * What this device can do with notifications (feature 6 research R12). The state decides the text
 * and the one action on the settings page and below the task page's reminder row.
 */
export type NotificationState =
  "notConfigured" | "needsHomeScreen" | "unsupported" | "blocked" | "off" | "on";

/** The browser's abilities, read from `window` and `navigator`. */
export interface DeviceSupport {
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  /** An iPhone or iPad, including iPadOS, which reports itself as a Mac with touch. */
  appleMobile: boolean;
  /** Running as an app from the home screen. */
  standalone: boolean;
  permission: NotificationPermission | null;
}

export function readSupport(): DeviceSupport {
  const nav = navigator as Navigator & { standalone?: boolean };
  const userAgent = nav.userAgent ?? "";
  const appleMobile =
    /iPhone|iPad|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && (nav.maxTouchPoints ?? 0) > 1);
  const standalone =
    nav.standalone === true ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches);
  const notification = typeof Notification !== "undefined";
  return {
    serviceWorker: "serviceWorker" in nav,
    pushManager: typeof PushManager !== "undefined",
    notification,
    appleMobile,
    standalone,
    permission: notification ? Notification.permission : null,
  };
}

export interface StateInput {
  /** The server's key from `GET /api/push`: null when it has none, undefined when not yet known. */
  publicKey: string | null | undefined;
  support: DeviceSupport;
  /** `meta.notifications` is "on". */
  turnedOn: boolean;
  /** The browser has a push subscription for the app. */
  subscribed: boolean;
}

/** The device's state, in the order of research R12. */
export function notificationState({
  publicKey,
  support,
  turnedOn,
  subscribed,
}: StateInput): NotificationState {
  if (publicKey === null) return "notConfigured";
  if (support.appleMobile && (!support.pushManager || !support.standalone)) {
    return "needsHomeScreen";
  }
  if (!support.serviceWorker || !support.pushManager || !support.notification) {
    return "unsupported";
  }
  if (support.permission === "denied") return "blocked";
  if (support.permission === "granted" && subscribed && turnedOn) return "on";
  return "off";
}
