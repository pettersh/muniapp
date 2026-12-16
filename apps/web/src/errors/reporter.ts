import {
  clientErrorBatchMax,
  errorKind,
  routeOf,
  scrubErrorMessage,
  type ClientErrorReport,
} from "@muni/shared";
import { ApiError, OfflineError, postClientErrors } from "../api";
import { isInstalled, platformOf } from "../install/platform";

/**
 * Reports unexpected errors to the server (feature 8 US8, contracts/error-reports.md). It catches
 * uncaught errors and unhandled rejections, scrubs the message, merges repeats, and keeps a queue
 * in `localStorage` that it sends at start, when the device comes online and after each new report.
 * All its work is in `try`: it never reports its own failures, and never changes what the user
 * sees (FR-014).
 */

export const errorQueueKey = "muni.errors";
export const errorQueueMax = 50;
export const errorQueueMaxAgeMs = 7 * 24 * 60 * 60 * 1000;

export type ErrorSource = ClientErrorReport["source"];

/** A report in the queue (data-model.md, Queued error reports). */
export interface QueuedReport extends ClientErrorReport {
  /** The fingerprint that merges repeats: kind, message and top frame. */
  key: string;
  /** When the report was first queued; it is dropped after 7 days. */
  queuedAt: number;
}

/** The queue, without anything too old or not in the right shape. */
export function readQueue(now: number = Date.now()): QueuedReport[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(errorQueueKey) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedReport =>
        typeof item === "object" &&
        item !== null &&
        typeof item.key === "string" &&
        typeof item.queuedAt === "number" &&
        now - item.queuedAt <= errorQueueMaxAgeMs,
    );
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedReport[]): void {
  try {
    if (queue.length === 0) localStorage.removeItem(errorQueueKey);
    else localStorage.setItem(errorQueueKey, JSON.stringify(queue));
  } catch {
    // Full or unavailable storage: the report is lost, and nothing else changes.
  }
}

/** The top stack frame in the app's own files: the file under `/assets/` and `line:column`. */
export function topFrame(stack: unknown): string {
  if (typeof stack !== "string") return "";
  for (const line of stack.split("\n")) {
    const match = /\/assets\/([^\s/():]+):(\d+):(\d+)/.exec(line);
    if (match) return `${match[1]}:${match[2]}:${match[3]}`.slice(0, 200);
  }
  return "";
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

/** Adds one error to the queue, merging a repeat into its entry, and sends the queue. */
export function reportError(source: ErrorSource, error: unknown, now: number = Date.now()): void {
  try {
    const kind = errorKind(error instanceof Error ? error.name : undefined);
    const message = scrubErrorMessage(messageOf(error));
    const frame = topFrame(error instanceof Error ? error.stack : undefined);
    const key = `${kind}|${message}|${frame}`;
    const queue = readQueue(now);
    const same = queue.find((entry) => entry.key === key);
    if (same) {
      same.count = Math.min(10_000, same.count + 1);
      same.lastAt = now;
    } else {
      queue.push({
        key,
        queuedAt: now,
        source,
        kind,
        message,
        frame,
        route: routeOf(location.pathname),
        platform: platformOf(),
        installed: isInstalled(),
        firstAt: now,
        lastAt: now,
        count: 1,
      });
    }
    writeQueue(queue.slice(-errorQueueMax));
    void sendQueue();
  } catch {
    // Never report the reporter's own failure.
  }
}

let sending = false;

/**
 * Sends the queue in batches. A batch leaves the queue when the server answers `202`, and is
 * dropped on `400` and `429`, which are never retried. It stays after any other answer and after a
 * network failure.
 */
export async function sendQueue(): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    for (;;) {
      const batch = readQueue().slice(0, clientErrorBatchMax);
      if (batch.length === 0) return;
      let status: number;
      try {
        status = await postClientErrors(batch.map(({ key: _key, queuedAt: _at, ...rest }) => rest));
      } catch {
        return;
      }
      if (status !== 202 && status !== 400 && status !== 429) return;
      const sent = new Set(batch.map((entry) => entry.key));
      writeQueue(readQueue().filter((entry) => !sent.has(entry.key)));
    }
  } catch {
    // Never report the reporter's own failure.
  } finally {
    sending = false;
  }
}

function ownFile(filename: string): boolean {
  try {
    return new URL(filename, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

function onError(event: ErrorEvent): void {
  try {
    // Errors from extensions and other origins have no file of ours; a `ResizeObserver` loop is
    // a warning the browser reports as an error and does no harm.
    if (!event.filename || !ownFile(event.filename)) return;
    if (/ResizeObserver loop/.test(event.message)) return;
    reportError("error", event.error ?? new Error(event.message));
  } catch {
    // Never report the reporter's own failure.
  }
}

function onRejection(event: PromiseRejectionEvent): void {
  try {
    const reason: unknown = event.reason;
    // Errors the app already handles and shows are not unexpected.
    if (reason instanceof OfflineError || reason instanceof ApiError) return;
    reportError("rejection", reason);
  } catch {
    // Never report the reporter's own failure.
  }
}

const onOnline = () => void sendQueue();

/** Starts catching errors and sends what is queued. Returns the function that stops it. */
export function startErrorReporter(): () => void {
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  window.addEventListener("online", onOnline);
  void sendQueue();
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    window.removeEventListener("online", onOnline);
  };
}
