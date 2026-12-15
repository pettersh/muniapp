/**
 * The service worker's push handling (feature 6 contracts/service-worker.md, research R11). Built
 * to `dist/push-sw.js` without a hash, and loaded by Workbox's `sw.js` with `importScripts`. It has
 * no imports, so the built file is plain code; the payload is checked by hand.
 */

/** The fallback texts, put in at build time from the i18n files (vite.config.ts). */
declare const __PUSH_FALLBACK__: Record<"nb" | "en", { title: string; body: string }>;

interface PushPayloadFields {
  title: string;
  body: string;
  tag: string;
  url: string;
  lang: string;
}

// The service worker's scope, typed as far as this file uses it: the app's tsconfig has the DOM
// types, not the worker's.
interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface PushEventLike extends ExtendableEvent {
  data: { json(): unknown } | null;
}
interface NotificationClickLike extends ExtendableEvent {
  notification: { close(): void; data?: { url?: unknown } };
}
interface SubscriptionChangeLike extends ExtendableEvent {
  oldSubscription?: { options?: { applicationServerKey?: ArrayBuffer | null } } | null;
}
interface WindowClientLike {
  focus(): Promise<unknown>;
  postMessage(message: unknown): void;
}
interface WorkerScope {
  addEventListener(type: string, listener: (event: never) => void): void;
  registration: {
    showNotification(title: string, options: Record<string, unknown>): Promise<void>;
    pushManager: {
      subscribe(options: Record<string, unknown>): Promise<{ toJSON(): unknown }>;
    };
  };
  clients: {
    matchAll(options: Record<string, unknown>): Promise<WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
}

const scope = self as unknown as WorkerScope;

const language = (): "nb" | "en" => {
  const lang = (navigator.language || "").toLowerCase();
  return lang.startsWith("nb") || lang.startsWith("no") || lang.startsWith("nn") ? "nb" : "en";
};

/** Only the app's own paths are opened. */
const safePath = (url: unknown): string =>
  typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "/";

function readPayload(event: PushEventLike): PushPayloadFields | null {
  try {
    const value = event.data?.json() as Record<string, unknown> | null | undefined;
    if (!value || typeof value !== "object") return null;
    const fields = ["title", "body", "tag", "url", "lang"] as const;
    if (!fields.every((field) => typeof value[field] === "string")) return null;
    return value as unknown as PushPayloadFields;
  } catch {
    return null;
  }
}

scope.addEventListener("push", (event: PushEventLike) => {
  const payload = readPayload(event);
  // A push always shows a notification: Safari ends the subscription of a site that does not.
  const shown = payload
    ? scope.registration.showNotification(payload.title, {
        body: payload.body,
        tag: payload.tag,
        lang: payload.lang,
        data: { url: safePath(payload.url) },
      })
    : scope.registration.showNotification(__PUSH_FALLBACK__[language()].title, {
        body: __PUSH_FALLBACK__[language()].body,
        lang: language(),
        data: { url: "/" },
      });
  event.waitUntil(shown);
});

scope.addEventListener("notificationclick", (event: NotificationClickLike) => {
  event.notification.close();
  const url = safePath(event.notification.data?.url);
  event.waitUntil(
    scope.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const open = windows[0];
      if (!open) {
        await scope.clients.openWindow(url);
        return;
      }
      await open.focus();
      open.postMessage({ type: "muni:navigate", url });
    }),
  );
});

scope.addEventListener("pushsubscriptionchange", (event: SubscriptionChangeLike) => {
  event.waitUntil(
    (async () => {
      let key: ArrayBuffer | string | null | undefined =
        event.oldSubscription?.options?.applicationServerKey;
      if (!key) {
        const status = await fetch("/api/push", { credentials: "same-origin" });
        if (!status.ok) return;
        key = ((await status.json()) as { publicKey?: string | null }).publicKey;
        if (!key) return;
      }
      const subscription = await scope.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
      const { endpoint, keys } = subscription.toJSON() as {
        endpoint: string;
        keys: { p256dh: string; auth: string };
      };
      // A 401 (signed out) is ignored: the server drops the row with the session.
      await fetch("/api/push/subscription", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint, keys, language: language() }),
      });
    })().catch(() => undefined),
  );
});

// A module for TypeScript only: the built file has neither imports nor exports.
export {};
