import { createHash } from "node:crypto";
import type { PushPayload } from "@muni/shared";
import { generateRequestDetails } from "web-push";
import type { PushConfig } from "../config.js";
import type { HealthCounters } from "../health/counters.js";
import { instruments } from "../telemetry/metrics.js";

/**
 * Sending web push (feature 6 research R7, contracts/push-api.md "Requests to the push services").
 * `web-push` signs each request with the installation's VAPID keys and encrypts the payload for
 * the device (RFC 8291, `aes128gcm`); the request itself goes out with `fetch`, at most 10 at a
 * time for the whole server, each with a 10-second timeout.
 *
 * Nothing here logs an endpoint, a key or a payload (FR-034): the callers log counts only.
 */

/** A device to send to: a row of `push_subscription`, or what the tests make. */
export interface PushTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushMessage {
  target: PushTarget;
  payload: PushPayload;
  /** Seconds the push service keeps the message for a phone that is offline (FR-019). */
  ttl: number;
  urgency: "high" | "normal";
}

/** What a push service answered (contracts/push-api.md, the answer table). */
export type PushResult = "accepted" | "gone" | "failed" | "rejected";

export interface PushOutcome {
  target: PushTarget;
  result: PushResult;
}

export interface PushCounts {
  devices: number;
  accepted: number;
  gone: number;
  failed: number;
  rejected: number;
}

/** The answers counted, for a log line with counts only. */
export function countResults(outcomes: readonly PushOutcome[]): PushCounts {
  const counts: PushCounts = {
    devices: outcomes.length,
    accepted: 0,
    gone: 0,
    failed: 0,
    rejected: 0,
  };
  for (const { result } of outcomes) counts[result]++;
  return counts;
}

/**
 * The fingerprint of a VAPID public key (data-model.md `push_subscription.vapid_key`): the first
 * 16 characters of its SHA-256 in base64url. A subscription made with another key is not used.
 */
export function vapidKeyFingerprint(publicKey: string): string {
  return createHash("sha256").update(publicKey).digest("base64url").slice(0, 16);
}

/** The push service's answer as a result (contracts/push-api.md). */
export function resultOf(status: number): PushResult {
  if (status >= 200 && status < 300) return "accepted";
  if (status === 404 || status === 410) return "gone";
  if (status === 429 || status >= 500) return "failed";
  return "rejected";
}

export interface PushSenderOptions {
  /** Requests in flight at once, for the whole server. Default 10 (research R7). */
  maxInFlight?: number;
  /** Default 10 seconds. */
  timeoutMs?: number;
  /** Where failed and rejected results are counted for the health section (feature 8). */
  counters?: HealthCounters;
}

export class PushSender {
  /** The fingerprint of the server's public key, or null when push is not configured. */
  readonly vapidKey: string | null;
  private readonly maxInFlight: number;
  private readonly timeoutMs: number;
  private readonly counters: HealthCounters | undefined;
  private inFlight = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly config: PushConfig,
    options: PushSenderOptions = {},
  ) {
    this.vapidKey = config.mode === "configured" ? vapidKeyFingerprint(config.publicKey) : null;
    this.maxInFlight = options.maxInFlight ?? 10;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.counters = options.counters;
  }

  get configured(): boolean {
    return this.config.mode === "configured";
  }

  /** The server's public key, for `GET /api/push`; null when push is not configured (FR-037). */
  get publicKey(): string | null {
    return this.config.mode === "configured" ? this.config.publicKey : null;
  }

  /**
   * Sends each message once, and gives each one's result. Never retried: a timeout does not tell
   * whether the push service delivered (research R6). Without keys, nothing is sent.
   */
  async send(messages: readonly PushMessage[]): Promise<PushOutcome[]> {
    if (this.config.mode !== "configured") return [];
    const outcomes = await Promise.all(
      messages.map((message) => this.limited(() => this.sendOne(message))),
    );
    this.countFailures(outcomes);
    return outcomes;
  }

  /** Failed and rejected results go to the measurement and the health counter (feature 8, FR-015). */
  private countFailures(outcomes: readonly PushOutcome[]): void {
    for (const { result } of outcomes) {
      if (result !== "failed" && result !== "rejected") continue;
      instruments().pushFailed.add(1, { "push.result": result });
      this.counters?.add("pushFailed", 1);
    }
  }

  private async sendOne(message: PushMessage): Promise<PushOutcome> {
    const { target } = message;
    const config = this.config as Extract<PushConfig, { mode: "configured" }>;
    try {
      const details = generateRequestDetails(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(message.payload),
        {
          TTL: Math.max(0, Math.round(message.ttl)),
          urgency: message.urgency,
          vapidDetails: {
            subject: config.subject,
            publicKey: config.publicKey,
            privateKey: config.privateKey,
          },
        },
      );
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(details.headers)) {
        // `fetch` sets the length from the body itself.
        if (name.toLowerCase() !== "content-length") headers[name] = String(value);
      }
      const response = await fetch(details.endpoint, {
        method: details.method,
        headers,
        body: details.body ?? undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      // The answer's body is not needed; read it so the connection is freed.
      await response.arrayBuffer().catch(() => undefined);
      return { target, result: resultOf(response.status) };
    } catch {
      return { target, result: "failed" };
    }
  }

  private async limited<T>(work: () => Promise<T>): Promise<T> {
    // A finished request hands its place straight to the next one waiting, so a new caller can
    // never slip in between and raise the count above the limit.
    if (this.inFlight >= this.maxInFlight) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.inFlight++;
    }
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.inFlight--;
    }
  }
}
