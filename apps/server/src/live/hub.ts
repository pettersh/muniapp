import type { LiveEventName } from "@muni/shared";
import { decide, type Actor, type MembershipLookup } from "../access/policy.js";

/** One open live stream, as the hub sees it. The route wraps Hono's SSE stream in this. */
export interface LiveStream {
  send(event: LiveEventName, data: { version: number }): void;
  /** Ends the stream without an event. */
  close(): void;
}

/** What a write that changed synced rows reports (contracts/live-updates.md "Recipients"). */
export interface LiveChange {
  version: number;
  listIds: readonly string[];
}

/** Writes within this time make one event per stream, with the highest version. */
export const combineMs = 50;

interface Entry {
  actor: NonNullable<Actor>;
  stream: LiveStream;
  pending: number | null;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * The open live streams of this instance (feature 4 contracts/live-updates.md, research R2). An
 * event goes to a stream only when `decide(actor, "list.view")` allows one of the lists that
 * changed, with the live lookup: there is no message outside this check (ADR-009). Events carry
 * only the sync version, never content.
 */
export class LiveHub {
  private readonly entries = new Set<Entry>();

  constructor(private readonly lookup: MembershipLookup) {}

  /** Adds a stream for a signed-in actor. Returns a function that removes it. */
  add(actor: NonNullable<Actor>, stream: LiveStream): () => void {
    const entry: Entry = { actor, stream, pending: null, timer: undefined };
    this.entries.add(entry);
    return () => this.remove(entry);
  }

  /** Called after a write transaction commits. */
  notify(change: LiveChange): void {
    if (change.listIds.length === 0) return;
    const listIds = [...new Set(change.listIds)];
    for (const entry of this.entries) {
      const allowed = listIds.some(
        (listId) => decide(entry.actor, "list.view", { listId, lookup: this.lookup }).allow,
      );
      if (!allowed) continue;
      this.queue(entry, change.version);
    }
  }

  /**
   * Sends an event to one user's own streams only, for changes to data that belongs to that user
   * alone, such as My Day (feature 5 contracts/access-layer.md "Live events"). No list check is
   * needed: the recipient is the owner of the data. Combined with `notify` in the same 50 ms.
   */
  notifyUser(userId: string, version: number): void {
    for (const entry of this.entries) {
      if (entry.actor.userId !== userId) continue;
      this.queue(entry, version);
    }
  }

  /** Closes a user's streams without an event, as when their account is deleted. */
  closeUser(userId: string): void {
    for (const entry of [...this.entries]) {
      if (entry.actor.userId === userId) this.close(entry);
    }
  }

  /** Closes every stream: the writer lease was lost, or the server is stopping. */
  closeAll(): void {
    for (const entry of [...this.entries]) this.close(entry);
  }

  /** The number of open streams. */
  count(): number {
    return this.entries.size;
  }

  private queue(entry: Entry, version: number): void {
    entry.pending = Math.max(entry.pending ?? 0, version);
    entry.timer ??= setTimeout(() => this.flush(entry), combineMs);
  }

  private flush(entry: Entry): void {
    entry.timer = undefined;
    const version = entry.pending;
    entry.pending = null;
    if (version === null || !this.entries.has(entry)) return;
    try {
      entry.stream.send("changed", { version });
    } catch {
      this.close(entry);
    }
  }

  private close(entry: Entry): void {
    this.remove(entry);
    try {
      entry.stream.close();
    } catch {
      // Already closed.
    }
  }

  private remove(entry: Entry): void {
    clearTimeout(entry.timer);
    this.entries.delete(entry);
  }
}
