import { pushStatus, type Language, type PushStatus } from "@muni/shared";
import { api } from "../api";
import { getMeta, setMeta } from "../store/db";
import { readSupport } from "./support";

/**
 * Turning notifications on and off on this device (feature 6 contracts/local-store.md
 * "Notifications on this device"). Only `turnOn` asks for permission, and only from a button's
 * press handler (FR-001): a test reads the source to check that nothing else does.
 */

/** The key as bytes, for `pushManager.subscribe`. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function sameKey(subscription: PushSubscription, publicKey: string): boolean {
  const key = subscription.options?.applicationServerKey;
  if (!key) return false;
  const a = new Uint8Array(key);
  const b = keyBytes(publicKey);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.ready;
}

/** The browser's subscription for the app, or null. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator) || typeof PushManager === "undefined") return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

async function save(subscription: PushSubscription, language: Language): Promise<void> {
  const { endpoint, keys } = subscription.toJSON() as {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
  await api("/api/push/subscription", {
    method: "PUT",
    json: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, language },
  });
}

/** `GET /api/push`, kept in `meta.push` for the screens offline. */
export async function refreshPushStatus(): Promise<PushStatus> {
  const status = pushStatus.parse(await api("/api/push"));
  await setMeta("push", { ...status, at: Date.now() });
  return status;
}

export type TurnOnResult = "on" | "blocked" | "off" | "notConfigured";

/**
 * Asks for permission, subscribes, and saves the subscription on the server. Call it only from a
 * button's press handler: Safari asks only in answer to the user's action. Needs a connection
 * (FR-006); an error is thrown for the caller to show.
 */
export async function turnOn(language: Language): Promise<TurnOnResult> {
  // First, before anything else is awaited, so the browser still sees the user's press.
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "blocked";
  if (permission !== "granted") return "off";
  const { publicKey } = await refreshPushStatus();
  if (!publicKey) return "notConfigured";
  const reg = await registration();
  if (!reg) return "off";
  let subscription = await reg.pushManager.getSubscription();
  if (subscription && !sameKey(subscription, publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  await save(subscription, language);
  await setMeta("notifications", "on");
  await refreshPushStatus().catch(() => undefined);
  return "on";
}

/** Ends the browser's subscription only, without waiting for the server: for signing out. */
export async function unsubscribeHere(): Promise<string | null> {
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return null;
  const { endpoint } = subscription;
  await subscription.unsubscribe().catch(() => false);
  return endpoint;
}

/** Turns notifications off on this device. The server is told when it can be reached. */
export async function turnOff(): Promise<void> {
  const endpoint = await unsubscribeHere();
  await setMeta("notifications", "off");
  if (endpoint) {
    await api("/api/push/subscription", { method: "DELETE", json: { endpoint } }).catch(
      () => undefined,
    );
  }
  await refreshPushStatus().catch(() => undefined);
}

/**
 * At start and when the app comes online: when the user turned notifications on here and the
 * permission still holds, send the current subscription again, subscribing again first when the
 * server's key has changed (research R10).
 */
export async function refreshSubscription(language: Language): Promise<void> {
  if ((await getMeta("notifications")) !== "on") return;
  const support = readSupport();
  if (support.permission !== "granted" || !support.pushManager) return;
  try {
    const { publicKey } = await refreshPushStatus();
    if (!publicKey) return;
    const reg = await registration();
    if (!reg) return;
    let subscription = await reg.pushManager.getSubscription();
    if (subscription && !sameKey(subscription, publicKey)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
    await save(subscription, language);
    await refreshPushStatus();
  } catch {
    // Offline, signed out or no keys on the server: the next start or connection tries again.
  }
}
