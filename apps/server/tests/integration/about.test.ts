import { aboutResponse } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { admin, kari, signedIn } from "../support/sync.js";

const fake = useFakeMicrosoft();

describe("GET /api/about (feature 7b contracts/join-api.md, FR-003, FR-004)", () => {
  it("answers runBy and no administrator's name to a visitor, without caching", async () => {
    const t = createTestApp(fake());
    await signedIn(t, admin);
    const res = await t.browser().request("/api/about");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(aboutResponse.parse(await res.json())).toEqual({ runBy: null, adminName: null });
  });

  it("also answers the administrator's display name to a signed-in user", async () => {
    const t = createTestApp(fake());
    await signedIn(t, admin);
    const user = await signedIn(t, kari);
    expect(aboutResponse.parse(await (await user.request("/api/about")).json())).toEqual({
      runBy: null,
      adminName: "Ada Admin",
    });
  });

  it("answers a null name when there is no administrator's account yet", async () => {
    const t = createTestApp(fake());
    const user = await signedIn(t, kari);
    expect((await (await user.request("/api/about")).json()).adminName).toBeNull();
  });

  it("follows a changed Run by text at once, and answers null after an empty one", async () => {
    const t = createTestApp(fake());
    const administrator = await signedIn(t, admin);
    const visitor = t.browser();
    const set = await administrator.request("/api/admin/settings", {
      method: "PATCH",
      json: { runBy: "  Run by the Hvammen family  " },
    });
    expect(set.status).toBe(200);
    expect((await (await visitor.request("/api/about")).json()).runBy).toBe(
      "Run by the Hvammen family",
    );
    await administrator.request("/api/admin/settings", { method: "PATCH", json: { runBy: "" } });
    expect((await (await visitor.request("/api/about")).json()).runBy).toBeNull();
    await administrator.request("/api/admin/settings", {
      method: "PATCH",
      json: { runBy: "Again" },
    });
    await administrator.request("/api/admin/settings", { method: "PATCH", json: { runBy: null } });
    expect((await (await visitor.request("/api/about")).json()).runBy).toBeNull();
  });

  it("never gives a visitor the administrator's name or address on any page for people without an account", async () => {
    const t = createTestApp(fake());
    await signedIn(t, admin);
    const visitor = t.browser();
    const text = await (await visitor.request("/api/about")).text();
    expect(text).not.toContain("Ada");
    expect(text).not.toContain("admin@example.com");
  });

  it("changes nothing for a non-administrator, and validates the settings body", async () => {
    const t = createTestApp(fake());
    const administrator = await signedIn(t, admin);
    const user = await signedIn(t, kari);
    expect(
      (await user.request("/api/admin/settings", { method: "PATCH", json: { runBy: "x" } })).status,
    ).toBe(403);
    for (const bad of [
      {},
      { userLimit: 0 },
      { userLimit: 1001 },
      { runBy: "a".repeat(81) },
      { extra: 1 },
    ]) {
      const res = await administrator.request("/api/admin/settings", {
        method: "PATCH",
        json: bad,
      });
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    const settings = await administrator.request("/api/admin/settings");
    expect(await settings.json()).toEqual({
      userLimit: 20,
      unbackedRequests: true,
      runBy: null,
      users: 2,
    });
  });
});
