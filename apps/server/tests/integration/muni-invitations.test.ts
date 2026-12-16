import { createMuniInvitationResponse, muniInvitationListResponse } from "@muni/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import {
  createTestApp,
  useFakeMicrosoft,
  type Browser,
  type TestApp,
} from "../support/fake-microsoft.js";
import { askToJoin, passOf, signInRefused, stateOf } from "../support/join.js";
import { admin, kari, signedIn } from "../support/sync.js";

const fake = useFakeMicrosoft();
const nina = { email: "nina@example.com", name: "Nina Newcomer" };
const day = 24 * 60 * 60 * 1000;

const newApp = () => createTestApp(fake(), { allowedEmails: "kari@example.com" });

async function createLink(administrator: Browser, json: unknown = {}) {
  const res = await administrator.request("/api/admin/invitations", { method: "POST", json });
  expect(res.status).toBe(201);
  return createMuniInvitationResponse.parse(await res.json());
}

const accept = (b: Browser) => b.request("/api/auth/join/accept", { method: "POST", json: {} });
const links = (t: TestApp) => t.db.select().from(schema.muniInvitation).all();

describe("the administrator's routes (feature 7b contracts/admin-api.md)", () => {
  it("creates a link that works 7 days, keeps only its hash, and lists it", async () => {
    const t = newApp();
    const administrator = await signedIn(t, admin);
    const before = Date.now();
    const created = await createLink(administrator);
    expect(created.expiresAt).toBeGreaterThanOrEqual(before + 7 * day);
    expect(created.expiresAt).toBeLessThan(Date.now() + 7 * day + 1000);
    const [row] = links(t);
    expect(row).toMatchObject({ createdBy: expect.any(String), usedAt: null, revokedAt: null });
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(t.sqlite.prepare("select * from muni_invitation").all())).not.toContain(
      created.token,
    );
    const list = await administrator.request("/api/admin/invitations");
    expect(muniInvitationListResponse.parse(await list.json()).invitations).toEqual([
      { id: created.id, createdAt: row!.createdAt, expiresAt: created.expiresAt },
    ]);
  });

  it("lists newest first, and leaves out used, revoked and expired links", async () => {
    const t = newApp();
    const administrator = await signedIn(t, admin);
    const a = await createLink(administrator);
    const b = await createLink(administrator);
    const c = await createLink(administrator);
    t.db
      .update(schema.muniInvitation)
      .set({ createdAt: Date.now() - 3000 })
      .where(eq(schema.muniInvitation.id, a.id))
      .run();
    t.db
      .update(schema.muniInvitation)
      .set({ createdAt: Date.now() - 2000 })
      .where(eq(schema.muniInvitation.id, b.id))
      .run();
    t.db
      .update(schema.muniInvitation)
      .set({ createdAt: Date.now() - 1000 })
      .where(eq(schema.muniInvitation.id, c.id))
      .run();
    const ids = async () =>
      (
        (await (await administrator.request("/api/admin/invitations")).json()) as {
          invitations: { id: string }[];
        }
      ).invitations.map((i) => i.id);
    expect(await ids()).toEqual([c.id, b.id, a.id]);
    expect(
      (await administrator.request(`/api/admin/invitations/${b.id}`, { method: "DELETE" })).status,
    ).toBe(204);
    t.db
      .update(schema.muniInvitation)
      .set({ usedAt: Date.now() })
      .where(eq(schema.muniInvitation.id, c.id))
      .run();
    expect(await ids()).toEqual([a.id]);
  });

  it("revokes once, and twice does nothing more; an unknown link is 404", async () => {
    const t = newApp();
    const administrator = await signedIn(t, admin);
    const created = await createLink(administrator);
    const url = `/api/admin/invitations/${created.id}`;
    expect((await administrator.request(url, { method: "DELETE" })).status).toBe(204);
    const revokedAt = links(t)[0]!.revokedAt;
    expect(revokedAt).not.toBeNull();
    expect((await administrator.request(url, { method: "DELETE" })).status).toBe(204);
    expect(links(t)[0]!.revokedAt).toBe(revokedAt);
    expect(
      (
        await administrator.request(`/api/admin/invitations/${crypto.randomUUID()}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(404);
  });

  it("warns at the user limit, and goes ahead with confirmOverLimit (FR-024, FR-028)", async () => {
    const t = newApp();
    const administrator = await signedIn(t, admin);
    await administrator.request("/api/admin/settings", { method: "PATCH", json: { userLimit: 1 } });
    const refused = await administrator.request("/api/admin/invitations", {
      method: "POST",
      json: {},
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "over_limit", users: 1, limit: 1 });
    expect(links(t)).toEqual([]);
    await createLink(administrator, { confirmOverLimit: true });
    expect(links(t)).toHaveLength(1);
  });
});

describe("joining through an invitation to Muni (feature 7b US5, FR-025 to FR-028)", () => {
  async function newcomerWithLink(t: TestApp, identity = nina) {
    const administrator = await signedIn(t, admin);
    const { token, id } = await createLink(administrator);
    const person = await signInRefused(t, identity, { muniInvitation: token });
    return { administrator, token, id, person };
  }

  it("refuses the sign-in with a pass naming the invitation, and answers welcome with the administrator's name", async () => {
    const t = newApp();
    const { id, person } = await newcomerWithLink(t);
    expect(passOf(person)).toMatchObject({ m: id, i: null, o: true });
    expect(await stateOf(person)).toEqual({
      state: "welcome",
      runBy: null,
      email: nina.email,
      inviterName: "Ada Admin",
      own: true,
    });
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).get(),
    ).toBeUndefined();
  });

  it("creates the account on Join: no membership, the link used up, a confirmed session, the pass cleared", async () => {
    const t = newApp();
    const { id, person } = await newcomerWithLink(t);
    const res = await accept(person);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const created = t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).get()!;
    const adminId = t.db.select().from(schema.user).where(eq(schema.user.email, admin.email)).get()!
      .id;
    expect(created).toMatchObject({
      registeredVia: "muni_invitation",
      invitedBy: adminId,
      emailVerified: true,
    });
    expect(
      t.db.select().from(schema.membership).where(eq(schema.membership.userId, created.id)).all(),
    ).toEqual([]);
    expect(
      t.db.select().from(schema.muniInvitation).where(eq(schema.muniInvitation.id, id)).get(),
    ).toMatchObject({ usedAt: expect.any(Number), usedBy: created.id });
    expect(passOf(person)).toBeNull();
    // Signed in at once, with a confirmed session.
    const me = await person.request("/api/me");
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ email: nina.email });
    expect(
      t.db.select().from(schema.session).where(eq(schema.session.userId, created.id)).get()!
        .confirmedAt,
    ).toBeInstanceOf(Date);
    // The home page is empty.
    const pull = await person.request("/api/sync/pull?since=0");
    expect((await pull.json()).lists).toEqual([]);
  });

  it("withdraws an open request of the person", async () => {
    const t = newApp();
    const person = await signInRefused(t, nina);
    await askToJoin(person, "A secret message");
    const administrator = await signedIn(t, admin);
    const { token } = await createLink(administrator);
    const again = await signInRefused(t, nina, { muniInvitation: token });
    expect(await stateOf(again)).toMatchObject({ state: "welcome" });
    expect((await accept(again)).status).toBe(200);
    expect(t.db.select().from(schema.joinRequest).get()).toMatchObject({
      status: "withdrawn",
      name: null,
      email: null,
      message: null,
      identityFingerprint: null,
    });
  });

  it("refuses a pass that is not the browser's own with 403", async () => {
    const t = newApp();
    const administrator = await signedIn(t, admin);
    const { token } = await createLink(administrator);
    const app = t.browser();
    const sheet = t.browser();
    await app.signIn(nina, { callbackIn: sheet, muniInvitation: token });
    expect(await stateOf(sheet)).toMatchObject({ state: "welcome", own: false });
    const res = await accept(sheet);
    expect(res.status).toBe(403);
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).get(),
    ).toBeUndefined();
    // The app that started the sign-in gets its own pass, and can join.
    expect(await (await app.request("/api/auth/handoff/status")).json()).toEqual({ state: "join" });
    expect((await accept(app)).status).toBe(200);
  });

  it.each([
    ["used", { usedAt: 1 }],
    ["revoked", { revokedAt: 1 }],
    ["expired", { expiresAt: 1 }],
  ])("answers 409 unavailable for a %s link, and makes no account", async (_name, change) => {
    const t = newApp();
    const { id, person } = await newcomerWithLink(t);
    t.db.update(schema.muniInvitation).set(change).where(eq(schema.muniInvitation.id, id)).run();
    const res = await accept(person);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, nina.email)).get(),
    ).toBeUndefined();
  });

  it("answers 409 to a second use of the link", async () => {
    const t = newApp();
    const { token, person } = await newcomerWithLink(t);
    const other = await signInRefused(
      t,
      { email: "nils@example.com", name: "Nils" },
      { muniInvitation: token },
    );
    expect((await accept(person)).status).toBe(200);
    expect((await accept(other)).status).toBe(409);
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, "nils@example.com")).get(),
    ).toBeUndefined();
  });

  it("stops working when the administrator's link creator is no longer the administrator", async () => {
    const t = newApp();
    const { person } = await newcomerWithLink(t);
    const later = createTestApp(fake(), { adminEmail: "kari@example.com", database: t.database });
    person.app = later.app;
    expect((await accept(person)).status).toBe(409);
  });

  it("answers member for an address that already has an account, and leaves the link unused", async () => {
    const t = newApp();
    const administrator = await signedIn(t, admin);
    const { token, id } = await createLink(administrator);
    const user = await signedIn(t, kari);
    // A signed-in person opens the link: the app asks lookup, which says member for every token.
    const lookup = await user.request("/api/muni-invitations/lookup", {
      method: "POST",
      json: { token },
    });
    expect(await lookup.json()).toEqual({ status: "member" });
    // Someone who has an account but signs in with a pass anyway (the account was made meanwhile).
    const person = await signInRefused(t, nina, { muniInvitation: token });
    t.db
      .insert(schema.user)
      .values({
        id: crypto.randomUUID(),
        name: "Nina",
        email: nina.email,
        registeredVia: "allowlist",
      })
      .run();
    const res = await accept(person);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "member" });
    expect(
      t.db.select().from(schema.muniInvitation).where(eq(schema.muniInvitation.id, id)).get(),
    ).toMatchObject({ usedAt: null, usedBy: null });
    expect((await person.request("/api/me")).status).toBe(401);
  });

  it("logs outcomes only: no address, name or token", async () => {
    const t = newApp();
    const { token, person } = await newcomerWithLink(t);
    await accept(person);
    const text = t.logLines.join("\n");
    expect(text).toContain("muni_invitation");
    for (const secret of [nina.email, "Nina Newcomer", token]) expect(text).not.toContain(secret);
  });
});
