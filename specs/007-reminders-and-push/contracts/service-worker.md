# Contract: the service worker's push handling (feature 6)

This adds to [feature 3's service worker](../../003-lists-and-tasks-offline/research.md) ([research R11](../research.md#r11-the-service-worker-push-and-notification-click)). Workbox still generates `sw.js` with the precache, the navigation fallback and the update rule. This feature adds one script to it.

## Build

- `apps/web/src/push-sw.ts` is built by Vite as a second entry, to `dist/push-sw.js` without a hash. It has **no imports**, so the output is plain code that `importScripts` can load.
- `vite.config.ts` adds `workbox.importScripts: ["/push-sw.js"]`, so the generated `sw.js` starts with `importScripts("/push-sw.js")`.
- `push-sw.js` is not in `globPatterns`' precache; the browser fetches it with `sw.js` and checks it for updates with it.

## Events

### `push`

1. Read `event.data.json()`. If it fails, or the result does not have the fields of `PushPayload` ([push-api.md](push-api.md#payload)) as strings, use a fallback: title "Muni", the body `notification.fallback` ("You have a new notification") in the language `navigator.language` maps to, `url: "/"`, no tag. The two fallback texts are put into the script at build time from `packages/shared/src/i18n/{nb,en}.json` with Vite's `define`, so they are not written in the script (constitution VIII).
2. Call `self.registration.showNotification(title, { body, tag, lang, data: { url } })` inside `event.waitUntil`.

A push event **always** shows a notification (Safari ends the subscription of a site that does not, and Chrome shows its own "updated in the background" text).

### `notificationclick`

1. `event.notification.close()`.
2. Find a window client of the app (`clients.matchAll({ type: "window", includeUncontrolled: true })`).
3. If there is one: `client.focus()`, then `client.postMessage({ type: "muni:navigate", url })`.
4. Otherwise: `clients.openWindow(url)`.

Only paths starting with `/` are opened; any other `url` opens `/`.

In the app, `apps/web/src/notifications/navigate.ts` listens for `muni:navigate` messages from the service worker and calls the router's `navigate(url)`.

### `pushsubscriptionchange`

1. Subscribe again with `event.oldSubscription.options.applicationServerKey` (or fetch the key from `GET /api/push` when that is missing).
2. Send `PUT /api/push/subscription` with the new subscription and `navigator.language` mapped to `nb` or `en`, with `credentials: "same-origin"`. A `401` (signed out) is ignored.

## Icons

The app has no icons yet: the manifest has none, and they come with the install work in feature 8 (PWA-01, PWA-05). Until then the notification shows the phone's or browser's default for the site. Feature 8 adds `icon` and `badge` to the `showNotification` call when it adds the icons.

## Tests

`apps/web/tests/push-sw.test.ts` runs the script in a fake scope (`self`, `registration`, `clients`) and checks: a valid payload shows its title, body, tag and URL; an empty or broken payload shows the fallback; a click focuses an open window and posts the path, or opens a new one; a path that does not start with `/` opens `/`.
