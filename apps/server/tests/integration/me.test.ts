import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { meResponse } from "@muni/shared";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft, type TestApp } from "../support/fake-microsoft.js";

const fake = useFakeMicrosoft();
const kari = { email: "kari@example.com", name: "Kari Nordmann" };

async function signedIn(t: TestApp) {
  const browser = t.browser();
  await browser.signIn(kari);
  return browser;
}

const stored = (t: TestApp) =>
  t.db.select().from(schema.user).where(eq(schema.user.email, kari.email)).get()!;

describe("GET /api/me (contracts/http-api.md)", () => {
  it("returns the fields in the contract", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t);
    const body = meResponse.parse(await (await browser.request("/api/me")).json());
    expect(body).toEqual({
      id: stored(t).id,
      displayName: "Kari Nordmann",
      initials: "KN",
      email: "kari@example.com",
      language: null,
      isAdmin: false,
      confirmDelete: true,
    });
  });

  it("returns confirmDelete as stored (FR-014)", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t);
    t.db
      .update(schema.user)
      .set({ confirmDelete: false })
      .where(eq(schema.user.email, kari.email))
      .run();
    const body = meResponse.parse(await (await browser.request("/api/me")).json());
    expect(body.confirmDelete).toBe(false);
  });
});

describe("PATCH /api/me (scenarios 4.3, 4.4)", () => {
  it.each([
    ["1 code point", "K"],
    ["50 code points", "😀".repeat(50)],
  ])("accepts a display name of %s", async (_label, name) => {
    const t = createTestApp(fake());
    const browser = await signedIn(t);
    const res = await browser.request("/api/me", { method: "PATCH", json: { displayName: name } });
    expect(res.status).toBe(200);
    expect((await res.json()).displayName).toBe(name);
    expect(stored(t).name).toBe(name);
  });

  it.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["51 code points", "a".repeat(51)],
  ])("refuses a display name that is %s", async (_label, name) => {
    const t = createTestApp(fake());
    const browser = await signedIn(t);
    const res = await browser.request("/api/me", { method: "PATCH", json: { displayName: name } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid");
    expect(stored(t).name).toBe("Kari Nordmann");
  });

  it("stores the language en, and refuses fr", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t);
    expect(
      (await browser.request("/api/me", { method: "PATCH", json: { language: "en" } })).status,
    ).toBe(200);
    expect(stored(t).language).toBe("en");
    expect(
      (await browser.request("/api/me", { method: "PATCH", json: { language: "fr" } })).status,
    ).toBe(400);
    expect(stored(t).language).toBe("en");
  });

  it("refuses an empty change and unknown fields", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t);
    expect((await browser.request("/api/me", { method: "PATCH", json: {} })).status).toBe(400);
    expect(
      (await browser.request("/api/me", { method: "PATCH", json: { email: "x@example.com" } }))
        .status,
    ).toBe(400);
    expect(stored(t).email).toBe("kari@example.com");
  });

  it("cannot change the name through Better Auth's /update-user", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t);
    const res = await browser.request("/api/auth/update-user", {
      method: "POST",
      json: { name: "x".repeat(80) },
    });
    expect(res.status).toBe(404);
    expect(stored(t).name).toBe("Kari Nordmann");
  });
});

describe("signing out (scenarios 4.5, 4.6)", () => {
  it("ends only this session on sign-out", async () => {
    const t = createTestApp(fake());
    const phone = await signedIn(t);
    const laptop = await signedIn(t);
    expect((await phone.request("/api/auth/sign-out", { method: "POST", json: {} })).status).toBe(
      200,
    );
    expect(phone.sessionCookie()).toBeUndefined();
    expect((await phone.request("/api/me")).status).toBe(401);
    expect((await laptop.request("/api/me")).status).toBe(200);
  });

  it("ends all of the user's sessions on revoke-sessions", async () => {
    const t = createTestApp(fake());
    const phone = await signedIn(t);
    const laptop = await signedIn(t);
    const other = t.browser();
    await other.signIn({ email: "admin@example.com", name: "Admin" });
    const res = await phone.request("/api/auth/revoke-sessions", { method: "POST", json: {} });
    expect(res.status).toBe(200);
    const phoneCookie = phone.sessionCookie();
    // The next request from each device gets 401, even with the old cookie.
    expect(
      (
        await t.app.request("http://muni.test/api/me", {
          headers: { cookie: `better-auth.session_token=${phoneCookie ?? ""}` },
        })
      ).status,
    ).toBe(401);
    expect((await phone.request("/api/me")).status).toBe(401);
    expect((await laptop.request("/api/me")).status).toBe(401);
    expect((await other.request("/api/me")).status).toBe(200);
    expect(t.db.select().from(schema.session).all()).toHaveLength(1);
  });
});
