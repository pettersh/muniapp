import { count, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as schema from "../../src/db/schema.js";
import {
  createTestApp,
  oidFor,
  personalAccountTenant,
  useFakeMicrosoft,
  type TestApp,
} from "../support/fake-microsoft.js";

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

  it("stores no picture, no Microsoft tokens, no IP address or user agent (AC-01, R7, NF-13)", async () => {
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
  it("turns away an address that is neither administrator nor allowlisted, and stores nothing (scenario 2.1, SC-002)", async () => {
    const t = createTestApp(fake());
    const result = await t.browser().signIn({ email: "ola@example.com", name: "Ola" });
    expect(signInError(result.location)).toBe("not_invited");
    expect(rows(t)).toEqual({ users: 0, accounts: 0, sessions: 0 });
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
    expect(signInError((await t.browser().signIn(kari)).location)).toBe("not_invited");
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
