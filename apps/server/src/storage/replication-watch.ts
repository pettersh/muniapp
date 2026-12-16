import { instruments } from "../telemetry/metrics.js";
import { LITESTREAM_METRICS_PORT } from "./litestream.js";

/**
 * How far behind the backup is (feature 8 research R7, data-model.md Backup progress). Lag means
 * writes that wait: when nobody writes, Litestream copies nothing new, so "the last copy" cannot tell
 * an idle Muni from a broken one. The watch compares what the server wrote (told by the write gate)
 * with what Litestream copied (its own counters of files put to Blob Storage, and of errors, read
 * every 30 seconds from its metrics on the loopback address).
 */

/** Litestream syncs every second, so a write this much older than a copy is in it. */
const syncGapMs = 2000;
/**
 * A copy seen within 2 seconds of a write may or may not hold it. If no error followed and 10
 * seconds passed, it did: Litestream would have raised an error or another copy by then.
 */
const settleMs = 10_000;
/** The lag the alert test reports (research R12). */
export const testLagSeconds = 1000;

export interface ReplicationSnapshot {
  lastCopyAt: number | null;
  lagSeconds: number;
  lastErrorAt: number | null;
}

export interface ReplicationWatchOptions {
  /** Litestream's metrics in Prometheus' text format. Throws when it cannot be read. */
  readMetrics?: () => Promise<string>;
  clock?: () => number;
  intervalMs?: number;
}

/**
 * Turns the write gate's "a write committed" into "the database changed". A write that changes no
 * row, such as a clean-up that deletes nothing, leaves nothing for Litestream to copy, so counting
 * it as pending would raise "backups are behind" on an idle Muni. `totalChanges` is SQLite's
 * `total_changes()` on the writing connection.
 */
export function whenChanged(
  totalChanges: () => number,
  notify: (now: number) => void,
): (now: number) => void {
  let seen = totalChanges();
  return (now) => {
    const current = totalChanges();
    if (current === seen) return;
    seen = current;
    notify(now);
  };
}

/** The counters of Litestream's metrics text, summed over their labels. */
export function parseLitestreamMetrics(text: string): { puts: number; errors: number } {
  let puts = 0;
  let errors = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("#")) continue;
    const match = /^([a-z_]+)(\{[^}]*\})?\s+([0-9.eE+-]+)/.exec(line);
    if (!match) continue;
    const value = Number(match[3]);
    if (!Number.isFinite(value)) continue;
    if (
      match[1] === "litestream_replica_operation_total" &&
      /operation="PUT"/.test(match[2] ?? "")
    ) {
      puts += value;
    } else if (
      match[1] === "litestream_replica_operation_errors_total" ||
      match[1] === "litestream_sync_error_count"
    ) {
      errors += value;
    }
  }
  return { puts, errors };
}

async function readLitestreamMetrics(): Promise<string> {
  const answer = await fetch(`http://127.0.0.1:${LITESTREAM_METRICS_PORT}/metrics`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!answer.ok) throw new Error(`metrics answered ${answer.status}`);
  return answer.text();
}

export class ReplicationWatch {
  /** The time of the last write that committed through the write gate. */
  private lastWriteAt: number | null = null;
  /** The time of the first committed write not yet seen in Blob Storage, or null. */
  private pendingSince: number | null = null;
  private lastCopyAt: number | null = null;
  private lastErrorAt: number | null = null;
  // Litestream starts with the server, and its counters start at 0.
  private puts = 0;
  private errors = 0;
  private testUntil = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly readMetrics: () => Promise<string>;
  private readonly clock: () => number;
  private readonly intervalMs: number;

  constructor(options: ReplicationWatchOptions = {}) {
    this.readMetrics = options.readMetrics ?? readLitestreamMetrics;
    this.clock = options.clock ?? Date.now;
    this.intervalMs = options.intervalMs ?? 30_000;
  }

  /** A write committed (told by the write gate). */
  wrote(now: number = this.clock()): void {
    this.lastWriteAt = now;
    this.pendingSince ??= now;
  }

  /** Reads Litestream's metrics once, and updates what the watch knows. Never throws. */
  async poll(): Promise<void> {
    const now = this.clock();
    let counters: { puts: number; errors: number };
    try {
      counters = parseLitestreamMetrics(await this.readMetrics());
    } catch {
      // Without its metrics Litestream cannot be watched, which counts as an error (R7).
      this.lastErrorAt = now;
      instruments().backupErrors.add(1);
      return;
    }
    if (counters.puts > this.puts) {
      instruments().backupCopies.add(counters.puts - this.puts);
      this.lastCopyAt = now;
      if (this.pendingSince !== null) {
        // A write at least 2 seconds older than the read is in the copy; a newer one is not.
        this.pendingSince =
          this.lastWriteAt !== null && this.lastWriteAt > now - syncGapMs ? this.lastWriteAt : null;
      }
    }
    if (counters.errors > this.errors) {
      instruments().backupErrors.add(counters.errors - this.errors);
      this.lastErrorAt = now;
    }
    this.puts = counters.puts;
    this.errors = counters.errors;
    if (
      this.pendingSince !== null &&
      this.lastWriteAt !== null &&
      this.lastCopyAt !== null &&
      this.lastCopyAt > this.lastWriteAt &&
      now - this.lastWriteAt >= settleMs &&
      (this.lastErrorAt === null || this.lastErrorAt < this.lastWriteAt)
    ) {
      this.pendingSince = null;
    }
  }

  /** How long the oldest write not yet copied has waited. 0 when nothing waits. */
  lagSeconds(now: number = this.clock()): number {
    if (this.testUntil > now) return testLagSeconds;
    return this.pendingSince === null ? 0 : Math.max(0, (now - this.pendingSince) / 1000);
  }

  snapshot(now: number = this.clock()): ReplicationSnapshot {
    return {
      lastCopyAt: this.lastCopyAt,
      lagSeconds: this.lagSeconds(now),
      lastErrorAt: this.lastErrorAt,
    };
  }

  /** The alert test: until `until`, the watch reports a lag of 1,000 seconds (research R12). */
  startTest(until: number): void {
    this.testUntil = until;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.poll(), this.intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
