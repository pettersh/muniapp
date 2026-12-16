import { count } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft, type TestApp } from "../support/fake-microsoft.js";
import { errorOf, passOf, passes } from "../support/join.js";

const fake = useFakeMicrosoft();
const kari = { email: "kari@example.com", name: "Kari Nordmann" };

const handoffs = (t: TestApp) => t.db.select({ n: count() }).from(schema.signInHandoff).get()!.n;
const sessions = (t: TestApp) => t.db.select().from(schema.session).all();

/** Reads the code from the code page: the grouped digits shown on screen. */
function codeFrom(html: string): string {
  const match = html.match(/<span aria-hidden="true">(\d{3}) (\d{3})<\/span>/);
  if (!match) throw new Error("No code on the page");
  return `${match[1]}${match[2]}`;
}

/** The app starts a sign-in, and Microsoft's callback lands in another cookie store (the sheet). */
async function signInThroughSheet(t: TestApp, returnTo = "/settings") {
  const app = t.browser();
  const sheet = t.browser();
  const result = await app.signIn(kari, { returnTo, callbackIn: sheet });
  return { app, sheet, result };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the sign-in handoff (contracts/http-api.md, research R3)", () => {
  it("confirms the session in the same cookie store", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const result = await browser.signIn(kari, { returnTo: "/settings" });
    expect(result.location).toBe("/settings");
    expect(sessions(t)).toHaveLength(1);
    expect(sessions(t)[0]!.confirmedAt).toBeInstanceOf(Date);
    expect(handoffs(t)).toBe(0);
    expect(browser.cookies.has("muni.handoff")).toBe(false);
    expect((await browser.request("/api/me")).status).toBe(200);
  });

  it("sets the handoff cookie on the auth path for 10 minutes", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const res = await browser.request("/api/auth/handoff/start", {
      method: "POST",
      json: { returnTo: "/" },
    });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("muni.handoff="));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api\/auth(;|$)/);
    expect(cookie).toMatch(/Max-Age=600/);
  });

  it("falls back to / for a returnTo outside the app", async () => {
    const t = createTestApp(fake());
    const result = await t.browser().signIn(kari, { returnTo: "//evil.example" });
    expect(result.location).toBe("/");
  });

  it("shows a code in another cookie store, removes that session, and signs in the app with the code", async () => {
    const t = createTestApp(fake());
    const { app, sheet, result } = await signInThroughSheet(t);

    expect(result.status).toBe(200);
    expect(result.response.headers.get("content-type")).toMatch(/^text\/html/);
    expect(result.response.headers.get("cache-control")).toBe("no-store");
    const html = await result.response.text();
    const code = codeFrom(html);
    expect(sheet.sessionCookie()).toBeUndefined();
    expect(sessions(t)).toHaveLength(0);

    const status = await app.request("/api/auth/handoff/status");
    expect(await status.json()).toEqual({ state: "code_needed" });

    const redeem = await app.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code },
    });
    expect(redeem.status).toBe(200);
    expect(await redeem.json()).toEqual({ ok: true });
    expect(app.cookies.has("muni.handoff")).toBe(false);
    expect(handoffs(t)).toBe(0);
    expect((await app.request("/api/me")).status).toBe(200);
    expect(sessions(t)[0]!.confirmedAt).toBeInstanceOf(Date);
    expect(sessions(t)[0]!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 89 * 24 * 3600 * 1000);
  });

  it("answers 403 account_blocked when the redeem finds the user blocked (feature 7 FR-010)", async () => {
    const t = createTestApp(fake());
    const { app, result } = await signInThroughSheet(t);
    const code = codeFrom(await result.response.text());
    // Blocked after the code was shown, with the handoff still in the database.
    t.db.update(schema.user).set({ blockedAt: new Date() }).run();
    const redeem = await app.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code },
    });
    expect(redeem.status).toBe(403);
    expect(await redeem.json()).toEqual({ error: "account_blocked" });
    expect(sessions(t)).toHaveLength(0);
    expect((await app.request("/api/me")).status).toBe(401);
  });

  it("renders the code page in the language of Accept-Language", async () => {
    const t = createTestApp(fake());
    const app = t.browser();
    const sheet = t.browser();
    const { microsoftUrl } = await app.startSignIn();
    const callback = await app.approveAtMicrosoft(microsoftUrl, kari);
    const first = await sheet.request(callback, {
      headers: { "accept-language": "nb-NO,nb;q=0.9" },
    });
    const page = await sheet.request(first.headers.get("location")!, {
      headers: { "accept-language": "nb-NO,nb;q=0.9" },
    });
    expect(await page.text()).toContain('<html lang="nb">');
  });

  it("reports waiting before the callback, and none without a handoff", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    expect(await (await browser.request("/api/auth/handoff/status")).json()).toEqual({
      state: "none",
    });
    await browser.startSignIn();
    expect(await (await browser.request("/api/auth/handoff/status")).json()).toEqual({
      state: "waiting",
    });
  });

  it("allows 5 wrong codes: 4 leave one attempt, and the fifth deletes the handoff", async () => {
    const t = createTestApp(fake());
    const { app, result } = await signInThroughSheet(t);
    const code = codeFrom(await result.response.text());
    const wrong = code === "000000" ? "111111" : "000000";
    for (const left of [4, 3, 2, 1]) {
      const res = await app.request("/api/auth/handoff/redeem", {
        method: "POST",
        json: { code: wrong },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "wrong_code", attemptsLeft: left });
    }
    const fifth = await app.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code: wrong },
    });
    expect(await fifth.json()).toEqual({ error: "handoff_expired" });
    expect(handoffs(t)).toBe(0);
    const right = await app.request("/api/auth/handoff/redeem", { method: "POST", json: { code } });
    expect(right.status).toBe(401);
    expect((await app.request("/api/me")).status).toBe(401);
  });

  it("counts a malformed code as a wrong attempt", async () => {
    const t = createTestApp(fake());
    const { app } = await signInThroughSheet(t);
    const res = await app.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code: "12" },
    });
    expect(await res.json()).toEqual({ error: "wrong_code", attemptsLeft: 4 });
  });

  it("refuses an expired handoff with handoff_expired", async () => {
    const t = createTestApp(fake());
    const { app, result } = await signInThroughSheet(t);
    const code = codeFrom(await result.response.text());
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    const res = await app.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code },
      // The browser would have dropped the expired cookie; send it anyway.
      headers: { cookie: app.cookieHeader("/api/auth/handoff/redeem") },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "handoff_expired" });
    expect(handoffs(t)).toBe(0);
  });

  it("sends an expired handoff at the callback to the sign-in page", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const { microsoftUrl } = await browser.startSignIn();
    const callback = await browser.approveAtMicrosoft(microsoftUrl, kari);
    const first = await browser.request(callback);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 9 * 60 * 1000);
    // The session is still alive at 9 minutes; make the handoff expire first.
    t.db
      .update(schema.signInHandoff)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .run();
    const complete = await browser.follow(first.headers.get("location")!);
    expect(complete.location).toMatch(/^\/sign-in\?error=handoff_expired/);
    expect((await browser.request("/api/me")).status).toBe(401);
  });

  it("needs the handoff cookie to redeem", async () => {
    const t = createTestApp(fake());
    const { result } = await signInThroughSheet(t);
    const code = codeFrom(await result.response.text());
    const stranger = t.browser();
    const res = await stranger.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code },
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "not_signed_in" });
  });

  it("treats an unconfirmed session as no session", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const callback = await browser.signInUnconfirmed(kari);
    expect(callback.status).toBe(302);
    expect(browser.sessionCookie()).toBeDefined();
    const [session] = sessions(t);
    expect(session!.confirmedAt).toBeNull();
    expect(session!.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000);
    expect((await browser.request("/api/me")).status).toBe(401);
    expect((await browser.request("/api/auth/get-session")).status).toBe(401);
    expect((await browser.request("/api/auth/list-sessions")).status).toBe(401);
    // Reading it never moves its expiry forward.
    expect(sessions(t)[0]!.expiresAt.getTime()).toBe(session!.expiresAt.getTime());
  });

  it("leaves a callback with another callbackURL unconfirmed (login CSRF)", async () => {
    const t = createTestApp(fake());
    const victim = t.browser();
    const res = await victim.signInUnconfirmed(kari, "/");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    expect(victim.sessionCookie()).toBeDefined();
    expect((await victim.request("/api/me")).status).toBe(401);
  });

  it("removes the session when the callback names an unknown handoff", async () => {
    const t = createTestApp(fake());
    const victim = t.browser();
    const res = await victim.signInUnconfirmed(
      kari,
      "/api/auth/handoff/complete?h=00000000-0000-4000-8000-000000000000",
    );
    const complete = await victim.follow(res.headers.get("location")!);
    expect(complete.location).toMatch(/^\/sign-in\?error=handoff_expired/);
    expect(sessions(t)).toHaveLength(0);
  });
});

describe("the handoff's join state (feature 7b research R3, contracts/join-api.md)", () => {
  const ola = { email: "ola@example.com", name: "Ola Nordmann" };

  it("gives a refused person in the same cookie store an own pass, and uses the handoff up", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const result = await browser.signIn(ola);
    expect(errorOf(result.location)).toBe("join_needed");
    expect(passOf(browser)).toMatchObject({ e: ola.email, o: true });
    expect(handoffs(t)).toBe(0);
    expect(browser.cookies.has("muni.handoff")).toBe(false);
    expect(await (await browser.request("/api/auth/handoff/status")).json()).toEqual({
      state: "none",
    });
  });

  it("stores an own pass in the handoff when the callback lands in another cookie store", async () => {
    const t = createTestApp(fake());
    const app = t.browser();
    const sheet = t.browser();
    const result = await app.signIn(ola, { callbackIn: sheet });
    expect(errorOf(result.location)).toBe("join_needed");
    // The sheet's pass is not its own: it did not start the sign-in. No account was made.
    expect(passOf(sheet)).toMatchObject({ e: ola.email, o: false });
    expect(t.db.select().from(schema.user).all()).toEqual([]);
    expect(t.db.select().from(schema.session).all()).toEqual([]);
    const [handoff] = t.db.select().from(schema.signInHandoff).all();
    expect(handoff?.userId).toBeNull();
    expect(passes.read(handoff!.joinPass!, Date.now())).toMatchObject({ e: ola.email, o: true });
    expect(passOf(app)).toBeNull();
  });

  it("answers join once to the app, sets its pass cookie, and then none", async () => {
    const t = createTestApp(fake());
    const app = t.browser();
    await app.signIn(ola, { callbackIn: t.browser() });
    const status = await app.request("/api/auth/handoff/status");
    expect(await status.json()).toEqual({ state: "join" });
    expect(status.headers.get("cache-control")).toBe("no-store");
    expect(passOf(app)).toMatchObject({ e: ola.email, o: true });
    expect(handoffs(t)).toBe(0);
    expect(app.cookies.has("muni.handoff")).toBe(false);
    expect(await (await app.request("/api/auth/handoff/status")).json()).toEqual({ state: "none" });
    // The app can use its pass.
    expect((await app.request("/api/join")).status).toBe(200);
  });

  it("gives the pass only to the browser that holds the handoff cookie", async () => {
    const t = createTestApp(fake());
    await t.browser().signIn(ola, { callbackIn: t.browser() });
    const stranger = t.browser();
    expect(await (await stranger.request("/api/auth/handoff/status")).json()).toEqual({
      state: "none",
    });
    expect(passOf(stranger)).toBeNull();
    expect(handoffs(t)).toBe(1);
  });

  it("holds no personal data after the handoff's 10 minutes", async () => {
    const t = createTestApp(fake());
    const app = t.browser();
    await app.signIn(ola, { callbackIn: t.browser() });
    vi.useFakeTimers({ now: Date.now() + 11 * 60 * 1000, toFake: ["Date"] });
    expect(await (await app.request("/api/auth/handoff/status")).json()).toEqual({ state: "none" });
  });
});
