import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { BlobClient, ContainerClient } from "@azure/storage-blob";
import type { Logger } from "../logger.js";

export type WriterLeaseState = "active" | "handover" | "released";

export interface WriterLeaseTimings {
  /** Lease duration in seconds; Azure allows 15–60. */
  leaseSeconds: number;
  renewIntervalMs: number;
  /** How long a new holder waits for the old one to stop writing. */
  handoverTimeoutMs: number;
  /** How often to poll while waiting, and while drained. */
  pollIntervalMs: number;
}

export const defaultTimings: WriterLeaseTimings = {
  leaseSeconds: 15,
  renewIntervalMs: 5_000,
  handoverTimeoutMs: 45_000,
  pollIntervalMs: 1_000,
};

export interface WriterLeaseOptions {
  container: ContainerClient;
  holderVersion: string;
  logger: Logger;
  timings?: Partial<WriterLeaseTimings>;
  /** The instance ID. New on every start. */
  holderId?: string;
}

export const lockBlobName = "writer.lock";
export const releasedBlobName = "writer.released";

/**
 * The writer lease (ADR-020, data-model.md WriterLease). Only the holder may write the database
 * or run Litestream.
 *
 * The lease is a Blob Storage lease on `writer.lock`, whose metadata records the holder and the
 * handover state. Only the holder can change that metadata, so an instance that has lost the lease
 * reports that it has stopped writing in a second blob, `writer.released`, with its ID in the
 * metadata.
 */
export class WriterLease {
  readonly holderId: string;
  private readonly timings: WriterLeaseTimings;
  private readonly lock: BlobClient;
  private readonly released: BlobClient;
  private leaseId: string | undefined;
  /** This instance has the blob lease. */
  private leased = false;
  /** This instance has the blob lease and the handover is complete, so it may write. */
  private held = false;
  private renewTimer: NodeJS.Timeout | undefined;
  private watchTimer: NodeJS.Timeout | undefined;
  private othersSince: number | null = null;
  private readonly lostCallbacks: (() => void)[] = [];

  constructor(private readonly options: WriterLeaseOptions) {
    this.holderId = options.holderId ?? randomUUID();
    this.timings = { ...defaultTimings, ...options.timings };
    this.lock = options.container.getBlobClient(lockBlobName);
    this.released = options.container.getBlobClient(releasedBlobName);
  }

  /** True only once a handover is complete, so two instances never both report it. */
  isHeld(): boolean {
    return this.held;
  }

  /** Called once when this instance loses the lease. */
  onLost(callback: () => void): void {
    this.lostCallbacks.push(callback);
  }

  /**
   * Takes the lease. If another instance holds it, takes it over and waits until that instance
   * reports that it has stopped writing, at most the handover timeout (research R1). Throws if the
   * blob cannot be reached (FR-015).
   */
  async acquire(): Promise<void> {
    const log = this.options.logger;
    await this.ensureLockBlob();

    let previousHolder: string | undefined;
    for (;;) {
      const props = await this.lock.getProperties();
      const metadata = props.metadata ?? {};
      if (props.leaseState === "leased") {
        if (metadata.state === "handover" && this.isRecent(metadata.updated_at)) {
          // Another instance is taking over right now. Let it finish before taking over from it.
          await sleep(this.timings.pollIntervalMs);
          continue;
        }
        previousHolder = metadata.holder;
        log.info({ previous_holder: previousHolder }, "taking over the writer lease");
        await this.lock.getBlobLeaseClient().breakLease(0);
      }
      try {
        const lease = await this.lock
          .getBlobLeaseClient(randomUUID())
          .acquireLease(this.timings.leaseSeconds);
        this.leaseId = lease.leaseId;
        break;
      } catch (error) {
        if (statusOf(error) === 409) continue; // someone else took it first; look again
        throw error;
      }
    }

    this.leased = true;
    this.startRenewing();

    if (previousHolder) {
      await this.writeMetadata("handover", previousHolder);
      const releasedInTime = await this.waitForRelease(previousHolder);
      if (!this.leased) throw new Error("Lost the writer lease while waiting for the handover");
      if (releasedInTime) {
        await this.writeMetadata("released", previousHolder);
      } else {
        log.warn("the previous holder did not report a release in time; assuming it is gone");
      }
    }
    await this.writeMetadata("active");
    this.held = true;
    log.info({ holder: this.holderId }, "holding the writer lease");
  }

  /**
   * Reports that this instance has stopped writing and stopped Litestream, so that the instance
   * that took over can restore. Call after losing the lease.
   */
  async markReleased(): Promise<void> {
    await this.released
      .getBlockBlobClient()
      .upload("", 0, { metadata: { holder: this.holderId, updated_at: now() } });
  }

  /** Normal shutdown: marks the lease released and gives it up. */
  async release(): Promise<void> {
    this.stopRenewing();
    if (!this.leased) return;
    this.leased = false;
    this.held = false;
    try {
      await this.writeMetadata("released", undefined, true);
      await this.lock.getBlobLeaseClient(this.leaseId).releaseLease();
    } catch (error) {
      this.options.logger.warn({ status: statusOf(error) }, "could not release the writer lease");
    }
    await this.markReleased().catch(() => undefined);
  }

  /**
   * When this instance was first seen not holding the lease while another instance held it, or
   * null. Used by the liveness rule in drained mode.
   */
  othersHoldSince(): number | null {
    return this.othersSince;
  }

  /** Stops all timers. */
  stop(): void {
    this.stopRenewing();
    if (this.watchTimer) clearInterval(this.watchTimer);
    this.watchTimer = undefined;
  }

  private async ensureLockBlob(): Promise<void> {
    try {
      await this.lock
        .getBlockBlobClient()
        .upload("", 0, { conditions: { ifNoneMatch: "*" }, metadata: {} });
    } catch (error) {
      const status = statusOf(error);
      // 409: exists. 412: exists and is leased.
      if (status !== 409 && status !== 412) throw error;
    }
  }

  private async writeMetadata(
    state: WriterLeaseState,
    previousHolder?: string,
    force = false,
  ): Promise<void> {
    if (!this.leased && !force) throw new Error("Not holding the writer lease");
    const metadata: Record<string, string> = {
      holder: this.holderId,
      holder_version: this.options.holderVersion,
      state,
      updated_at: now(),
    };
    if (previousHolder) metadata.previous_holder = previousHolder;
    await this.lock.setMetadata(metadata, { conditions: { leaseId: this.leaseId } });
  }

  private async waitForRelease(previousHolder: string): Promise<boolean> {
    const deadline = Date.now() + this.timings.handoverTimeoutMs;
    while (Date.now() < deadline && this.leased) {
      try {
        const props = await this.released.getProperties();
        if (props.metadata?.holder === previousHolder) return true;
      } catch (error) {
        if (statusOf(error) !== 404) throw error;
      }
      await sleep(this.timings.pollIntervalMs);
    }
    return false;
  }

  private startRenewing(): void {
    this.renewTimer = setInterval(() => {
      this.lock
        .getBlobLeaseClient(this.leaseId)
        .renewLease()
        .catch((error: unknown) => this.lost(statusOf(error)));
    }, this.timings.renewIntervalMs);
    this.renewTimer.unref();
  }

  private stopRenewing(): void {
    if (this.renewTimer) clearInterval(this.renewTimer);
    this.renewTimer = undefined;
  }

  /** A failed renewal means the lease is lost: stop at once (data-model.md WriterLease rules). */
  private lost(status: number | undefined): void {
    if (!this.leased) return;
    this.leased = false;
    this.held = false;
    this.stopRenewing();
    this.options.logger.warn({ status }, "lost the writer lease");
    this.watchOthers();
    for (const callback of this.lostCallbacks) callback();
  }

  private watchOthers(): void {
    const check = async () => {
      try {
        const props = await this.lock.getProperties();
        const othersHold =
          props.leaseState === "leased" && props.metadata?.holder !== this.holderId;
        if (othersHold && this.othersSince === null) this.othersSince = Date.now();
      } catch {
        // Unreachable: leave it as it is. The liveness rule then restarts this instance.
      }
    };
    void check();
    this.watchTimer = setInterval(() => void check(), this.timings.renewIntervalMs);
    this.watchTimer.unref();
  }

  private isRecent(timestamp: string | undefined): boolean {
    if (!timestamp) return false;
    const age = Date.now() - Date.parse(timestamp);
    return age < this.timings.handoverTimeoutMs + this.timings.leaseSeconds * 1000;
  }
}

function now(): string {
  return new Date().toISOString();
}

function statusOf(error: unknown): number | undefined {
  return typeof error === "object" && error !== null && "statusCode" in error
    ? (error.statusCode as number)
    : undefined;
}
