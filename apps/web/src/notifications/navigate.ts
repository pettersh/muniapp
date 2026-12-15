import { useEffect } from "react";
import { useNavigate } from "react-router";

/**
 * Opens the path a tapped notification carries, in a window of the app that is already open: the
 * service worker posts `{ type: "muni:navigate", url }` (feature 6 contracts/service-worker.md).
 * Only the app's own paths are followed.
 */
export function NotificationNavigation() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; url?: unknown } | null;
      if (data?.type !== "muni:navigate" || typeof data.url !== "string") return;
      if (!data.url.startsWith("/") || data.url.startsWith("//")) return;
      void navigate(data.url);
    };
    const container = navigator.serviceWorker;
    container.addEventListener("message", onMessage);
    return () => container.removeEventListener("message", onMessage);
  }, [navigate]);
  return null;
}
