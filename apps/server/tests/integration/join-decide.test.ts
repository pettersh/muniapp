import { randomUUID } from "node:crypto";
import { adminRequestsResponse, approveResponse, type JoinRequestItem } from "@muni/shared";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import {
  createTestApp,
  oidFor,
  useFakeMicrosoft,
  type Browser,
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
import { admin, kari, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

const nina = { email: "nina@example.com", name: "Nina Newcomer" };
const nils = { email: "nils@example.com", name: "Nils Newcomer" };
const day = 24 * 60 * 60 * 1000;

let service: FakePushService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
});

async function requestsAfter(count: number, waitMs = 1000) {
  const end = Date.now() + waitMs;
  while (service!.requests.length < count && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return service!.requests;
}

/**
 * The administrator and Kari, who owns "Holiday packing", each with a device. Nina asks through
 * Kari's link; Nils asks without an invitation.
 */
async function setup(options: { allowedEmails?: string } = {}) {
  service = await startFakePushService();
  const pushSender = testPushSender();
  const t = createTestApp(fake(), {
    allowedEmails: options.allowedEmails ?? "kari@example.com ola@example.com",
    push: pushSender,
  });
  const administrator = await signedIn(t, admin);
  const owner = await signedIn(t, kari);
  const devices = {
    admin: subscribeDevice(t, admin.email, pushSender, service.endpoint(), "en"),
    owner: subscribeDevice(t, kari.email, pushSender, service.endpoint(), "nb"),
  };
  const listId = await createList(owner, "Holiday packing");
  const link = await invite(owner, listId);
  return { t, administrator, owner, listId, link, devices };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function backedRequest(s: Setup, identity = nina, message = "Kari's friend") {
  const person = await signInRefused(s.t, identity, { invitation: s.link.token });
  expect((await askToJoin(person, message)).status).toBe(201);
  return { person, request: requestRow(s.t, identity.email) };
}

function requestRow(t: TestApp, email: string) {
  return t.db
    .select()
    .from(schema.joinRequest)
    .all()
    .find((r) => r.email === email)!;
}

async function readRequests(administrator: Browser) {
  const res = await administrator.request("/api/admin/requests");
  expect(res.status).toBe(200);
  return adminRequestsResponse.parse(await res.json());
}

const approve = (b: Browser, id: string, json: unknown = {}) =>
  b.request(`/api/admin/requests/${id}/approve`, { method: "POST", json });
const decline = (b: Browser, id: string) =>
  b.request(`/api/admin/requests/${id}/decline`, { method: "POST", json: {} });

/** Every row of every table as text, for the search for personal data (SC-006). */
function databaseText(t: TestApp, except: string[] = []): string {
  const tables = t.sqlite
    .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'")
    .all() as { name: string }[];
  return tables
    .filter((table) => !except.includes(table.name))
    .map((table) => JSON.stringify(t.sqlite.prepare(`select * from "${table.name}"`).all()))
    .join("\n");
}

describe("reading the requests (feature 7b US3, contracts/admin-api.md)", () => {
  it("answers the open requests oldest first, parsed with the strict schema, with no list name (FR-011)", async () => {
    const s = await setup();
    const first = await backedRequest(s);
    const second = await signInRefused(s.t, nils);
    await askToJoin(second, "no invitation");
    s.t.db
      .update(schema.joinRequest)
      .set({ createdAt: Date.now() - 2 * day })
      .where(eq(schema.joinRequest.id, first.request.id))
      .run();
    const { requests, unbackedOpen } = await readRequests(s.administrator);
    expect(requests.map((r) => r.email)).toEqual([nina.email, nils.email]);
    expect(unbackedOpen).toBe(1);
    expect(requests[0]).toMatchObject({
      name: nina.name,
      message: "Kari's friend",
      via: { kind: "list", backerName: kari.name },
    });
    expect(requests[1]).toMatchObject({ via: { kind: "none" }, message: "no invitation" });
    expect(JSON.stringify(requests)).not.toContain("Holiday packing");
  });

  it("leaves out expired and decided requests", async () => {
    const s = await setup();
    const a = await backedRequest(s);
    const b = await signInRefused(s.t, nils);
    await askToJoin(b);
    s.t.db
      .update(schema.joinRequest)
      .set({ expiresAt: Date.now() - 1 })
      .where(eq(schema.joinRequest.id, a.request.id))
      .run();
    expect((await readRequests(s.administrator)).requests.map((r) => r.email)).toEqual([
      nils.email,
    ]);
    expect((await decline(s.administrator, requestRow(s.t, nils.email).id)).status).toBe(204);
    expect((await readRequests(s.administrator)).requests).toEqual([]);
  });

  it("matches every number to a count by hand (SC-007)", async () => {
    const s = await setup();
    const kariId = userId(s.t, kari.email);
    const now = Date.now();
    // Kari brought in four people: two active, one blocked, one not seen for 40 days.
    // Another user, not hers, is active too. All are live; one deleted account counts nowhere.
    const add = (name: string, changes: Partial<typeof schema.user.$inferInsert> = {}) =>
      s.t.db
        .insert(schema.user)
        .values({
          id: randomUUID(),
          name,
          email: `${randomUUID()}@example.com`,
          registeredVia: "invitation",
          invitedBy: kariId,
          lastActiveAt: new Date(now - day),
          ...changes,
        })
        .run();
    add("Active one");
    add("Active two", { lastActiveAt: new Date(now - 29 * day) });
    add("Blocked", { blockedAt: new Date(now - day) });
    add("Stale", { lastActiveAt: new Date(now - 40 * day) });
    add("Not hers", { invitedBy: null, registeredVia: "allowlist" });
    add("Deleted", { deletedAt: new Date(now - day), lastActiveAt: new Date(now - day) });
    await backedRequest(s);
    const second = await signInRefused(s.t, nils);
    await askToJoin(second);

    const [item] = (await readRequests(s.administrator)).requests;
    // Live users: admin, kari + the five live ones above = 7.
    expect(item!.signals).toMatchObject({
      users: 7,
      limit: 20,
      // Two requests are open.
      ifAllApproved: 9,
      // Seen within 30 days: admin and kari (signing in), Active one, Active two, Blocked, Not hers = 6.
      active: 6,
      listGone: false,
      backer: { broughtIn: 4, broughtInActive: 2, broughtInBlocked: 1, blocked: false },
    });
    expect(item!.signals.backer!.since).toBe(
      s.t.db
        .select()
        .from(schema.user)
        .where(eq(schema.user.id, kariId))
        .get()!
        .createdAt.getTime(),
    );
    expect(item!.assessment).toEqual({
      warnings: ["brought_in_blocked"],
      // The test installation does not read its cost (feature 8).
      notes: ["cost_unavailable"],
    });
  });

  it("warns when the backer is blocked, notes a list that is gone, and notes no backer", async () => {
    const s = await setup();
    await backedRequest(s);
    const lone = await signInRefused(s.t, nils);
    await askToJoin(lone);
    s.t.db
      .update(schema.user)
      .set({ blockedAt: new Date() })
      .where(eq(schema.user.id, userId(s.t, kari.email)))
      .run();
    s.t.db
      .update(schema.list)
      .set({ deletedAt: Date.now() })
      .where(eq(schema.list.id, s.listId))
      .run();
    const { requests } = await readRequests(s.administrator);
    const byEmail = (email: string): JoinRequestItem => requests.find((r) => r.email === email)!;
    expect(byEmail(nina.email).assessment).toEqual({
      warnings: ["backer_blocked"],
      notes: ["list_gone", "cost_unavailable"],
    });
    expect(byEmail(nils.email).assessment).toEqual({
      warnings: [],
      notes: ["no_backer", "cost_unavailable"],
    });
  });

  it("warns at the limit", async () => {
    const s = await setup();
    await backedRequest(s);
    await s.administrator.request("/api/admin/settings", {
      method: "PATCH",
      json: { userLimit: 2 },
    });
    const [item] = (await readRequests(s.administrator)).requests;
    expect(item!.assessment.warnings).toEqual(["over_limit"]);
  });

  it("is served within 200 ms with 100 users and 20 open requests", async () => {
    const s = await setup();
    const kariId = userId(s.t, kari.email);
    const now = Date.now();
    s.t.db.transaction((tx) => {
      for (let n = 0; n < 98; n++) {
        tx.insert(schema.user)
          .values({
            id: randomUUID(),
            name: `U${n}`,
            email: `u${n}@example.com`,
            registeredVia: "invitation",
            invitedBy: kariId,
            lastActiveAt: new Date(now - n * day),
          })
          .run();
      }
      for (let n = 0; n < 20; n++) {
        tx.insert(schema.joinRequest)
          .values({
            id: randomUUID(),
            status: "open",
            name: `R${n}`,
            email: `r${n}@example.com`,
            provider: "microsoft",
            externalId: `ext-${n}`,
            identityFingerprint: `fp-${n}`,
            createdAt: now - n * 1000,
            expiresAt: now + 13 * day,
          })
          .run();
      }
    });
    const started = performance.now();
    const res = await s.administrator.request("/api/admin/requests");
    const body = adminRequestsResponse.parse(await res.json());
    expect(performance.now() - started).toBeLessThan(200);
    expect(body.requests).toHaveLength(20);
  });
});

describe("approving (feature 7b research R7, FR-008, FR-016, FR-017)", () => {
  it("creates the user and the Microsoft account row, adds an editor membership, and closes the request", async () => {
    const s = await setup();
    const { request } = await backedRequest(s);
    const res = await approve(s.administrator, request.id);
    expect(res.status).toBe(200);
    expect(approveResponse.parse(await res.json())).toEqual({
      outcome: "approved",
      joinedList: true,
    });

    const created = s.t.db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, nina.email))
      .get()!;
    expect(created).toMatchObject({
      name: nina.name,
      registeredVia: "request",
      invitedBy: userId(s.t, kari.email),
      emailVerified: true,
      blockedAt: null,
    });
    const [row] = s.t.db
      .select()
      .from(schema.account)
      .where(eq(schema.account.userId, created.id))
      .all();
    expect(row).toMatchObject({
      providerId: "microsoft",
      accountId: oidFor(nina.email),
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
    expect(
      s.t.db.select().from(schema.membership).where(eq(schema.membership.userId, created.id)).get(),
    ).toMatchObject({ listId: s.listId, role: "editor", deletedAt: null });
    expect(
      s.t.db.select().from(schema.invitation).where(eq(schema.invitation.id, s.link.id)).get(),
    ).toMatchObject({ usedBy: created.id });
    expect(requestRow2(s.t, request.id)).toMatchObject({
      status: "approved",
      decidedBy: userId(s.t, admin.email),
      userId: created.id,
      name: null,
      email: null,
      provider: null,
      externalId: null,
      message: null,
      identityFingerprint: null,
    });
  });

  it("tells the backer, in their language, with no name and no list name (FR-013)", async () => {
    const s = await setup();
    const { request } = await backedRequest(s);
    await approve(s.administrator, request.id);
    // The administrator's own new-request notice came first.
    const requests = await requestsAfter(2);
    const notices = requests.map((r) => ({
      to: r,
      owner: tryDecrypt(s.devices.owner, r.body),
      admin: tryDecrypt(s.devices.admin, r.body),
    }));
    const decided = notices.find((n) => n.owner?.kind === "joinDecided")!;
    expect(decided.owner).toEqual({
      kind: "joinDecided",
      title: "Muni",
      body: "Noen du inviterte, ble sluppet inn i Muni",
      tag: `joinDecided:${request.id}`,
      url: `/lists/${s.listId}/members`,
      lang: "nb",
    });
    expect(JSON.stringify(decided.owner)).not.toContain("Nina");
    expect(JSON.stringify(decided.owner)).not.toContain("Holiday");
  });

  it("lets the new person sign in as the same user, and finds the list a member (SC-004)", async () => {
    const s = await setup();
    const { person, request } = await backedRequest(s);
    await approve(s.administrator, request.id);
    const usersBefore = s.t.db.select().from(schema.user).all().length;
    const result = await person.signIn(nina, { returnTo: "/invite" });
    expect(result.location).toBe("/invite");
    expect(s.t.db.select().from(schema.user).all()).toHaveLength(usersBefore);
    expect(
      s.t.db
        .select()
        .from(schema.account)
        .where(eq(schema.account.accountId, oidFor(nina.email)))
        .all(),
    ).toHaveLength(1);
    const lookup = await person.request("/api/invitations/lookup", {
      method: "POST",
      json: { token: s.link.token },
    });
    expect(await lookup.json()).toEqual({ status: "member", listId: s.listId });
    expect((await person.request("/api/me")).status).toBe(200);
  });

  it("makes the new person a member the owner sees (a live update reaches the list)", async () => {
    const s = await setup();
    const { request } = await backedRequest(s);
    await approve(s.administrator, request.id);
    const members = s.t.db
      .select()
      .from(schema.membership)
      .where(eq(schema.membership.listId, s.listId))
      .all();
    expect(members.map((m) => m.role).sort()).toEqual(["editor", "owner"]);
  });

  it("closes the request as approved without a second account when the address already has one (FR-017)", async () => {
    const s = await setup();
    const { request } = await backedRequest(s);
    // Nina joined through the allowlist meanwhile.
    const existing = randomUUID();
    s.t.db
      .insert(schema.user)
      .values({ id: existing, name: "Nina", email: nina.email, registeredVia: "allowlist" })
      .run();
    const res = await approve(s.administrator, request.id);
    expect(approveResponse.parse(await res.json())).toMatchObject({ outcome: "existing_account" });
    expect(
      s.t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).all(),
    ).toHaveLength(1);
    expect(requestRow2(s.t, request.id)).toMatchObject({ status: "approved", userId: existing });
  });

  it("creates the account but joins no list when the list is deleted or the backer left (spec edge case 4)", async () => {
    const s = await setup();
    const a = await backedRequest(s);
    s.t.db
      .update(schema.list)
      .set({ deletedAt: Date.now() })
      .where(eq(schema.list.id, s.listId))
      .run();
    const res = await approve(s.administrator, a.request.id);
    expect(approveResponse.parse(await res.json())).toEqual({
      outcome: "approved",
      joinedList: false,
    });
    expect(
      s.t.db
        .select()
        .from(schema.membership)
        .where(eq(schema.membership.userId, userId(s.t, nina.email)))
        .all(),
    ).toEqual([]);

    const other = await setup();
    const b = await backedRequest(other);
    other.t.db
      .update(schema.membership)
      .set({ deletedAt: Date.now() })
      .where(eq(schema.membership.userId, userId(other.t, kari.email)))
      .run();
    const res2 = await approve(other.administrator, b.request.id);
    expect(approveResponse.parse(await res2.json())).toMatchObject({ joinedList: false });
  });

  it("asks to confirm at the limit with the numbers, and goes ahead with confirmOverLimit (FR-024)", async () => {
    const s = await setup();
    const { request } = await backedRequest(s);
    await s.administrator.request("/api/admin/settings", {
      method: "PATCH",
      json: { userLimit: 2 },
    });
    const refused = await approve(s.administrator, request.id);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "over_limit", users: 2, limit: 2 });
    expect(requestRow2(s.t, request.id).status).toBe("open");
    const confirmed = await approve(s.administrator, request.id, { confirmOverLimit: true });
    expect(confirmed.status).toBe(200);
    expect(requestRow2(s.t, request.id).status).toBe("approved");
  });

  it("answers 404 for an unknown request and 409 decided for one already decided", async () => {
    const s = await setup();
    const { request } = await backedRequest(s);
    expect((await approve(s.administrator, randomUUID())).status).toBe(404);
    expect((await approve(s.administrator, "not-an-id")).status).toBe(404);
    await decline(s.administrator, request.id);
    const again = await approve(s.administrator, request.id);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "decided", status: "declined" });
  });
});

function requestRow2(t: TestApp, id: string) {
  return t.db.select().from(schema.joinRequest).where(eq(schema.joinRequest.id, id)).get()!;
}

function tryDecrypt(
  device: Parameters<typeof decryptFor>[0],
  body: Parameters<typeof decryptFor>[1],
) {
  try {
    return JSON.parse(decryptFor(device, body)) as { kind: string };
  } catch {
    return null;
  }
}

describe("declining (feature 7b FR-014, FR-015)", () => {
  it("creates no account, keeps only the fingerprint, tells the backer, and refuses a new request", async () => {
    const s = await setup();
    const { person, request } = await backedRequest(s);
    const usersBefore = s.t.db.select().from(schema.user).all().length;
    expect((await decline(s.administrator, request.id)).status).toBe(204);
    expect(s.t.db.select().from(schema.user).all()).toHaveLength(usersBefore);
    const row = requestRow2(s.t, request.id);
    expect(row).toMatchObject({
      status: "declined",
      decidedBy: userId(s.t, admin.email),
      name: null,
      email: null,
      provider: null,
      externalId: null,
      message: null,
      userId: null,
    });
    expect(row.identityFingerprint).toMatch(/^[0-9a-f]{64}$/);
    // The link stays spent.
    expect(
      s.t.db.select().from(schema.invitation).where(eq(schema.invitation.id, s.link.id)).get()!
        .usedAt,
    ).not.toBeNull();
    const state = await stateOf(person);
    expect(state).toMatchObject({ state: "declined" });
    expect((await askToJoin(person)).status).toBe(409);

    const notices = (await requestsAfter(2)).map((r) => tryDecrypt(s.devices.owner, r.body));
    expect(notices.find((n) => n?.kind === "joinDecided")).toMatchObject({
      body: "Noen du inviterte, ble ikke sluppet inn i Muni",
    });
  });

  it("lets only one of two decisions at once win, and answers 409 decided to the other", async () => {
    const s = await setup();
    const { request } = await backedRequest(s);
    const [a, b] = await Promise.all([
      approve(s.administrator, request.id),
      decline(s.administrator, request.id),
    ]);
    const statuses = [a.status, b.status];
    expect(statuses.filter((x) => x === 409)).toHaveLength(1);
    expect(statuses.filter((x) => x === 200 || x === 204)).toHaveLength(1);
  });
});

describe("what the database keeps (SC-006)", () => {
  it("holds none of the requester's name, address or message after a decline", async () => {
    const s = await setup();
    const { request } = await backedRequest(s, nina, "A secret message");
    await decline(s.administrator, request.id);
    const text = databaseText(s.t);
    for (const secret of [nina.email, "Nina Newcomer", "A secret message", oidFor(nina.email)]) {
      expect(text, secret).not.toContain(secret);
    }
  });

  it("holds none of them in the request or elsewhere but the new user, after an approval", async () => {
    const s = await setup();
    const { request } = await backedRequest(s, nina, "A secret message");
    await approve(s.administrator, request.id);
    const text = databaseText(s.t, ["user", "account"]);
    for (const secret of [nina.email, "Nina Newcomer", "A secret message", oidFor(nina.email)]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(JSON.stringify(s.t.sqlite.prepare("select * from join_request").all())).not.toMatch(
      /A secret message|nina@/,
    );
  });

  it("holds none of them after a withdrawal, and keeps no fingerprint", async () => {
    const s = await setup();
    const { person } = await backedRequest(s, nina, "A secret message");
    await person.request("/api/join/request", { method: "DELETE" });
    const text = databaseText(s.t);
    for (const secret of [nina.email, "Nina Newcomer", "A secret message", oidFor(nina.email)]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(s.t.db.select().from(schema.joinRequest).get()!.identityFingerprint).toBeNull();
  });
});

describe("the administrator's notification (FR-009, SC-002)", () => {
  it("sends one joinRequest with no name, address or message, opening the request", async () => {
    const s = await setup();
    const { request } = await backedRequest(s, nina, "A secret message");
    const requests = await requestsAfter(1);
    expect(requests).toHaveLength(1);
    expect(JSON.parse(decryptFor(s.devices.admin, requests[0]!.body))).toEqual({
      kind: "joinRequest",
      title: "Muni",
      body: "New request to join",
      tag: `joinRequest:${request.id}`,
      url: `/admin?request=${request.id}`,
      lang: "en",
    });
    expect(requests[0]!.headers.urgency).toBe("normal");
    expect(requests[0]!.headers.ttl).toBe("86400");
  });

  it("sends nothing to the administrator for a request that was refused", async () => {
    const s = await setup();
    const { person } = await backedRequest(s);
    await askToJoin(person);
    expect(await requestsAfter(2, 200)).toHaveLength(1);
  });
});
