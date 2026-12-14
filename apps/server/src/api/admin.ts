import { addAllowlistBody, type AllowlistResponse } from "@muni/shared";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import type { Allowlist } from "../auth/allowlist-store.js";
import { AllowlistStore } from "../auth/allowlist-store.js";
import { validateJson } from "./validate.js";

export interface AdminDeps {
  allowlist: Allowlist | null;
}

/**
 * `GET /api/admin` (admin): the admin page's data. Feature 7 fills it (AD-02 to AD-05). Feature 4
 * adds the allowlist (ADR-024, contracts/http-api.md "Allowlist"). Logs hold the outcome and the
 * number of addresses, never an address (FR-047).
 */
export function registerAdmin(app: Hono<AppEnv>, deps: AdminDeps = { allowlist: null }): void {
  const store = deps.allowlist instanceof AllowlistStore ? deps.allowlist : null;

  protectedRoute(app, {
    method: "get",
    path: "/api/admin",
    access: "admin",
    handler: (c) => c.json({ ok: true }),
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/admin/allowlist",
    access: "admin",
    handler: (c) => c.json({ entries: store?.list() ?? [] } satisfies AllowlistResponse),
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/admin/allowlist",
    access: "admin",
    handler: async (c) => {
      const body = await validateJson(c, addAllowlistBody);
      if (!body.ok) return body.response;
      if (!store) return c.json({ error: "unavailable" }, 503);
      const entry = store.add(body.data.email, c.get("actor")!.userId);
      if (!entry) {
        c.get("log").info({ outcome: "already_listed" }, "allowlist");
        return c.json({ error: "already_listed" }, 409);
      }
      c.get("log").info({ outcome: "added", count: store.list().length }, "allowlist");
      return c.json(entry, 201);
    },
  });

  protectedRoute(app, {
    method: "delete",
    path: "/api/admin/allowlist/:id",
    access: "admin",
    handler: (c) => {
      if (!store) return c.json({ error: "not_found" }, 404);
      const removed = store.remove(c.req.param("id") ?? "", c.get("actor")!.userId);
      if (!removed) return c.json({ error: "not_found" }, 404);
      c.get("log").info({ outcome: "removed", count: store.list().length }, "allowlist");
      return c.body(null, 204);
    },
  });
}
