import { z } from "zod";
import { language } from "./me.js";

/**
 * Turning notifications on and off, and what the server sends to a device (feature 6
 * contracts/push-api.md). The service worker has no imports, so it checks `pushPayload`'s fields
 * by hand (contracts/service-worker.md).
 */

/** Answer of `GET /api/push`. */
export const pushStatus = z.object({
  /** The VAPID public key, base64url; null when the server has none (FR-037). */
  publicKey: z.string().nullable(),
  /** The user's subscriptions with a live session and the current key, this device included. */
  devices: z.number().int().nonnegative(),
});
export type PushStatus = z.infer<typeof pushStatus>;

/** The longest endpoint accepted (data-model.md `push_subscription.endpoint`). */
export const pushEndpointMaxLength = 2048;

/**
 * Body of `PUT /api/push/subscription`: this device's subscription, as the browser gives it
 * (data-model.md `push_subscription.endpoint`, `push_subscription.p256dh`, `push_subscription.auth`,
 * `push_subscription.language`).
 */
export const pushSubscriptionBody = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(pushEndpointMaxLength),
  keys: z.strictObject({
    /** An uncompressed P-256 public key (65 bytes), base64url. */
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{86,88}={0,2}$/),
    /** 16 random bytes, base64url. */
    auth: z.string().regex(/^[A-Za-z0-9_-]{22,24}={0,2}$/),
  }),
  /** The device's language now, used when the user has chosen none (FR-036). */
  language,
});
export type PushSubscriptionBody = z.infer<typeof pushSubscriptionBody>;

/** Body of `DELETE /api/push/subscription`. */
export const pushUnsubscribeBody = z.strictObject({
  endpoint: z.url().max(pushEndpointMaxLength),
});
export type PushUnsubscribeBody = z.infer<typeof pushUnsubscribeBody>;

export const pushPayloadKinds = [
  "reminder",
  "listRemoved",
  "listDeleted",
  "joinRequest",
  "joinDecided",
] as const;

/** What the service worker receives, encrypted for the device (RFC 8291). */
export const pushPayload = z.object({
  /** Which kind of notification, for the tag and for tests. */
  kind: z.enum(pushPayloadKinds),
  title: z.string(),
  body: z.string(),
  /** Replaces an earlier notification with the same tag on the device. */
  tag: z.string(),
  /** The path the app opens when the notification is tapped. */
  url: z.string().startsWith("/"),
  /** The language of the texts, for the notification's `lang`. */
  lang: language,
});
export type PushPayload = z.infer<typeof pushPayload>;
