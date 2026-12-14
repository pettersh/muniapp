import { liveEventData } from "@muni/shared";
import { getMeta, setMeta } from "./db";
import { retryDelay, syncNow } from "./sync";

/**
 * The live client (feature 4 contracts/live-updates.md "The app's side"). While a user is signed
 * in, the device is online, the page is visible and this tab holds the Web Lock `muni-live`, it
 * keeps one Server-Sent Events stream to `GET /api/live`. An event with a version above the
 * device's starts a sync at once; the pull then fetches the rows through the access layer. The
 * stream does not change the sync status: the banner still follows push and pull.
 */

let started = false;
let source: EventSource | null = null;
let failures = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
/** Set while this tab waits for, or holds, the lock. */
let lockAbort: AbortController | null = null;
/** Ends the lock's callback, which releases the lock. */
let releaseLock: (() => void) | null = null;
let holding = false;

const wanted = () =>
  started &&
  (typeof navigator === "undefined" || navigator.onLine !== false) &&
  document.visibilityState === "visible";

async function onEvent(data: string): Promise<void> {
  const parsed = liveEventData.safeParse(JSON.parse(data));
  if (!parsed.success) return;
  const { version } = parsed.data;
  await setMeta("liveVersion", version).catch(() => undefined);
  const local = (await getMeta("version").catch(() => undefined)) ?? 0;
  if (version > local) void syncNow();
}

function open(): void {
  // Without EventSource the app still syncs as before, on start, foreground and changes.
  if (source || !holding || typeof EventSource === "undefined") return;
  const stream = new EventSource("/api/live");
  source = stream;
  const handle = (event: MessageEvent<string>) => {
    failures = 0;
    void onEvent(event.data).catch(() => undefined);
  };
  stream.addEventListener("hello", handle);
  stream.addEventListener("changed", handle);
  stream.onerror = () => {
    // A break may mean the account or session is gone: the sync's 401 finds out (local-store.md).
    void syncNow();
    if (stream.readyState !== EventSource.CLOSED) return;
    // The browser gave up (for example after a 401): reconnect with the sync's back-off.
    closeSource();
    failures++;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (holding && wanted()) open();
    }, retryDelay(failures));
  };
}

function closeSource(): void {
  if (!source) return;
  source.onerror = null;
  source.close();
  source = null;
}

function acquire(): void {
  if (lockAbort) return;
  const abort = new AbortController();
  lockAbort = abort;
  const hold = () =>
    new Promise<void>((resolve) => {
      if (abort.signal.aborted) return resolve();
      holding = true;
      releaseLock = resolve;
      open();
    });
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks?.request) {
    locks.request("muni-live", { signal: abort.signal }, hold).catch(() => undefined);
  } else {
    void hold();
  }
}

function release(): void {
  clearTimeout(reconnectTimer);
  closeSource();
  holding = false;
  lockAbort?.abort();
  lockAbort = null;
  releaseLock?.();
  releaseLock = null;
}

function update(): void {
  if (wanted()) acquire();
  else release();
}

/** Starts the live client for the signed-in user. Returns a stop function. */
export function startLive(): () => void {
  if (started) return stopLive;
  started = true;
  failures = 0;
  document.addEventListener("visibilitychange", update);
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
  return stopLive;
}

export function stopLive(): void {
  started = false;
  document.removeEventListener("visibilitychange", update);
  window.removeEventListener("online", update);
  window.removeEventListener("offline", update);
  release();
}

/** For tests: whether a stream is open. */
export function liveOpen(): boolean {
  return source !== null;
}
