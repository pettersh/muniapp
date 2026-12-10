import { Hono } from "hono";
import { describe, expect, it } from "vitest";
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
});
