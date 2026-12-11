import { Workbox } from "workbox-window";

/**
 * Registers the service worker that lets the app start offline (research R10), and asks the
 * browser to keep the device's data when space runs low (research R5). Only in a built app: the
 * development server has no service worker.
 */
export function startOfflineSupport(): void {
  if (!import.meta.env.PROD) return;
  if ("serviceWorker" in navigator) {
    void new Workbox("/sw.js").register().catch(() => {
      // Without the service worker the app still works online.
    });
  }
  void navigator.storage?.persist?.().catch(() => false);
}
