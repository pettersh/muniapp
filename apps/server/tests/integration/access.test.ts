import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schemaTables from "../../src/db/schema.js";
import { actorMiddleware } from "../../src/access/actor.js";
import { declaredRoutes, protectedRoute, type RouteDeclaration } from "../../src/access/routes.js";
import type { AppEnv } from "../../src/app.js";
import {
  appUrl,
  createTestApp,
  useFakeMicrosoft,
  type Browser,
  type TestApp,
} from "../support/fake-microsoft.js";
import { subscriptionBody } from "../support/push.js";
import { isFeature7bRoute } from "../support/join.js";
import { isFeature4Route } from "../support/sharing.js";

const fake = useFakeMicrosoft();
const kari = { email: "kari@example.com", name: "Kari Nordmann" };
const admin = { email: "admin@example.com", name: "Admin" };

/** A request that exercises a declared route: a concrete path, and a valid body for changes. */
function exercise(route: RouteDeclaration): { path: string; method: string; json?: unknown } {
  const path =
    route.path === "/api/*"
      ? "/api/does-not-exist"
      : // A list the user is not a member of: a list route answers 403 to every signed-in user.
        route.path.replace(":listId", randomUUID()).replace(":userId", randomUUID());
  const method = route.method === "all" ? "GET" : route.method.toUpperCase();
  if (method === "PATCH") return { path, method, json: { language: "nb" } };
  // Feature 7: blocking has no body, and the app sends `{}`.
  if (route.path === "/api/admin/users/:userId/block") {
    return { path, method, json: method === "PUT" ? {} : undefined };
  }
  // Feature 6: the push subscription routes take a device's subscription.
  if (route.path === "/api/push/subscription") {
    const body = subscriptionBody();
    return { path, method, json: method === "PUT" ? body : { endpoint: body.endpoint } };
  }
  // Feature 8: the alert test takes the kind of problem to act out.
  if (route.path === "/api/client-errors") {
    const report = {
      source: "error",
      kind: "Error",
      message: "x",
      frame: "",
      route: "/",
      platform: "other",
      installed: false,
      firstAt: 1,
      lastAt: 1,
      count: 1,
    };
    return { path, method, json: { reports: [report] } };
  }
  if (route.path === "/api/admin/alert-test")
    return { path, method, json: { alert: "late-reminder" } };
  if (method === "POST") {
    const change = { id: randomUUID(), type: "settings.update", confirmDelete: true };
    return { path, method, json: { changes: [change] } };
  }
  return { path, method };
}

type Who = "none" | "unconfirmed" | "user" | "admin";

function expected(route: RouteDeclaration, who: Who): number[] {
  if (route.path === "/api/client-errors") return [202];
  if (route.access === "public") return route.path === "/api/*" ? [404] : [200];
  if (who === "none" || who === "unconfirmed") return [401];
  // Saving a subscription needs the server's keys, which this app has not (FR-037).
  if (route.path === "/api/push/subscription") return route.method === "put" ? [409] : [204];
  if (route.access === "signedIn") return [200];
  if (route.path === "/api/admin/alert-test") return who === "admin" ? [204] : [403];
  if (route.access === "admin") return who === "admin" ? [200] : [403];
  // Feature 7: the administrator passes `user.block`, and finds no such user.
  if ("user" in route.access) return who === "admin" ? [404] : [403];
  return [403];
}

async function browsers(t: TestApp): Promise<Record<Who, Browser>> {
  const none = t.browser();
  const unconfirmed = t.browser();
  await unconfirmed.signInUnconfirmed(kari);
  const user = t.browser();
  await user.signIn(kari);
  const adminBrowser = t.browser();
  await adminBrowser.signIn(admin);
  return { none, unconfirmed, user, admin: adminBrowser };
}

describe("every declared route through Hono (contracts/access-layer.md, SV-05)", () => {
  it("answers as declared for no session, an unconfirmed session, a user and the administrator", async () => {
    const t = createTestApp(fake());
    const who = await browsers(t);
    // Feature 4's routes are exercised for six actors in sharing-access.test.ts, and feature 7b's
    // for seven in invite-only-access.test.ts.
    const routes = declaredRoutes(t.app).filter(
      (route) => !isFeature4Route(route) && !isFeature7bRoute(route),
    );
    expect(routes.length).toBeGreaterThanOrEqual(6);
    for (const route of routes) {
      const request = exercise(route);
      for (const [name, browser] of Object.entries(who) as [Who, Browser][]) {
        const res = await browser.request(request.path, {
          method: request.method,
          json: request.json,
        });
        expect(expected(route, name), `${request.method} ${request.path} as ${name}`).toContain(
          res.status,
        );
        expect(res.headers.get("cache-control")).toBe("no-store");
      }
    }
  });
});

describe("CSRF and validation (scenarios 3.3, 3.4, SV-04, SV-06)", () => {
  it("refuses a change from another origin, a change without Origin, and a form", async () => {
    const t = createTestApp(fake());
    const user = t.browser();
    await user.signIn(kari);
    const foreign = await user.request("/api/me", {
      method: "PATCH",
      json: { language: "en" },
      headers: { origin: "https://evil.example" },
    });
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toEqual({ error: "invalid_origin" });

    const noOrigin = await t.app.request(`${appUrl}/api/me`, {
      method: "PATCH",
      headers: { cookie: user.cookieHeader("/api/me"), "content-type": "application/json" },
      body: JSON.stringify({ language: "en" }),
    });
    expect(noOrigin.status).toBe(403);

    const form = await user.request("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(form.status).toBe(415);
    expect((await (await user.request("/api/me")).json()).language).toBeNull();
  });

  it("refuses a body that does not match its schema, without echoing the input", async () => {
    const t = createTestApp(fake());
    const user = t.browser();
    await user.signIn(kari);
    const secretish = "x".repeat(51);
    const res = await user.request("/api/me", {
      method: "PATCH",
      json: { displayName: secretish },
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).not.toContain(secretish);
    expect(JSON.parse(text)).toEqual({
      error: "invalid",
      issues: [{ path: "displayName", code: "too_big" }],
    });
  });
});

describe("the administrator (US6)", () => {
  it("gives /api/admin to the administrator, and 403 to another user, also outside the app (scenario 6.3)", async () => {
    const t = createTestApp(fake());
    const who = await browsers(t);
    expect((await who.admin.request("/api/admin")).status).toBe(200);
    const body = (await (await who.admin.request("/api/admin")).json()) as { users: unknown[] };
    expect(body.users).toHaveLength(2);
    const res = await t.app.request(`${appUrl}/api/admin`, {
      headers: { cookie: who.user.cookieHeader("/api/admin") },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
  });

  it("follows a changed ADMIN_EMAIL on the next request (scenario 6.4, FR-025)", async () => {
    const before = createTestApp(fake(), { allowedEmails: "kari@example.com,ola@example.com" });
    const former = before.browser();
    await former.signIn(admin);
    const next = before.browser();
    await next.signIn({ email: "ola@example.com", name: "Ola" });
    expect((await former.request("/api/admin")).status).toBe(200);

    const after = createTestApp(fake(), {
      adminEmail: "ola@example.com",
      allowedEmails: "kari@example.com",
      database: before.database,
    });
    former.app = after.app;
    next.app = after.app;
    expect((await former.request("/api/admin")).status).toBe(403);
    expect((await next.request("/api/admin")).status).toBe(200);
    expect((await (await next.request("/api/me")).json()).isAdmin).toBe(true);
  });

  it("gives the administrator no access to a list they are not a member of (scenario 3.5, FR-026)", async () => {
    const t = createTestApp(fake());
    const who = await browsers(t);
    // A list route as feature 3 will declare it, behind the same actor middleware.
    const app = new Hono<AppEnv>();
    app.use("*", actorMiddleware(t.auth, t.rules));
    protectedRoute(app, {
      method: "delete",
      path: "/api/lists/:id",
      access: { list: "list.delete", listId: (c) => c.req.param("id") ?? "" },
      membership: () => null,
      handler: (c) => c.json({ ok: true }),
    });
    const res = await app.request(`${appUrl}/api/lists/1`, {
      method: "DELETE",
      headers: { cookie: who.admin.cookieHeader("/api/lists/1") },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
  });
});

describe("a blocked user is no actor (feature 7 contracts/access-layer.md)", () => {
  it("gives 401 for a session whose user is blocked in the database, unless they are the administrator", async () => {
    const t = createTestApp(fake());
    const who = await browsers(t);
    const block = (email: string, at: Date | null) =>
      t.db
        .update(schemaTables.user)
        .set({ blockedAt: at })
        .where(eq(schemaTables.user.email, email))
        .run();

    block(kari.email, new Date());
    expect((await who.user.request("/api/me")).status).toBe(401);
    const info = await t.app.request(`${appUrl}/api/sync/pull?since=0`, {
      headers: { cookie: who.user.cookieHeader("/api/sync/pull") },
    });
    expect(info.status).toBe(401);

    block(admin.email, new Date());
    expect((await who.admin.request("/api/me")).status).toBe(200);
    expect((await who.admin.request("/api/admin")).status).toBe(200);

    block(kari.email, null);
    expect((await who.user.request("/api/me")).status).toBe(200);
  });
});
