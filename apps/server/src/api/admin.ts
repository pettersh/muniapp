import {
  addAllowlistBody,
  type AdminResponse,
  type AllowlistResponse,
  type UsageResponse,
} from "@muni/shared";
import type { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import { blockUser, unblockUser } from "../admin/block.js";
import { readUsageStats } from "../admin/stats.js";
import { readAdminUsers } from "../admin/users.js";
import { AccessRules } from "../auth/access-rules.js";
import type { Allowlist } from "../auth/allowlist-store.js";
import { AllowlistStore } from "../auth/allowlist-store.js";
import type { Db } from "../db/client.js";
import type { WriteGate } from "../db/write-gate.js";
import type { LiveHub } from "../live/hub.js";
import { validateJson } from "./validate.js";

export interface AdminDeps {
  allowlist: Allowlist | null;
  db?: Db;
  gate?: WriteGate;
  hub?: LiveHub | null;
  rules?: AccessRules;
}

const userIdParam = z.uuid();

/**
 * `GET /api/admin` (admin): the admin page's data. Feature 7 fills it (AD-02 to AD-05). Feature 4
 * adds the allowlist (ADR-024, contracts/http-api.md "Allowlist"). Logs hold the outcome and the
 * number of addresses, never an address (FR-047).
 */
export function registerAdmin(app: Hono<AppEnv>, deps: AdminDeps = { allowlist: null }): void {
  const store = deps.allowlist instanceof AllowlistStore ? deps.allowlist : null;
  const { db, gate } = deps;
  const hub = deps.hub ?? null;
  const rules = deps.rules ?? new AccessRules({ adminEmail: undefined });

  protectedRoute(app, {
    method: "get",
    path: "/api/admin",
    access: "admin",
    handler: (c) => {
      const users = db ? db.transaction((tx) => readAdminUsers(tx, rules)) : [];
      c.header("cache-control", "no-store");
      c.get("log").info({ outcome: "ok", users: users.length }, "admin");
      return c.json({ users } satisfies AdminResponse);
    },
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/admin/usage",
    access: "admin",
    handler: (c) => {
      const timeZone = c.req.query("timeZone") ?? "UTC";
      try {
        new Intl.DateTimeFormat("en", { timeZone });
      } catch {
        return c.json({ error: "invalid" }, 400);
      }
      if (!db) return c.json({ error: "unavailable" }, 503);
      const stats = db.transaction((tx) => readUsageStats(tx, Date.now(), timeZone));
      c.header("cache-control", "no-store");
      c.get("log").info({ outcome: "ok" }, "admin");
      return c.json({ stats } satisfies UsageResponse);
    },
  });

  for (const method of ["put", "delete"] as const) {
    protectedRoute(app, {
      method,
      path: "/api/admin/users/:userId/block",
      access: { user: "user.block" },
      handler: (c) => {
        const id = userIdParam.safeParse(c.req.param("userId"));
        if (!id.success) return c.json({ error: "not_found" }, 404);
        if (!db || !gate) return c.json({ error: "unavailable" }, 503);
        const adminId = c.get("actor")!.userId;
        const result =
          method === "put"
            ? blockUser(db, gate, hub, rules, adminId, id.data, Date.now())
            : unblockUser(db, gate, rules, adminId, id.data, Date.now());
        if (!("user" in result)) {
          return result.outcome === "administrator"
            ? c.json({ error: "administrator" }, 409)
            : c.json({ error: "not_found" }, 404);
        }
        c.get("log").info({ outcome: result.outcome, sessions: result.sessions }, "admin");
        return c.json(result.user);
      },
    });
  }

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
