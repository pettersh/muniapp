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
  /**
   * How long after it last saw another holder a drained instance still counts the lease as held
   * by someone else (the liveness rule, ADR-022).
   */
  othersHeldWindowMs: number;
}

export const defaultTimings: WriterLeaseTimings = {
  leaseSeconds: 15,
  renewIntervalMs: 5_000,
  handoverTimeoutMs: 45_000,
  pollIntervalMs: 1_000,
  othersHeldWindowMs: 15_000,
};

export interface WriterLeaseOptions {
  container: ContainerClient;
  holderVersion: string;
  /**
   * The Container Apps revision (`CONTAINER_APP_REVISION`), or null outside Container Apps. Orders
   * the instances: an older revision never takes the lease over from a newer one (ADR-022).
   */
  revision?: string | null;
  logger: Logger;
  timings?: Partial<WriterLeaseTimings>;
  /** The instance ID. New on every start. */
  holderId?: string;
}

export const lockBlobName = "writer.lock";
export const releasedBlobName = "writer.released";
export const revisionsBlobName = "writer.revisions";

/** How many revisions the revision list keeps. Far more than can run at once. */
const maxRevisions = 100;

/**
 * The writer lease (ADR-022, data-model.md WriterLease). Only the holder may write the database
 * or run Litestream.
 *
 * The lease is a Blob Storage lease on `writer.lock`, whose metadata records the holder, its
 * revision and the handover state. Only the holder can change that metadata, so an instance that
 * has lost the lease reports that it has stopped writing in a second blob, `writer.released`, with
 * its ID in the metadata. A third blob, `writer.revisions`, lists the revisions in the order they
 * first started, so an older revision that the platform starts again does not take over.
 */
export class WriterLease {
  readonly holderId: string;
  private readonly timings: WriterLeaseTimings;
  private readonly lock: BlobClient;
  private readonly released: BlobClient;
  private readonly revisions: BlobClient;
  private leaseId: string | undefined;
  /** This instance has the blob lease. */
  private leased = false;
  /** This instance has the blob lease and the handover is complete, so it may write. */
  private held = false;
  private renewTimer: NodeJS.Timeout | undefined;
  private watchTimer: NodeJS.Timeout | undefined;
  /** When this instance, after losing the lease, last saw another instance hold it. */
  private othersLastHeldAt: number | null = null;
  private readonly lostCallbacks: (() => void)[] = [];

  constructor(private readonly options: WriterLeaseOptions) {
    this.holderId = options.holderId ?? randomUUID();
    this.timings = { ...defaultTimings, ...options.timings };
    this.lock = options.container.getBlobClient(lockBlobName);
    this.released = options.container.getBlobClient(releasedBlobName);
    this.revisions = options.container.getBlobClient(revisionsBlobName);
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
   * reports that it has stopped writing, at most the handover timeout (research R1). If the holder
   * runs a newer revision, waits until the lease is free instead (ADR-022). Throws if the blob
   * cannot be reached (FR-015).
   */
  async acquire(): Promise<void> {
    const log = this.options.logger;
    await this.ensureLockBlob();
    await this.registerRevision();

    let previousHolder: string | undefined;
    let waitingLogged = false;
    for (;;) {
      const props = await this.lock.getProperties();
      const metadata = props.metadata ?? {};
      if (props.leaseState === "leased") {
        const settling =
          metadata.state === "handover" ||
          // Released by the last holder, and leased since: the new holder has not written its
          // metadata yet, so the metadata does not say who holds it.
          metadata.state === "released";
        if (settling && this.isRecent(metadata.updated_at)) {
          // Another instance is taking over right now. Let it finish before taking over from it.
          await sleep(this.timings.pollIntervalMs);
          continue;
        }
        if (await this.holderIsNewer(metadata.holder_revision)) {
          if (!waitingLogged) {
            log.info(
              { holder_revision: metadata.holder_revision },
              "a newer revision holds the writer lease; waiting until it is free",
            );
            waitingLogged = true;
          }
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
   * Whether another instance holds the lease now: seen holding it within the last
   * `othersHeldWindowMs`. Checked only after this instance lost the lease. Used by the liveness
   * rule in drained mode (ADR-022).
   */
  othersHoldLease(): boolean {
    return (
      this.othersLastHeldAt !== null &&
      Date.now() - this.othersLastHeldAt < this.timings.othersHeldWindowMs
    );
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

  /** Adds this instance's revision to the revision list, the first time the revision starts. */
  private async registerRevision(): Promise<void> {
    const revision = this.options.revision;
    if (!revision) return;
    for (let attempt = 0; attempt < 20; attempt++) {
      const { list, etag } = await this.readRevisions();
      if (list.includes(revision)) return;
      const body = JSON.stringify([...list, revision].slice(-maxRevisions));
      try {
        await this.revisions.getBlockBlobClient().upload(body, Buffer.byteLength(body), {
          conditions: etag ? { ifMatch: etag } : { ifNoneMatch: "*" },
          blobHTTPHeaders: { blobContentType: "application/json" },
        });
        return;
      } catch (error) {
        const status = statusOf(error);
        // Another instance changed the list at the same time; read it again.
        if (status !== 409 && status !== 412) throw error;
      }
    }
    throw new Error("Could not record the revision in the revision list");
  }

  private async readRevisions(): Promise<{ list: string[]; etag?: string }> {
    try {
      const response = await this.revisions.download();
      const chunks: Buffer[] = [];
      for await (const chunk of response.readableStreamBody ?? []) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
      }
      const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "[]");
      const list = Array.isArray(parsed)
        ? parsed.filter((r): r is string => typeof r === "string")
        : [];
      return { list, etag: response.etag };
    } catch (error) {
      if (statusOf(error) === 404) return { list: [] };
      if (error instanceof SyntaxError) return { list: [] };
      throw error;
    }
  }

  /** Whether the holder's revision started after this instance's revision did. */
  private async holderIsNewer(holderRevision: string | undefined): Promise<boolean> {
    const own = this.options.revision;
    if (!own || !holderRevision || holderRevision === own) return false;
    const { list } = await this.readRevisions();
    const mine = list.indexOf(own);
    const theirs = list.indexOf(holderRevision);
    return mine !== -1 && theirs > mine;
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
    if (this.options.revision) metadata.holder_revision = this.options.revision;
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
        if (othersHold) this.othersLastHeldAt = Date.now();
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
