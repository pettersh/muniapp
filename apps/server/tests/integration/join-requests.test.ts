import { adminRequestsResponse, type CostReading } from "@muni/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { HealthCounters } from "../../src/health/counters.js";
import * as schema from "../../src/db/schema.js";
import {
  createTestApp,
  oidFor,
  useFakeMicrosoft,
  type TestApp,
} from "../support/fake-microsoft.js";
import { askToJoin, passOf, signInRefused, stateOf } from "../support/join.js";
import { accept, createList, invite } from "../support/sharing.js";
import { admin, kari, ola, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

const nina = { email: "nina@example.com", name: "Nina Newcomer" };
const nils = { email: "nils@example.com", name: "Nils Newcomer" };
const allowlist = "kari@example.com ola@example.com";

const newApp = (options: { allowedEmails?: string } = {}) =>
  createTestApp(fake(), { allowedEmails: options.allowedEmails ?? allowlist });

async function ownerWithLink(t: TestApp) {
  const administrator = await signedIn(t, admin);
  const owner = await signedIn(t, kari);
  const listId = await createList(owner, "Holiday packing");
  const link = await invite(owner, listId);
  return { administrator, owner, listId, ...link };
}

const requests = (t: TestApp) => t.db.select().from(schema.joinRequest).all();

describe("backed requests (feature 7b US2, contracts/join-api.md)", () => {
  it("answers ask with the inviter and the list for a usable link, and parses as joinState", async () => {
    const t = newApp();
    const { token } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    expect(await stateOf(person)).toEqual({
      state: "ask",
      runBy: null,
      email: nina.email,
      via: { kind: "list", inviterName: kari.name, listName: "Holiday packing" },
      invitationGone: false,
    });
  });

  it("creates an open request with every field set, uses the link up, and answers 201 waiting (FR-006)", async () => {
    const t = newApp();
    const { token, id } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    const before = Date.now();
    const res = await askToJoin(person, "  Kari's friend  ");
    expect(res.status).toBe(201);
    const body = (await res.json()) as { state: string; backed: boolean; expiresAt: number };
    expect(body).toMatchObject({ state: "waiting", backed: true });
    expect(body.expiresAt).toBeGreaterThanOrEqual(before + 14 * 24 * 3600 * 1000);

    const [row] = requests(t);
    expect(row).toMatchObject({
      status: "open",
      name: "Nina Newcomer",
      email: nina.email,
      provider: "microsoft",
      externalId: oidFor(nina.email),
      message: "Kari's friend",
      invitationId: id,
      decidedAt: null,
      decidedBy: null,
      userId: null,
    });
    expect(row!.identityFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.identityFingerprint).not.toContain(oidFor(nina.email));
    // The link is spent, held by the request, with no account behind it yet.
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, id)).get(),
    ).toMatchObject({ usedAt: expect.any(Number), usedBy: null });
    // No account, session or user row (FR-001).
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).get(),
    ).toBeUndefined();
  });

  it("stores an empty message as null, and refuses one over 280 characters", async () => {
    const t = newApp();
    const { token } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    const tooLong = await askToJoin(person, "x".repeat(281));
    expect(tooLong.status).toBe(400);
    expect(JSON.stringify(await tooLong.json())).not.toContain("xxxx");
    expect(requests(t)).toEqual([]);
    expect((await askToJoin(person, "   ")).status).toBe(201);
    expect(requests(t)[0]!.message).toBeNull();
  });

  it("answers 409 not_allowed with the waiting state for a second request (FR-015)", async () => {
    const t = newApp();
    const { token } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    await askToJoin(person);
    const again = await askToJoin(person);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({
      error: "not_allowed",
      state: { state: "waiting", backed: true },
    });
    expect(requests(t)).toHaveLength(1);
  });

  it("gives a second person on the same link ask without a backer, and invitationGone", async () => {
    const t = newApp();
    const { token } = await ownerWithLink(t);
    const first = await signInRefused(t, nina, { invitation: token });
    const second = await signInRefused(t, nils, { invitation: token });
    await askToJoin(first);
    expect(await stateOf(second)).toMatchObject({
      state: "ask",
      via: { kind: "none" },
      invitationGone: true,
    });
  });

  it("lets two people racing for one link make exactly one backed request", async () => {
    const t = newApp();
    const { token } = await ownerWithLink(t);
    const first = await signInRefused(t, nina, { invitation: token });
    const second = await signInRefused(t, nils, { invitation: token });
    const [a, b] = await Promise.all([askToJoin(first), askToJoin(second)]);
    // Both passes carried the link while it was usable. One takes it; the other is asking without
    // a backer or is told the state.
    expect([a.status, b.status].filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
    expect(requests(t).filter((r) => r.invitationId !== null)).toHaveLength(1);
  });

  it('leaves the link usable after "No thanks", and clears the pass', async () => {
    const t = newApp();
    const { token, id } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    const res = await person.request("/api/join", { method: "DELETE" });
    expect(res.status).toBe(204);
    expect(passOf(person)).toBeNull();
    expect((await person.request("/api/join")).status).toBe(401);
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, id)).get(),
    ).toMatchObject({ usedAt: null });
    expect(requests(t)).toEqual([]);
  });

  it("withdraws a request, clears its data and fingerprint, and frees the link again", async () => {
    const t = newApp();
    const { token, id } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    await askToJoin(person, "hello");
    const res = await person.request("/api/join/request", { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ state: "ask", via: { kind: "list" } });
    expect(requests(t)[0]).toMatchObject({
      status: "withdrawn",
      name: null,
      email: null,
      provider: null,
      externalId: null,
      message: null,
      identityFingerprint: null,
    });
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, id)).get(),
    ).toMatchObject({ usedAt: null });
    // They can ask again.
    expect((await askToJoin(person)).status).toBe(201);
  });

  it("shows the owner a waiting entry with the name, and revoking it withdraws the request (FR-007)", async () => {
    const t = newApp();
    const { owner, listId, token, id } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    await askToJoin(person);
    const list = await owner.request(`/api/lists/${listId}/invitations`);
    expect(await list.json()).toEqual({
      invitations: [
        {
          id,
          createdAt: expect.any(Number),
          expiresAt: expect.any(Number),
          state: "waiting",
          requesterName: "Nina Newcomer",
        },
      ],
    });
    const revoke = await owner.request(`/api/lists/${listId}/invitations/${id}`, {
      method: "DELETE",
    });
    expect(revoke.status).toBe(204);
    expect(requests(t)[0]).toMatchObject({
      status: "withdrawn",
      name: null,
      identityFingerprint: null,
    });
    // The link stays revoked: it does not work again for the person (US2 scenario 11).
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, id)).get(),
    ).toMatchObject({ revokedAt: expect.any(Number) });
    expect(
      (await (await owner.request(`/api/lists/${listId}/invitations`)).json()).invitations,
    ).toEqual([]);
    expect(await stateOf(person)).toMatchObject({ state: "ask", via: { kind: "none" } });
  });

  it("still joins a person with an account at once, with no request (FR-005, FR-036)", async () => {
    const t = newApp();
    const { token, listId } = await ownerWithLink(t);
    const editor = await signedIn(t, ola);
    const res = await accept(editor, token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ listId });
    expect(requests(t)).toEqual([]);
  });

  it("tells a person with an open request that it is waiting when they open another owner's link", async () => {
    const t = newApp({ allowedEmails: `${allowlist} per@example.com` });
    const { token } = await ownerWithLink(t);
    const second = await signedIn(t, ola);
    const secondList = await createList(second, "Second");
    const other = await invite(second, secondList);
    const person = await signInRefused(t, nina, { invitation: token });
    await askToJoin(person);
    const again = await signInRefused(t, nina, { invitation: other.token });
    expect(await stateOf(again)).toMatchObject({ state: "waiting", backed: true });
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, other.id)).get(),
    ).toMatchObject({ usedAt: null });
  });

  it("withdraws the request when the person's address is added to the allowlist and they sign in (spec edge case 3)", async () => {
    const t = newApp();
    const { administrator, token, id } = await ownerWithLink(t);
    const person = await signInRefused(t, nina, { invitation: token });
    await askToJoin(person, "hello");
    const add = await administrator.request("/api/admin/allowlist", {
      method: "POST",
      json: { email: nina.email },
    });
    expect(add.status).toBe(201);
    const result = await t.browser().signIn(nina);
    expect(result.location).toBe("/");
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).get(),
    ).toMatchObject({
      registeredVia: "allowlist",
    });
    expect(requests(t)[0]).toMatchObject({
      status: "withdrawn",
      name: null,
      email: null,
      externalId: null,
      message: null,
      identityFingerprint: null,
    });
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, id)).get(),
    ).toMatchObject({ usedAt: null });
  });
});

describe("requests without a backer (feature 7b US4, FR-018, FR-019)", () => {
  it("answers ask without a backer, and stores a request with its message and no invitation", async () => {
    const t = newApp();
    const person = await signInRefused(t, nina);
    expect(await stateOf(person)).toMatchObject({
      state: "ask",
      via: { kind: "none" },
      invitationGone: false,
    });
    const res = await askToJoin(person, "Ola's colleague");
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ state: "waiting", backed: false });
    expect(requests(t)[0]).toMatchObject({
      status: "open",
      invitationId: null,
      message: "Ola's colleague",
    });
  });

  it("shows waiting at the next sign-in, with when it expires", async () => {
    const t = newApp();
    await askToJoin(await signInRefused(t, nina));
    const again = await signInRefused(t, nina);
    expect(await stateOf(again)).toMatchObject({
      state: "waiting",
      backed: false,
      expiresAt: requests(t)[0]!.expiresAt,
    });
  });

  it("is closed (full) at 10 open requests without a backer, and POST answers 409", async () => {
    const t = newApp();
    for (let n = 0; n < 10; n++) {
      const res = await askToJoin(
        await signInRefused(t, { email: `p${n}@example.com`, name: `P ${n}` }),
      );
      expect(res.status).toBe(201);
    }
    const eleventh = await signInRefused(t, nils);
    expect(await stateOf(eleventh)).toMatchObject({ state: "closed", reason: "full" });
    const refused = await askToJoin(eleventh);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ state: { state: "closed", reason: "full" } });
    expect(requests(t)).toHaveLength(10);
  });

  it("leaves exactly 10 when two people race for the tenth place", async () => {
    const t = newApp();
    for (let n = 0; n < 9; n++) {
      await askToJoin(await signInRefused(t, { email: `p${n}@example.com`, name: `P ${n}` }));
    }
    const a = await signInRefused(t, nina);
    const b = await signInRefused(t, nils);
    const results = await Promise.all([askToJoin(a), askToJoin(b)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(requests(t)).toHaveLength(10);
  });

  it("is closed (off) when the switch is off, and open requests stay", async () => {
    const t = newApp();
    const { administrator } = await ownerWithLink(t);
    const waiting = await signInRefused(t, nina);
    await askToJoin(waiting);
    const off = await administrator.request("/api/admin/settings", {
      method: "PATCH",
      json: { unbackedRequests: false },
    });
    expect(off.status).toBe(200);
    const other = await signInRefused(t, nils);
    expect(await stateOf(other)).toMatchObject({ state: "closed", reason: "off" });
    expect((await askToJoin(other)).status).toBe(409);
    expect(requests(t).map((r) => r.status)).toEqual(["open"]);
    expect(await stateOf(waiting)).toMatchObject({ state: "waiting" });
  });

  it("still lets a person with a backed invitation ask while the switch is off or the queue is full", async () => {
    const t = newApp();
    const { administrator, token } = await ownerWithLink(t);
    await administrator.request("/api/admin/settings", {
      method: "PATCH",
      json: { unbackedRequests: false },
    });
    const person = await signInRefused(t, nina, { invitation: token });
    expect((await askToJoin(person)).status).toBe(201);
    expect(requests(t)[0]!.invitationId).not.toBeNull();
  });

  it("tells a person whose request was declined less than 30 days ago, and refuses a new one (FR-018, US4 scenario 6)", async () => {
    const t = newApp();
    const { administrator } = await ownerWithLink(t);
    const person = await signInRefused(t, nina);
    await askToJoin(person);
    const id = requests(t)[0]!.id;
    expect(
      (
        await administrator.request(`/api/admin/requests/${id}/decline`, {
          method: "POST",
          json: {},
        })
      ).status,
    ).toBe(204);
    const again = await signInRefused(t, nina);
    expect(await stateOf(again)).toMatchObject({ state: "declined" });
    expect((await askToJoin(again)).status).toBe(409);
    expect(userId(t, kari.email)).toBeTruthy();
  });
});

describe("health and cost in the decision support (feature 8 US7, research R14)", () => {
  const near: CostReading = {
    state: "ok",
    spent: 85,
    forecast: null,
    budget: 100,
    currency: "NOK",
    readAt: 1,
  };

  it("gives each request the health and cost, read once, with no cost warning under health", async () => {
    const counters = new HealthCounters();
    counters.add("serverErrors", 12);
    const cost = vi.fn(() => near);
    const t = createTestApp(fake(), {
      allowedEmails: allowlist,
      counters,
      healthSources: { cost },
    });
    const administrator = await signedIn(t, admin);
    await askToJoin(await signInRefused(t, nina), "Hello");
    await askToJoin(await signInRefused(t, nils), "Hello");
    cost.mockClear();
    const res = await administrator.request("/api/admin/requests");
    const { requests } = adminRequestsResponse.parse(await res.json());
    expect(requests).toHaveLength(2);
    expect(cost).toHaveBeenCalledTimes(1);
    for (const request of requests) {
      expect(request.signals.health).toEqual({ warnings: ["server_errors"] });
      expect(request.signals.cost).toEqual(near);
      expect(request.assessment.warnings).toEqual(["health", "cost_near_budget"]);
      expect(request.assessment.notes).not.toContain("cost_unavailable");
    }
  });

  it("notes that cost is not available when it is not read", async () => {
    const t = createTestApp(fake(), { allowedEmails: allowlist });
    const administrator = await signedIn(t, admin);
    await askToJoin(await signInRefused(t, nina), "Hello");
    const res = await administrator.request("/api/admin/requests");
    const { requests } = adminRequestsResponse.parse(await res.json());
    expect(requests[0]!.signals.cost).toEqual({ state: "not_configured" });
    expect(requests[0]!.assessment.notes).toContain("cost_unavailable");
    expect(requests[0]!.assessment.warnings).not.toContain("health");
  });
});
