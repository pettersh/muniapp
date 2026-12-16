import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { WriteGate } from "../../src/db/write-gate.js";
import { sweepRequests } from "../../src/join/sweep.js";
import {
  createTestApp,
  oidFor,
  useFakeMicrosoft,
  type TestApp,
} from "../support/fake-microsoft.js";
import {
  decryptFor,
  startFakePushService,
  type FakePushService,
} from "../support/fake-push-service.js";
import { askToJoin, signInRefused, stateOf } from "../support/join.js";
import { subscribeDevice, testPushSender } from "../support/push.js";
import { createList, invite } from "../support/sharing.js";
import { admin, kari, signedIn } from "../support/sync.js";

const fake = useFakeMicrosoft();
const nina = { email: "nina@example.com", name: "Nina Newcomer" };
const day = 24 * 60 * 60 * 1000;

let service: FakePushService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
});

async function setup(gate?: WriteGate) {
  service = await startFakePushService();
  const push = testPushSender();
  const t = createTestApp(fake(), { allowedEmails: "kari@example.com", push, gate });
  const administrator = await signedIn(t, admin);
  const owner = await signedIn(t, kari);
  const device = subscribeDevice(t, kari.email, push, service.endpoint(), "en");
  const listId = await createList(owner, "Holiday packing");
  const link = await invite(owner, listId);
  const person = await signInRefused(t, nina, { invitation: link.token });
  await askToJoin(person, "A secret message");
  const deps = { db: t.db, gate: t.gate, push, logger: t.logger, rules: t.rules };
  return { t, administrator, owner, device, listId, link, person, deps };
}

const row = (t: TestApp) => t.db.select().from(schema.joinRequest).get()!;

async function noticesAfter(count: number, waitMs = 1000) {
  const end = Date.now() + waitMs;
  while (service!.requests.length < count && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return service!.requests;
}

describe("expiry of requests (feature 7b research R8, FR-012)", () => {
  it("reads a request past 14 days as expired at once, and cannot approve it", async () => {
    const s = await setup();
    const id = row(s.t).id;
    s.t.db
      .update(schema.joinRequest)
      .set({ expiresAt: Date.now() - 1 })
      .where(eq(schema.joinRequest.id, id))
      .run();
    // The row still says open, but it reads as expired everywhere.
    expect(row(s.t).status).toBe("open");
    const res = await s.administrator.request(`/api/admin/requests/${id}/approve`, {
      method: "POST",
      json: {},
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "decided", status: "expired" });
    expect(await stateOf(s.person)).toMatchObject({ state: "expired" });
    expect(
      s.t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).get(),
    ).toBeUndefined();
  });

  it("is swept to expired: data cleared, fingerprint kept, and the backer told", async () => {
    const s = await setup();
    const now = Date.now() + 15 * day;
    const swept = await sweepRequests(s.deps, now);
    expect(swept).toEqual({ expired: 1, fingerprintsCleared: 0 });
    expect(row(s.t)).toMatchObject({
      status: "expired",
      decidedAt: now,
      name: null,
      email: null,
      provider: null,
      externalId: null,
      message: null,
    });
    expect(row(s.t).identityFingerprint).toMatch(/^[0-9a-f]{64}$/);
    // The administrator's first notice, then the backer's.
    const requests = await noticesAfter(2);
    const texts = requests.flatMap((r) => {
      try {
        return [JSON.parse(decryptFor(s.device, r.body)) as { kind: string; body: string }];
      } catch {
        return [];
      }
    });
    expect(texts.find((n) => n.kind === "joinDecided")?.body).toBe(
      "Someone you invited was not let in to Muni: the request expired",
    );
    // The link stays spent.
    expect(
      s.t.db.select().from(schema.invitation).where(eq(schema.invitation.id, s.link.id)).get()!
        .usedAt,
    ).not.toBeNull();
  });

  it("leaves an open request that has not run out alone", async () => {
    const s = await setup();
    expect(await sweepRequests(s.deps, Date.now() + 13 * day)).toEqual({
      expired: 0,
      fingerprintsCleared: 0,
    });
    expect(row(s.t).status).toBe("open");
  });

  it("clears a fingerprint whose decision is more than 30 days old, and keeps a newer one", async () => {
    const s = await setup();
    await s.administrator.request(`/api/admin/requests/${row(s.t).id}/decline`, {
      method: "POST",
      json: {},
    });
    const decidedAt = row(s.t).decidedAt!;
    expect(await sweepRequests(s.deps, decidedAt + 29 * day)).toMatchObject({
      fingerprintsCleared: 0,
    });
    expect(row(s.t).identityFingerprint).not.toBeNull();
    expect(await sweepRequests(s.deps, decidedAt + 30 * day)).toMatchObject({
      fingerprintsCleared: 1,
    });
    expect(row(s.t).identityFingerprint).toBeNull();
    // After 30 days the person may ask again.
    expect(oidFor(nina.email)).toBeTruthy();
  });

  it("does nothing while the write gate is closed (FR-012, SC-006)", async () => {
    let open = true;
    const s = await setup(new WriteGate(() => open));
    open = false;
    expect(await sweepRequests({ ...s.deps, gate: s.t.gate }, Date.now() + 15 * day)).toBeNull();
    open = true;
    expect(row(s.t).status).toBe("open");
  });
});
