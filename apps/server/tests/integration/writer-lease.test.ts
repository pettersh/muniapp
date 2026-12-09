import { setTimeout as sleep } from "node:timers/promises";
import type { ContainerClient } from "@azure/storage-blob";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createLogger } from "../../src/logger.js";
import {
  lockBlobName,
  WriterLease,
  type WriterLeaseTimings,
} from "../../src/storage/writer-lease.js";
import { startAzurite, type Azurite } from "./setup/azurite.js";

const timings: Partial<WriterLeaseTimings> = {
  renewIntervalMs: 500,
  handoverTimeoutMs: 4_000,
  pollIntervalMs: 100,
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

function lease(client: ContainerClient, version = "v1", extra: Partial<WriterLeaseTimings> = {}) {
  const l = new WriterLease({
    container: client,
    holderVersion: version,
    logger: createLogger("silent"),
    timings: { ...timings, ...extra },
  });
  leases.push(l);
  return l;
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

describe("writer lease (ADR-020)", () => {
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

  it("knows another instance holds the lease after losing it (liveness rule)", async () => {
    const client = await container();
    const a = lease(client);
    await a.acquire();
    expect(a.othersHoldSince()).toBeNull();
    a.onLost(() => void a.markReleased());
    await lease(client).acquire();
    await sleep(1_000);
    expect(a.othersHoldSince()).not.toBeNull();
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
