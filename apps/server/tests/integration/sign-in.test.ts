import { count, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as schema from "../../src/db/schema.js";
import {
  createTestApp,
  graph,
  oidFor,
  personalAccountTenant,
  useFakeMicrosoft,
  type TestApp,
} from "../support/fake-microsoft.js";
import { passOf } from "../support/join.js";
import { createList, invite } from "../support/sharing.js";

const fake = useFakeMicrosoft();

const kari = { email: "kari@example.com", name: "Kari Nordmann" };
const day = 24 * 60 * 60 * 1000;

function rows(t: TestApp) {
  const n = (table: typeof schema.user | typeof schema.account | typeof schema.session) =>
    t.db.select({ n: count() }).from(table).get()!.n;
  return { users: n(schema.user), accounts: n(schema.account), sessions: n(schema.session) };
}

/** The `error` code when the location is the sign-in page, otherwise null. */
function signInError(location: string | null): string | null {
  if (!location) return null;
  const url = new URL(location, "http://x");
  return url.pathname === "/sign-in" ? url.searchParams.get("error") : null;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("sign in with a Microsoft account (US1)", () => {
  it("creates one user and one session, and lands on returnTo (scenario 1.3)", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const result = await browser.signIn(kari, { returnTo: "/settings" });
    expect(result.location).toBe("/settings");
    expect(rows(t)).toEqual({ users: 1, accounts: 1, sessions: 1 });
    const me = await browser.request("/api/me");
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      displayName: "Kari Nordmann",
      email: "kari@example.com",
    });
  });

  it("reuses the user on a second sign-in (scenario 1.4, FR-007)", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn(kari);
    const id = t.db.select().from(schema.user).get()!.id;
    await t.browser().signIn(kari);
    expect(rows(t)).toMatchObject({ users: 1, accounts: 1, sessions: 2 });
    expect(t.db.select().from(schema.user).get()!.id).toBe(id);
  });

  it("refuses an account outside the personal-account tenant, with no user row", async () => {
    const t = createTestApp(fake());
    const result = await t.browser().signIn({
      ...kari,
      tid: "72f988bf-86f1-41af-91ab-2d7cd011db47",
    });
    expect(signInError(result.location)).toBe("personal_accounts_only");
    expect(rows(t)).toEqual({ users: 0, accounts: 0, sessions: 0 });
  });

  it("refuses a token without an email address with email_not_found", async () => {
    const t = createTestApp(fake());
    const result = await t.browser().signIn({ name: "Kari" });
    expect(signInError(result.location)).toBe("email_not_found");
    expect(rows(t).users).toBe(0);
  });

  it("sends a cancelled sign-in back with access_denied", async () => {
    const t = createTestApp(fake());
    const result = await t.browser().signIn({ ...kari, cancel: true });
    expect(result.location).toMatch(/^\/sign-in\?error=access_denied/);
  });

  it("stores no picture without one at Microsoft, no tokens, no IP address or user agent (AC-01, R7, NF-13)", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn(kari);
    const user = t.db.select().from(schema.user).get()!;
    const account = t.db.select().from(schema.account).get()!;
    const session = t.db.select().from(schema.session).get()!;
    expect(user.image).toBeNull();
    expect(user.emailVerified).toBe(true);
    expect(account).toMatchObject({ accessToken: null, refreshToken: null, idToken: null });
    expect(session).toMatchObject({ ipAddress: null, userAgent: null });
  });

  it("sets an HttpOnly, SameSite=Lax session cookie for 90 days (FR-005)", async () => {
    const t = createTestApp(fake());
    const result = await t.browser().signIn(kari);
    const cookie = result.setCookies.find((c) => c.startsWith("better-auth.session_token="));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=7776000/);
    expect(cookie).toMatch(/Path=\//);
  });

  it("moves the expiry forward when used after a day, and refuses an expired session (scenario 1.5, SC-005)", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    await browser.signIn(kari);
    const before = t.db.select().from(schema.session).get()!.expiresAt.getTime();

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * day);
    const me = await browser.request("/api/me");
    expect(me.status).toBe(200);
    expect(me.headers.getSetCookie().some((c) => c.includes("Max-Age=7776000"))).toBe(true);
    const after = t.db.select().from(schema.session).get()!.expiresAt.getTime();
    expect(after - before).toBeGreaterThanOrEqual(2 * day - 60_000);
    expect(t.db.select().from(schema.user).get()!.lastActiveAt?.getTime()).toBeGreaterThan(
      before - 90 * day,
    );

    // Within a day of the last refresh, nothing is written.
    vi.setSystemTime(Date.now() + 60 * 60 * 1000);
    await browser.request("/api/me");
    expect(t.db.select().from(schema.session).get()!.expiresAt.getTime()).toBe(after);

    vi.setSystemTime(after + 60_000);
    expect((await browser.request("/api/me")).status).toBe(401);
  });

  it("updates a changed email in lower case, and keeps the name the user chose (FR-018)", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const oid = oidFor(kari.email);
    await browser.signIn({ ...kari, oid });
    const patch = await browser.request("/api/me", {
      method: "PATCH",
      json: { displayName: "Kari N" },
    });
    expect(patch.status).toBe(200);
    await t.browser().signIn({ email: "Kari.New@Example.com", name: "Kari Nordmann", oid });
    const user = t.db.select().from(schema.user).get()!;
    expect(user.email).toBe("kari.new@example.com");
    expect(user.name).toBe("Kari N");
    expect(rows(t).users).toBe(1);
  });

  it("stores the Microsoft identity, with no password, and refuses email-and-password sign-in (FR-003, AC-08)", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    await browser.signIn(kari);
    const account = t.db.select().from(schema.account).get()!;
    expect(account).toMatchObject({
      providerId: "microsoft",
      accountId: oidFor(kari.email),
      password: null,
    });
    for (const path of ["/api/auth/sign-up/email", "/api/auth/sign-in/email"]) {
      const res = await t.browser().request(path, {
        method: "POST",
        json: { email: "kari@example.com", password: "a-password-123", name: "Kari" },
      });
      expect(res.status, path).toBeGreaterThanOrEqual(400);
      expect(res.headers.getSetCookie().join(";")).not.toContain("session_token=");
    }
    expect(rows(t).users).toBe(1);
  });

  it("creates exactly one user when two sign-ins for a new address reach the callback together", async () => {
    const t = createTestApp(fake());
    const a = t.browser();
    const b = t.browser();
    const startA = await a.startSignIn();
    const startB = await b.startSignIn();
    const callbackA = await a.approveAtMicrosoft(startA.microsoftUrl, kari);
    const callbackB = await b.approveAtMicrosoft(startB.microsoftUrl, kari);
    const results = await Promise.all([a.follow(callbackA), b.follow(callbackB)]);
    expect(rows(t).users).toBe(1);
    for (const result of results) {
      expect(result.location === "/" || result.location?.startsWith("/sign-in?error=")).toBe(true);
    }
    expect(results.some((r) => r.location === "/")).toBe(true);
  });

  it("limits sign-in starts per client address (research R17)", async () => {
    const t = createTestApp(fake());
    const social = (browser: ReturnType<TestApp["browser"]>, forwardedFor?: string) =>
      browser.request("/api/auth/sign-in/social", {
        method: "POST",
        json: { provider: "microsoft", callbackURL: "/", errorCallbackURL: "/sign-in" },
        headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : {},
      });
    const one = t.browser("198.51.100.10");
    for (let i = 0; i < 3; i++) expect((await social(one)).status).toBe(200);
    expect((await social(one)).status).toBe(429);
    // A spoofed first entry does not help: the ingress's last entry is the one counted.
    expect((await social(t.browser("192.0.2.1"), "192.0.2.99, 198.51.100.10")).status).toBe(429);
    expect((await social(t.browser("198.51.100.11"))).status).toBe(200);
  });
});

describe("only invited people get an account (US2)", () => {
  it("turns away an address that is neither administrator nor allowlisted, with a join pass and no rows (FR-001, SC-001)", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const result = await browser.signIn({ email: "ola@example.com", name: "Ola" });
    expect(signInError(result.location)).toBe("join_needed");
    expect(rows(t)).toEqual({ users: 0, accounts: 0, sessions: 0 });
    expect(browser.sessionCookie()).toBeUndefined();
    // The pass holds what Microsoft confirmed, and is the browser's own (feature 7b research R1).
    expect(passOf(browser)).toMatchObject({
      s: oidFor("ola@example.com"),
      n: "Ola",
      e: "ola@example.com",
      i: null,
      m: null,
      o: true,
    });
    const cookie = result.setCookies.find((c) => c.startsWith("muni.join="));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api(;|$)/);
    expect(cookie).toMatch(/Max-Age=1800/);
    // The same-store handoff is used up.
    expect(t.db.select().from(schema.signInHandoff).all()).toEqual([]);
    expect(browser.cookies.has("muni.handoff")).toBe(false);
  });

  it("logs the refusal as an outcome, with no address, name or subject", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn({ email: "ola@example.com", name: "Ola Secret" });
    const text = t.logLines.join("\n");
    expect(text).toContain("join_needed");
    for (const secret of ["ola@example.com", "Ola Secret", oidFor("ola@example.com")]) {
      expect(text).not.toContain(secret);
    }
  });

  it("registers the administrator who is not on the allowlist as admin (scenario 2.2)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    const result = await t.browser().signIn({ email: "Admin@Example.com", name: "Admin" });
    expect(result.location).toBe("/");
    expect(t.db.select().from(schema.user).get()).toMatchObject({
      email: "admin@example.com",
      registeredVia: "admin",
    });
  });

  it("registers an allowlisted address given in another case as allowlist (scenario 2.5)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "  KARI@example.COM ;" });
    await t.browser().signIn({ email: "kari@EXAMPLE.com", name: "Kari" });
    expect(t.db.select().from(schema.user).get()).toMatchObject({
      email: "kari@example.com",
      registeredVia: "allowlist",
    });
  });

  it("lets a user removed from the allowlist still sign in (scenario 2.4)", async () => {
    const first = createTestApp(fake());
    await first.browser().signIn(kari);
    const later = createTestApp(fake(), { allowedEmails: "", database: first.database });
    const result = await later.browser().signIn(kari);
    expect(result.location).toBe("/");
    expect(rows(later).users).toBe(1);
  });

  it("links a new Microsoft account with an existing user's email to that user (clarification 3)", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn({ ...kari, oid: "first-account" });
    const browser = t.browser();
    const result = await browser.signIn({ ...kari, oid: "second-account" });
    expect(result.location).toBe("/");
    expect(rows(t)).toMatchObject({ users: 1, accounts: 2 });
    const userId = t.db.select().from(schema.user).get()!.id;
    expect(
      t.db.select().from(schema.account).where(eq(schema.account.userId, userId)).all(),
    ).toHaveLength(2);
    expect((await browser.request("/api/me")).status).toBe(200);
  });

  it("lets only the administrator in when the allowlist is empty", async () => {
    const t = createTestApp(fake(), { allowedEmails: "" });
    expect(signInError((await t.browser().signIn(kari)).location)).toBe("join_needed");
    expect((await t.browser().signIn({ email: "admin@example.com" })).location).toBe("/");
    expect(rows(t).users).toBe(1);
  });

  it("checks the tenant before the allowlist for a known user too", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn(kari);
    const result = await t.browser().signIn({
      ...kari,
      tid: "72f988bf-86f1-41af-91ab-2d7cd011db47",
      oid: "work-account",
    });
    expect(signInError(result.location)).toBe("personal_accounts_only");
    expect(rows(t).accounts).toBe(1);
    expect(personalAccountTenant).toBe("9188040d-6c67-4c5b-b112-36a304b66dad");
  });
});

describe("the same account on several devices (US5)", () => {
  it("gives one user and two sessions, and ending one leaves the other (scenarios 5.1, 5.2)", async () => {
    const t = createTestApp(fake());
    const phone = t.browser();
    const laptop = t.browser();
    await phone.signIn(kari);
    await laptop.signIn(kari);
    expect(rows(t)).toMatchObject({ users: 1, sessions: 2 });
    expect((await phone.request("/api/auth/sign-out", { method: "POST", json: {} })).status).toBe(
      200,
    );
    expect((await phone.request("/api/me")).status).toBe(401);
    expect((await laptop.request("/api/me")).status).toBe(200);
  });

  it("returns a name and language changed in one browser in the other (FR-021, clarification 2)", async () => {
    const t = createTestApp(fake());
    const phone = t.browser();
    const laptop = t.browser();
    await phone.signIn(kari);
    await laptop.signIn(kari);
    await phone.request("/api/me", {
      method: "PATCH",
      json: { displayName: "Kari N", language: "en" },
    });
    expect(await (await laptop.request("/api/me")).json()).toMatchObject({
      displayName: "Kari N",
      initials: "KN",
      language: "en",
    });
  });
});

describe("without sign-in configured (research R11)", () => {
  it("answers /api/auth with 503 and reports not_configured", async () => {
    const t = createTestApp(fake(), { signIn: false });
    const browser = t.browser();
    const res = await browser.request("/api/auth/sign-in/social", { method: "POST", json: {} });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "sign_in_not_configured" });
    expect(await (await browser.request("/api/session-status")).json()).toEqual({
      signIn: "not_configured",
    });
    expect((await browser.request("/api/me")).status).toBe(401);
  });
});

/** Image bytes as Microsoft Graph sends them. */
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 7)]);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(300, 3),
]);
const photo = (bytes: Buffer) => () =>
  new Response(new Uint8Array(bytes), { status: 200, headers: { "content-type": "image/jpeg" } });

describe("the user's picture at sign-in (feature 3b US5, ADR-025)", () => {
  async function signInAndGetMe(t = createTestApp(fake())) {
    const browser = t.browser();
    await browser.signIn(kari);
    const me = (await (await browser.request("/api/me")).json()) as { picture: string | null };
    return { t, me, image: t.db.select().from(schema.user).get()!.image };
  }

  it("asks Microsoft for User.Read and nothing more (FR-018, contracts/me-api.md)", async () => {
    const { microsoftUrl } = await createTestApp(fake()).browser().startSignIn();
    expect(microsoftUrl.searchParams.get("scope")?.split(" ").sort()).toEqual([
      "User.Read",
      "email",
      "openid",
      "profile",
    ]);
  });

  it("fetches the 96 px picture once per sign-in", async () => {
    let asked = "";
    graph.answer = (url) => {
      asked = url;
      return photo(jpeg)();
    };
    await signInAndGetMe();
    expect(decodeURIComponent(asked)).toBe(
      "https://graph.microsoft.com/v1.0/me/photos/96x96/$value",
    );
    expect(graph.requests).toBe(1);
  });

  it("keeps a JPEG as a data URL, and returns it from GET /api/me", async () => {
    graph.answer = photo(jpeg);
    const { me, image } = await signInAndGetMe();
    const expected = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
    expect(image).toBe(expected);
    expect(me.picture).toBe(expected);
  });

  it("labels a PNG by its bytes, not by what Better Auth says", async () => {
    graph.answer = photo(png);
    const { image } = await signInAndGetMe();
    expect(image).toBe(`data:image/png;base64,${png.toString("base64")}`);
  });

  it("keeps null when Microsoft has no picture (404)", async () => {
    graph.answer = () => new Response(null, { status: 404 });
    const { me, image } = await signInAndGetMe();
    expect(image).toBeNull();
    expect(me.picture).toBeNull();
  });

  it("still signs in, without a picture, when Graph cannot be reached (FR-019)", async () => {
    graph.answer = () => {
      throw new TypeError("fetch failed");
    };
    const { t, me, image } = await signInAndGetMe();
    expect(rows(t)).toMatchObject({ users: 1, sessions: 1 });
    expect(image).toBeNull();
    expect(me.picture).toBeNull();
  });

  it.each([
    ["over 64 KB", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50_000, 1)])],
    ["of another type", Buffer.from("GIF89a and more bytes of a gif")],
  ])("keeps null for a picture %s", async (_label, bytes) => {
    graph.answer = photo(bytes);
    const { image } = await signInAndGetMe();
    expect(image).toBeNull();
  });

  it("follows Microsoft at the next sign-in: a removed picture is cleared (FR-019)", async () => {
    graph.answer = photo(jpeg);
    const t = createTestApp(fake());
    await t.browser().signIn(kari);
    expect(t.db.select().from(schema.user).get()!.image).toMatch(/^data:image\/jpeg/);

    graph.answer = photo(png);
    await t.browser().signIn(kari);
    expect(t.db.select().from(schema.user).get()!.image).toMatch(/^data:image\/png/);

    graph.answer = () => new Response(null, { status: 404 });
    await t.browser().signIn(kari);
    expect(t.db.select().from(schema.user).get()!.image).toBeNull();
  });
});

describe("signing in through an invitation (feature 7b: it leads to a request, not an account)", () => {
  const newcomer = { email: "nina@example.com", name: "Nina Newcomer" };

  async function ownerWithLink(t: TestApp) {
    const owner = t.browser();
    await owner.signIn(kari);
    const listId = await createList(owner);
    const created = await invite(owner, listId);
    return { owner, listId, ...created };
  }

  it("refuses a person with a valid link, makes no account, and carries the link in the pass (FR-001, FR-006)", async () => {
    const t = createTestApp(fake());
    const { token, id } = await ownerWithLink(t);
    const before = rows(t);
    const browser = t.browser();
    const result = await browser.signIn(newcomer, { invitation: token, returnTo: "/invite" });
    expect(signInError(result.location)).toBe("join_needed");
    expect(rows(t)).toEqual(before);
    expect(passOf(browser)).toMatchObject({ e: newcomer.email, i: id, m: null, o: true });
    // The link is left as it was: no claim, not used (FR-006 "No thanks" leaves it usable).
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, id)).get(),
    ).toMatchObject({ claimedBy: null, usedAt: null });
    // The token is never stored, not even in the OAuth state, and never in the pass.
    expect(JSON.stringify(t.db.select().from(schema.verification).all())).not.toContain(token);
    expect(browser.cookies.get("muni.join")?.value).not.toContain(token);
  });

  it("carries no invitation in the pass for an unusable token, a used link or a deleted list", async () => {
    const t = createTestApp(fake());
    const { token, id, listId } = await ownerWithLink(t);
    for (const invitation of ["C".repeat(43), "nonsense"]) {
      const browser = t.browser();
      const result = await browser.signIn(newcomer, { invitation });
      expect(signInError(result.location)).toBe("join_needed");
      expect(passOf(browser)?.i).toBeNull();
    }
    t.db
      .update(schema.invitation)
      .set({ usedAt: Date.now() })
      .where(eq(schema.invitation.id, id))
      .run();
    const used = t.browser();
    await used.signIn(newcomer, { invitation: token });
    expect(passOf(used)?.i).toBeNull();
    t.db.update(schema.invitation).set({ usedAt: null }).where(eq(schema.invitation.id, id)).run();
    t.db.update(schema.list).set({ deletedAt: Date.now() }).where(eq(schema.list.id, listId)).run();
    const gone = t.browser();
    await gone.signIn(newcomer, { invitation: token });
    expect(passOf(gone)?.i).toBeNull();
    expect(rows(t).users).toBe(1);
  });

  it("signs an allowlisted person in at once, and leaves the invitation for the app (FR-005)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "kari@example.com nina@example.com" });
    const { token, id } = await ownerWithLink(t);
    const browser = t.browser();
    const result = await browser.signIn(newcomer, { invitation: token, returnTo: "/invite" });
    expect(result.location).toBe("/invite");
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, newcomer.email)).get(),
    ).toMatchObject({ registeredVia: "allowlist" });
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, id)).get(),
    ).toMatchObject({ claimedBy: null, usedAt: null });
    expect(passOf(browser)).toBeNull();
    const lookup = await browser.request("/api/invitations/lookup", {
      method: "POST",
      json: { token },
    });
    expect(await lookup.json()).toMatchObject({ status: "valid" });
  });

  it("lets the administrator and a person with an account sign in with an invitation as before", async () => {
    const t = createTestApp(fake());
    const { token } = await ownerWithLink(t);
    const admin = t.browser();
    expect(
      (await admin.signIn({ email: "admin@example.com" }, { invitation: token })).location,
    ).toBe("/");
    const owner = t.browser();
    expect((await owner.signIn(kari, { invitation: token })).location).toBe("/");
    expect(passOf(admin)).toBeNull();
  });
});

describe("a blocked user cannot sign in (feature 7 FR-010, AC-11)", () => {
  const adminIdentity = { email: "admin@example.com", name: "Ada Admin" };

  function setBlocked(t: TestApp, email: string, blocked: boolean) {
    t.db
      .update(schema.user)
      .set({ blockedAt: blocked ? new Date() : null })
      .where(eq(schema.user.email, email))
      .run();
  }

  it("redirects to /sign-in?error=account_blocked and makes no user or session, and works again after unblocking", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn(kari);
    const before = rows(t);
    t.db.delete(schema.session).run();
    const kariId = t.db.select().from(schema.user).get()!.id;
    setBlocked(t, kari.email, true);

    const refused = await t.browser().signIn(kari);
    expect(signInError(refused.location)).toBe("account_blocked");
    expect(rows(t)).toEqual({ ...before, sessions: 0 });

    setBlocked(t, kari.email, false);
    const again = await t.browser().signIn(kari);
    expect(again.location).toBe("/");
    expect(t.db.select().from(schema.user).get()!.id).toBe(kariId);
    expect(rows(t).users).toBe(1);
  });

  it("refuses a blocked user who is on the allowlist and who carries an invitation", async () => {
    const t = createTestApp(fake(), { allowedEmails: "kari@example.com jon@example.com" });
    const owner = t.browser();
    await owner.signIn(kari);
    const listId = await createList(owner);
    const { token } = await invite(owner, listId);
    const jon = { email: "jon@example.com", name: "Jon" };
    await t.browser().signIn(jon);
    t.db.delete(schema.session).run();
    setBlocked(t, jon.email, true);
    const result = await t.browser().signIn(jon, { invitation: token });
    expect(signInError(result.location)).toBe("account_blocked");
    expect(rows(t).sessions).toBe(0);
  });

  it("lets the administrator sign in even with blocked_at set", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn(adminIdentity);
    setBlocked(t, adminIdentity.email, true);
    const browser = t.browser();
    const result = await browser.signIn(adminIdentity);
    expect(result.location).toBe("/");
    expect((await browser.request("/api/me")).status).toBe(200);
  });

  it("logs the outcome and no address", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn(kari);
    setBlocked(t, kari.email, true);
    await t.browser().signIn(kari);
    const text = t.logLines.join("\n");
    expect(text).toContain("account_blocked");
    expect(text).not.toContain(kari.email);
  });
});
