# Contract: push subscriptions and notifications (feature 6)

The HTTP routes for turning notifications on and off, and what the server sends to the push services. Schemas live in `packages/shared/src/api/push.ts` (ADR-013). All three routes are declared with `protectedRoute`, `access: "signedIn"`, and pass the CSRF origin check like every other changing route ([feature 2 contracts/http-api.md](../../002-sign-in-and-access/contracts/http-api.md)).

## `GET /api/push`

What this device needs to turn notifications on, and whether the user has them on elsewhere.

```ts
export const pushStatus = z.object({
  /** The VAPID public key, base64url; null when the server has none (FR-037). */
  publicKey: z.string().nullable(),
  /** The user's subscriptions with a live session and the current key, this device included. */
  devices: z.number().int().nonnegative(),
});
```

| Situation | Answer |
| --- | --- |
| Signed in | `200`, `PushStatus` |
| No session | `401 not_signed_in` |

## `PUT /api/push/subscription`

Saves this device's subscription for the current session and user ([data-model.md](../data-model.md#push_subscription)).

```ts
export const pushSubscriptionBody = z.strictObject({
  endpoint: z.url({ protocol: /^https$/ }).max(2048),
  keys: z.strictObject({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{86,88}={0,2}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22,24}={0,2}$/),
  }),
  /** The device's language now, used when the user has chosen none. */
  language: language,
});
```

| Situation | Answer |
| --- | --- |
| Saved, new or moved from another session or user | `204` |
| The server has no VAPID keys | `409 not_configured` |
| Body invalid | `400 invalid` |
| No session | `401 not_signed_in` |

The server stores the session's ID from the request's session (`SessionInfo.sessionId`, added to the actor middleware), never one from the body.

## `DELETE /api/push/subscription`

```ts
export const pushUnsubscribeBody = z.strictObject({ endpoint: z.url().max(2048) });
```

| Situation | Answer |
| --- | --- |
| Deleted, or there was no such subscription of this user | `204` (the same answer either way, so no one learns of another user's endpoint) |
| No session | `401 not_signed_in` |

## Payload

What the service worker receives, encrypted for the device (RFC 8291, `aes128gcm`). The schema lives in `packages/shared/src/api/push.ts`, and the service worker checks it by hand, since it has no imports ([service-worker.md](service-worker.md)).

```ts
export const pushPayload = z.object({
  /** Which kind of notification, for the tag and for tests. */
  kind: z.enum(["reminder", "listRemoved", "listDeleted"]),
  title: z.string(),
  body: z.string(),
  /** Replaces an earlier notification with the same tag on the device. */
  tag: z.string(),
  /** The path the app opens when the notification is tapped. */
  url: z.string().startsWith("/"),
  /** The language of the texts, for the notification's `lang`. */
  lang: z.enum(["nb", "en"]),
});
```

| Kind | `title` | `body` | `tag` | `url` |
| --- | --- | --- | --- | --- |
| `reminder` | The task's title | The list's name | `reminder:<taskId>` | `/lists/<listId>/tasks/<taskId>` |
| `listRemoved` | `notification.title` ("Muni") | `notification.listRemoved` with the list's name | `list:<listId>` | `/` |
| `listDeleted` | `notification.title` ("Muni") | `notification.listDeleted` with the list's name | `list:<listId>` | `/` |

The texts are in the user's language: `user.language`, or the subscription's `language` when it is empty (FR-036).

## Requests to the push services

`apps/server/src/push/send.ts`, with `web-push`:

| Header or setting | Reminder | List notification |
| --- | --- | --- |
| `TTL` | `max(60, 3600 − seconds late)` | `3600` |
| `Urgency` | `high` | `normal` |
| VAPID subject | `VAPID_SUBJECT`, default `APP_URL` | the same |
| Timeout | 10 seconds | 10 seconds |
| In flight at once, for the whole server | 10 | the same pool |

| Push service answer | Result | The subscription |
| --- | --- | --- |
| `201` (or another `2xx`) | `accepted` | kept |
| `404`, `410` | `gone` | deleted (FR-031) |
| `413` | `rejected` | kept; logged as a fault, since payloads are small |
| `429`, `5xx`, timeout, network error | `failed` | kept; not retried (research R6) |
| Other `4xx` | `rejected` | kept |

## Logging

Counts only, per sender run or list notification: `devices`, `accepted`, `gone`, `failed`, `rejected`. Never an endpoint, key, payload, title, list name, user ID or time (FR-034).
