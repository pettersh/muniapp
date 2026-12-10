import { setTimeout as sleep } from "node:timers/promises";
import type { ContainerClient } from "@azure/storage-blob";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createLogger } from "../../src/logger.js";
import {
  lockBlobName,
  revisionsBlobName,
  WriterLease,
  type WriterLeaseTimings,
} from "../../src/storage/writer-lease.js";
import { startAzurite, type Azurite } from "./setup/azurite.js";

const timings: Partial<WriterLeaseTimings> = {
  renewIntervalMs: 500,
  handoverTimeoutMs: 4_000,
  pollIntervalMs: 100,
  othersHeldWindowMs: 1_500,
};

let azurite: Azurite;
const leases: WriterLease[] = [];

beforeAll(async () => {
  azurite = await startAzurite();
});

afterAll(async () => {
  await azurite?.stop();
});

afterEach(() => {
  while (leases.length) leases.pop()?.stop();
});

async function container(): Promise<ContainerClient> {
  const settings = await azurite.createContainer();
  return azurite.service.getContainerClient(settings.container);
}

function lease(
  client: ContainerClient,
  version = "v1",
  extra: Partial<WriterLeaseTimings> = {},
  revision: string | null = null,
) {
  const l = new WriterLease({
    container: client,
    holderVersion: version,
    revision,
    logger: createLogger("silent"),
    timings: { ...timings, ...extra },
  });
  leases.push(l);
  return l;
}

async function revisions(client: ContainerClient): Promise<string[]> {
  const buffer = await client.getBlobClient(revisionsBlobName).downloadToBuffer();
  return JSON.parse(buffer.toString("utf8")) as string[];
}

/** Resolves with the result, or with "timeout" if the promise takes longer. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | "timeout"> {
  return Promise.race([promise, sleep(ms).then(() => "timeout" as const)]);
}

async function metadata(client: ContainerClient) {
  const props = await client.getBlobClient(lockBlobName).getProperties();
  return { ...props.metadata, leaseState: props.leaseState };
}

/** Records the lock blob's metadata and both instances' view until stopped. */
function observe(client: ContainerClient, a: WriterLease, b: WriterLease) {
  const states: string[] = [];
  let bothHeld = false;
  let running = true;
  const look = async () => {
    if (a.isHeld() && b.isHeld()) bothHeld = true;
    const m = await metadata(client);
    if (m.state && states.at(-1) !== m.state) states.push(m.state);
    if (m.state === "handover") expect(m.previous_holder).toBe(a.holderId);
  };
  const done = (async () => {
    while (running) {
      await look();
      await sleep(25);
    }
    await look();
  })();
  return {
    stop: async () => {
      running = false;
      await done;
      return { states, bothHeld };
    },
  };
}

describe("writer lease (ADR-022)", () => {
  it("acquires a free lease and records itself as the active holder", async () => {
    const client = await container();
    const a = lease(client, "muniapp-2026-12-09_1432");
    await a.acquire();
    expect(a.isHeld()).toBe(true);
    const m = await metadata(client);
    expect(m).toMatchObject({
      holder: a.holderId,
      holder_version: "muniapp-2026-12-09_1432",
      state: "active",
      leaseState: "leased",
    });
    expect(m.previous_holder).toBeUndefined();
    expect(Date.parse(m.updated_at!)).toBeGreaterThan(Date.now() - 10_000);
  });

  it("keeps the lease beyond its 15 s duration by renewing it", async () => {
    const client = await container();
    const a = lease(client);
    await a.acquire();
    await sleep(16_000);
    expect(a.isHeld()).toBe(true);
    expect((await metadata(client)).leaseState).toBe("leased");
  });

  it("hands over: handover state, the old holder drains and releases, the new one proceeds", async () => {
    const client = await container();
    const a = lease(client, "v1");
    await a.acquire();
    let lostAt = 0;
    a.onLost(() => {
      lostAt = Date.now();
      void a.markReleased();
    });

    const b = lease(client, "v2");
    const observer = observe(client, a, b);
    await b.acquire();
    const acquiredAt = Date.now();
    const { states, bothHeld } = await observer.stop();

    expect(a.isHeld()).toBe(false);
    expect(lostAt).toBeGreaterThan(0);
    expect(lostAt).toBeLessThanOrEqual(acquiredAt);
    expect(b.isHeld()).toBe(true);
    expect(states).toContain("handover");
    expect(states.at(-1)).toBe("active");
    expect(bothHeld).toBe(false);
    expect(await metadata(client)).toMatchObject({ holder: b.holderId, state: "active" });
  });

  it("proceeds after the handover timeout when the old holder never reports a release", async () => {
    const client = await container();
    const a = lease(client);
    await a.acquire();
    a.onLost(() => undefined); // drains, but never calls markReleased

    const b = lease(client, "v2", { handoverTimeoutMs: 2_000 });
    const observer = observe(client, a, b);
    const started = Date.now();
    await b.acquire();
    const { bothHeld } = await observer.stop();

    expect(Date.now() - started).toBeGreaterThanOrEqual(2_000);
    expect(b.isHeld()).toBe(true);
    expect(a.isHeld()).toBe(false);
    expect(bothHeld).toBe(false);
  });

  it("knows whether another instance holds the lease now, after losing it (liveness rule)", async () => {
    const client = await container();
    const a = lease(client);
    await a.acquire();
    expect(a.othersHoldLease()).toBe(false);
    a.onLost(() => void a.markReleased());
    const b = lease(client);
    await b.acquire();
    await sleep(1_000);
    expect(a.othersHoldLease()).toBe(true);

    // The instance that took over stops: the lease is free, so the drained one may restart.
    await b.release();
    await sleep(2_500);
    expect(a.othersHoldLease()).toBe(false);
  });

  it("records each revision once, in the order they first start", async () => {
    const client = await container();
    const a = lease(client, "v1", {}, "ca-muni-test--r1");
    await a.acquire();
    a.onLost(() => void a.markReleased());
    const b = lease(client, "v2", {}, "ca-muni-test--r2");
    await b.acquire();

    expect(await revisions(client)).toEqual(["ca-muni-test--r1", "ca-muni-test--r2"]);
    expect(await metadata(client)).toMatchObject({
      holder: b.holderId,
      holder_revision: "ca-muni-test--r2",
      state: "active",
    });
  });

  it("does not let an older revision that starts again take over; it waits until the lease is free", async () => {
    const client = await container();
    const old = lease(client, "v1", {}, "ca-muni-test--r1");
    await old.acquire();
    old.onLost(() => void old.markReleased());
    const current = lease(client, "v2", {}, "ca-muni-test--r2");
    await current.acquire();
    await old.release();

    // The platform starts the old revision again while the new one holds the lease.
    const restarted = lease(client, "v1", {}, "ca-muni-test--r1");
    const acquiring = restarted.acquire();
    expect(await within(acquiring, 3_000)).toBe("timeout");
    expect(current.isHeld()).toBe(true);
    expect(restarted.isHeld()).toBe(false);
    expect(await metadata(client)).toMatchObject({ holder: current.holderId, state: "active" });

    // Once the newer revision is gone, the old one takes the free lease, without a handover.
    await current.release();
    await acquiring;
    expect(restarted.isHeld()).toBe(true);
    const m = await metadata(client);
    expect(m).toMatchObject({ holder: restarted.holderId, holder_revision: "ca-muni-test--r1" });
    expect(m.previous_holder).toBeUndefined();
    expect(await revisions(client)).toEqual(["ca-muni-test--r1", "ca-muni-test--r2"]);
  });

  it("lets a new revision take over, also a rollback to an older version", async () => {
    const client = await container();
    const a = lease(client, "v2", {}, "ca-muni-test--r1");
    await a.acquire();
    a.onLost(() => void a.markReleased());
    const rollback = lease(client, "v1", {}, "ca-muni-test--r2");
    expect(await within(rollback.acquire(), 5_000)).not.toBe("timeout");
    expect(rollback.isHeld()).toBe(true);
    expect(a.isHeld()).toBe(false);
  });

  it("lets another replica of the holder's revision take over", async () => {
    const client = await container();
    const a = lease(client, "v1", {}, "ca-muni-test--r1");
    await a.acquire();
    a.onLost(() => void a.markReleased());
    const b = lease(client, "v1", {}, "ca-muni-test--r1");
    expect(await within(b.acquire(), 5_000)).not.toBe("timeout");
    expect(b.isHeld()).toBe(true);
    expect(await revisions(client)).toEqual(["ca-muni-test--r1"]);
  });

  it("releases on normal shutdown, so the next instance needs no handover", async () => {
    const client = await container();
    const a = lease(client);
    await a.acquire();
    await a.release();
    expect(await metadata(client)).toMatchObject({ state: "released", leaseState: "available" });

    const b = lease(client);
    const started = Date.now();
    await b.acquire();
    expect(Date.now() - started).toBeLessThan(1_000);
    expect((await metadata(client)).previous_holder).toBeUndefined();
  });

  it("throws when the container does not exist", async () => {
    const settings = azurite.missingContainer();
    const l = lease(azurite.service.getContainerClient(settings.container));
    await expect(l.acquire()).rejects.toThrow();
    expect(l.isHeld()).toBe(false);
  });
});
