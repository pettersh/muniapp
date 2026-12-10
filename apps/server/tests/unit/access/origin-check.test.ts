import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { originCheck } from "../../../src/access/origin-check.js";

function app() {
  const hono = new Hono();
  hono.use("/api/*", originCheck("https://muniapp.no"));
  hono.all("/api/*", (c) => c.json({ ok: true }));
  return hono;
}

const json = { "content-type": "application/json" };

describe("originCheck (research R9, SV-06)", () => {
  it("lets reads through without checks", async () => {
    expect((await app().request("/api/me")).status).toBe(200);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])(
    "accepts %s from the app's origin",
    async (method) => {
      const res = await app().request("/api/me", {
        method,
        headers: { ...json, origin: "https://muniapp.no" },
        body: "{}",
      });
      expect(res.status).toBe(200);
    },
  );

  it("refuses another origin", async () => {
    const res = await app().request("/api/me", {
      method: "PATCH",
      headers: { ...json, origin: "https://evil.example" },
      body: "{}",
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "invalid_origin" });
  });

  it("refuses the app's host on another scheme or port", async () => {
    for (const origin of ["http://muniapp.no", "https://muniapp.no:8443"]) {
      const res = await app().request("/api/me", {
        method: "POST",
        headers: { ...json, origin },
        body: "{}",
      });
      expect(res.status).toBe(403);
    }
  });

  it("accepts a request without Origin when Sec-Fetch-Site is same-origin", async () => {
    const res = await app().request("/api/me", {
      method: "PATCH",
      headers: { ...json, "sec-fetch-site": "same-origin" },
      body: "{}",
    });
    expect(res.status).toBe(200);
  });

  it.each([undefined, "cross-site", "same-site", "none"])(
    "refuses a request without Origin and with Sec-Fetch-Site %s",
    async (site) => {
      const res = await app().request("/api/me", {
        method: "PATCH",
        headers: { ...json, ...(site ? { "sec-fetch-site": site } : {}) },
        body: "{}",
      });
      expect(res.status).toBe(403);
    },
  );

  it.each(["application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/plain"])(
    "refuses a %s body with 415",
    async (type) => {
      const res = await app().request("/api/me", {
        method: "POST",
        headers: { "content-type": type, origin: "https://muniapp.no" },
        body: "a=1",
      });
      expect(res.status).toBe(415);
      expect(await res.json()).toEqual({ error: "unsupported_media_type" });
    },
  );

  it("accepts JSON with a charset", async () => {
    const res = await app().request("/api/me", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8", origin: "https://muniapp.no" },
      body: "{}",
    });
    expect(res.status).toBe(200);
  });

  it("leaves /api/auth to Better Auth's own check", async () => {
    const res = await app().request("/api/auth/sign-out", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    });
    expect(res.status).toBe(200);
  });
});
