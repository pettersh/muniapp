import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { JoinPasses, passFor } from "../../../src/access/join-pass.js";
import { declaredRoutes, isDeclaredHandler, protectedRoute } from "../../../src/access/routes.js";
import { createApp, type AppEnv } from "../../../src/app.js";
import { Health } from "../../../src/health.js";
import { createLogger } from "../../../src/logger.js";

function buildApp() {
  return createApp({
    version: "test",
    health: new Health({
      version: "test",
      writerLease: () => true,
      replicating: () => true,
      mayWrite: () => true,
    }),
    logger: createLogger("silent"),
    webDistPath: "/nonexistent",
  });
}

/**
 * Every route under /api, outside /api/auth/*, that was not registered through `protectedRoute`.
 * Middleware (handlers that take `next`) is not a route and is skipped.
 */
function undeclared(app: Hono<AppEnv>): string[] {
  return app.routes
    .filter((route) => route.path.startsWith("/api") && !route.path.startsWith("/api/auth/"))
    .filter((route) => route.handler.length < 2 && !isDeclaredHandler(route.handler))
    .map((route) => `${route.method} ${route.path}`);
}

describe("every /api route declares its access (SV-03)", () => {
  it("finds no undeclared route in the app", () => {
    expect(undeclared(buildApp())).toEqual([]);
  });

  it("declares /api/version, /api/session-status and the not-found route as public", () => {
    const routes = declaredRoutes(buildApp());
    for (const path of ["/api/version", "/api/session-status", "/api/*"]) {
      expect(routes.find((r) => r.path === path)?.access, path).toBe("public");
    }
    expect(routes.find((r) => r.path === "/api/me")?.access).toBe("signedIn");
    expect(routes.find((r) => r.path === "/api/admin")?.access).toBe("admin");
  });

  it("declares every route of feature 4 as contracts/http-api.md says (FR-044)", () => {
    const routes = declaredRoutes(buildApp());
    const access = (method: string, path: string) => {
      const found = routes.find((r) => r.method === method && r.path === path)?.access;
      if (typeof found === "object") return "list" in found ? found.list : found.user;
      return found;
    };
    expect(access("get", "/api/live")).toBe("signedIn");
    expect(access("post", "/api/lists/:listId/invitations")).toBe("member.invite");
    expect(access("get", "/api/lists/:listId/invitations")).toBe("member.invite");
    expect(access("delete", "/api/lists/:listId/invitations/:invitationId")).toBe("member.invite");
    for (const path of ["lookup", "accept", "decline"]) {
      expect(access("post", `/api/invitations/${path}`)).toBe("signedIn");
    }
    expect(access("delete", "/api/lists/:listId/members/:userId")).toBe("member.remove");
    expect(access("post", "/api/lists/:listId/leave")).toBe("list.leave");
    expect(access("put", "/api/lists/:listId/owner")).toBe("list.transferOwnership");
    expect(access("delete", "/api/me")).toBe("signedIn");
    for (const method of ["get", "post"]) {
      expect(access(method, "/api/admin/allowlist")).toBe("admin");
    }
    expect(access("delete", "/api/admin/allowlist/:id")).toBe("admin");
  });

  it("declares every route of feature 7 as contracts/access-layer.md says", () => {
    const routes = declaredRoutes(buildApp());
    const access = (method: string, path: string) => {
      const found = routes.find((r) => r.method === method && r.path === path)?.access;
      if (typeof found === "object") return "list" in found ? found.list : found.user;
      return found;
    };
    expect(access("get", "/api/admin")).toBe("admin");
    expect(access("get", "/api/admin/usage")).toBe("admin");
    expect(access("put", "/api/admin/users/:userId/block")).toBe("user.block");
    expect(access("delete", "/api/admin/users/:userId/block")).toBe("user.block");
    const admin = routes.filter((r) => r.path.startsWith("/api/admin"));
    expect(admin.length).toBeGreaterThanOrEqual(7);
  });

  it("runs a { user } route for the administrator only", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      const who = c.req.header("x-who");
      c.set("actor", who ? { userId: who, isAdmin: who === "admin" } : null);
      return next();
    });
    protectedRoute(app, {
      method: "put",
      path: "/api/x",
      access: { user: "user.block" },
      handler: (c) => c.json({ ok: true }),
    });
    expect((await app.request("/api/x", { method: "PUT" })).status).toBe(401);
    expect(
      (await app.request("/api/x", { method: "PUT", headers: { "x-who": "ola" } })).status,
    ).toBe(403);
    expect(
      (await app.request("/api/x", { method: "PUT", headers: { "x-who": "admin" } })).status,
    ).toBe(200);
  });

  it("names a route added without a declaration", () => {
    const app = buildApp();
    app.get("/api/sneaky", (c) => c.json({ ok: true }));
    expect(undeclared(app)).toEqual(["GET /api/sneaky"]);
  });

  it("answers 401 and 403 for refused declarations", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      const who = c.req.header("x-who");
      c.set("actor", who ? { userId: who, isAdmin: who === "admin" } : null);
      return next();
    });
    protectedRoute(app, {
      method: "get",
      path: "/api/lists/:id",
      access: { list: "list.delete", listId: (c) => c.req.param("id") ?? "" },
      membership: (userId, listId) => (userId === "kari" && listId === "1" ? "owner" : null),
      handler: (c) => c.json({ ok: true }),
    });
    expect((await app.request("/api/lists/1")).status).toBe(401);
    expect((await app.request("/api/lists/1", { headers: { "x-who": "ola" } })).status).toBe(403);
    expect((await app.request("/api/lists/1", { headers: { "x-who": "admin" } })).status).toBe(403);
    expect((await app.request("/api/lists/1", { headers: { "x-who": "kari" } })).status).toBe(200);
  });

  it("runs a joinPass route only with a valid pass, and never sets an actor (feature 7b)", async () => {
    const passes = new JoinPasses("test".repeat(12));
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("actor", null);
      c.set("joinPasses", passes);
      c.set("requester", null);
      return next();
    });
    protectedRoute(app, {
      method: "get",
      path: "/api/join",
      access: "joinPass",
      handler: (c) =>
        c.json({
          actor: c.get("actor"),
          own: c.get("requester")?.own,
          fp: c.get("requester")?.fingerprint,
        }),
    });
    const pass = passFor(
      {
        subject: "s1",
        name: "Ola",
        email: "ola@example.com",
        invitationId: null,
        muniInvitationId: null,
        own: false,
      },
      Date.now(),
    );
    const signed = passes.sign(pass);
    const forged = new JoinPasses("other".repeat(10)).sign(pass);

    expect((await app.request("/api/join")).status).toBe(401);
    const refused = await app.request("/api/join", { headers: { cookie: `muni.join=${forged}` } });
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: "not_signed_in" });

    const ok = await app.request("/api/join", { headers: { cookie: `muni.join=${signed}` } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      actor: null,
      own: false,
      fp: passes.fingerprintOf("microsoft", "s1"),
    });
  });
});
