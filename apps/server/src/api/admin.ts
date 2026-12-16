import {
  addAllowlistBody,
  alertTestBody,
  approveRequestBody,
  confirmOverLimitBody,
  updateSettingsBody,
  type AdminRequestsResponse,
  type AdminResponse,
  type AllowlistResponse,
  type ApproveResponse,
  type CreateMuniInvitationResponse,
  type DecidedError,
  type InstallationHealth,
  type MuniInvitationListResponse,
  type OverLimitError,
  type UsageResponse,
} from "@muni/shared";
import type { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import { runAlertTest, type AlertTargets } from "../admin/alert-test.js";
import { blockUser, unblockUser } from "../admin/block.js";
import { readUsageStats } from "../admin/stats.js";
import { readAdminUsers } from "../admin/users.js";
import { AccessRules } from "../auth/access-rules.js";
import type { Allowlist } from "../auth/allowlist-store.js";
import { AllowlistStore } from "../auth/allowlist-store.js";
import type { Db } from "../db/client.js";
import type { WriteGate } from "../db/write-gate.js";
import { sendJoinDecided } from "../join/notices.js";
import {
  createMuniInvitation,
  listMuniInvitations,
  revokeMuniInvitation,
} from "../join/muni-invitations.js";
import { approveRequest, declineRequest, type DecisionNotice } from "../join/requests.js";
import { readSettings, overLimit, settingsAnswer, updateSettings } from "../join/settings.js";
import { readOpenRequests } from "../join/signals.js";
import type { LiveHub } from "../live/hub.js";
import type { Logger } from "../logger.js";
import type { PushSender } from "../push/send.js";
import { validateJson, validateOptionalJson } from "./validate.js";

export interface AdminDeps {
  allowlist: Allowlist | null;
  db?: Db;
  gate?: WriteGate;
  hub?: LiveHub | null;
  rules?: AccessRules;
  /** For the notification to a backer (feature 7b research R9). */
  push?: PushSender;
  logger?: Logger;
  /** What the alert test acts on (feature 8). */
  alertTargets?: AlertTargets;
  /** The health section's figures (feature 8), for the usage answer. */
  health?: (now: number) => InstallationHealth;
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
      if (!deps.health) return c.json({ error: "unavailable" }, 503);
      const now = Date.now();
      const stats = db.transaction((tx) => readUsageStats(tx, now, timeZone));
      c.header("cache-control", "no-store");
      c.get("log").info({ outcome: "ok" }, "admin");
      return c.json({ stats, health: deps.health(now) } satisfies UsageResponse);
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
      // The user limit is soft: at or over it, the administrator confirms first (FR-024).
      if (db && !body.data.confirmOverLimit) {
        const over = overLimit(db);
        if (over) {
          c.get("log").info({ outcome: "over_limit" }, "allowlist");
          return c.json({ error: "over_limit", ...over } satisfies OverLimitError, 409);
        }
      }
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
  // Feature 7b: requests to join, invitations to Muni and the invite-only settings
  // (specs/009-invite-only/contracts/admin-api.md). Logs hold outcomes only: no ID, name, address,
  // message or token.

  protectedRoute(app, {
    method: "get",
    path: "/api/admin/requests",
    access: "admin",
    handler: (c) => {
      if (!db) return c.json({ error: "unavailable" }, 503);
      const now = Date.now();
      // The health is read once, for every request in the answer (feature 8 research R14).
      const figures = deps.health?.(now);
      const answer = db.transaction((tx) =>
        readOpenRequests(tx, readSettings(tx), now, {
          warnings: figures?.assessment.warnings ?? [],
          cost: figures?.cost ?? { state: "not_configured" },
        }),
      ) satisfies AdminRequestsResponse;
      c.get("log").info({ outcome: "ok", requests: answer.requests.length }, "admin requests");
      return c.json(answer);
    },
  });

  /** After a decision commits: tells the list's members, and the backer. */
  const afterDecision = (
    notice: DecisionNotice,
    requestId: string,
    outcome: "approved" | "declined",
  ) => {
    if (notice.version !== null && notice.listId) {
      hub?.notify({ version: notice.version, listIds: [notice.listId] });
    }
    if (notice.backer && db && gate && deps.push && deps.logger) {
      void sendJoinDecided(
        { db, gate, push: deps.push, logger: deps.logger, rules },
        notice.backer.userId,
        requestId,
        outcome,
        notice.backer.listId,
      );
    }
  };

  const requestIdParam = (id: string | undefined) => z.uuid().safeParse(id ?? "");

  protectedRoute(app, {
    method: "post",
    path: "/api/admin/requests/:id/approve",
    access: { user: "joinRequest.decide" },
    handler: async (c) => {
      const id = requestIdParam(c.req.param("id"));
      if (!id.success) return c.json({ error: "not_found" }, 404);
      const body = await validateOptionalJson(c, approveRequestBody);
      if (!body.ok) return body.response;
      if (!db || !gate) return c.json({ error: "unavailable" }, 503);
      const result = approveRequest(
        db,
        gate,
        id.data,
        c.get("actor")!.userId,
        body.data.confirmOverLimit === true,
        Date.now(),
      );
      if (result.kind === "not_found") return c.json({ error: "not_found" }, 404);
      if (result.kind === "decided") {
        c.get("log").info({ outcome: "decided" }, "join request decide");
        return c.json({ error: "decided", status: result.status } satisfies DecidedError, 409);
      }
      if (result.kind === "over_limit") {
        c.get("log").info({ outcome: "over_limit" }, "join request decide");
        return c.json(
          {
            error: "over_limit",
            users: result.users,
            limit: result.limit,
          } satisfies OverLimitError,
          409,
        );
      }
      afterDecision(result.notice, id.data, "approved");
      if (result.kind === "approved") {
        c.get("log").info({ outcome: "account_created", registeredVia: "request" }, "sign-in");
      }
      c.get("log").info(
        { outcome: result.kind, joinedList: result.joinedList },
        "join request decide",
      );
      return c.json({
        outcome: result.kind,
        joinedList: result.joinedList,
      } satisfies ApproveResponse);
    },
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/admin/requests/:id/decline",
    access: { user: "joinRequest.decide" },
    handler: (c) => {
      const id = requestIdParam(c.req.param("id"));
      if (!id.success) return c.json({ error: "not_found" }, 404);
      if (!db || !gate) return c.json({ error: "unavailable" }, 503);
      const result = declineRequest(db, gate, id.data, c.get("actor")!.userId, Date.now());
      if (result.kind === "not_found") return c.json({ error: "not_found" }, 404);
      if (result.kind === "decided") {
        c.get("log").info({ outcome: "decided" }, "join request decide");
        return c.json({ error: "decided", status: result.status } satisfies DecidedError, 409);
      }
      afterDecision(result.notice, id.data, "declined");
      c.get("log").info({ outcome: "declined", joinedList: false }, "join request decide");
      return c.body(null, 204);
    },
  });

  // Proves the alerts (feature 8 research R12): the server records what a rule watches, as if the
  // problem happened. The log holds the kind only.
  protectedRoute(app, {
    method: "post",
    path: "/api/admin/alert-test",
    access: "admin",
    handler: async (c) => {
      const body = await validateJson(c, alertTestBody);
      if (!body.ok) return body.response;
      const started = runAlertTest(body.data.alert, deps.alertTargets ?? {}, Date.now());
      if (!started) return c.json({ error: "unavailable" }, 503);
      c.get("log").info({ alert: body.data.alert }, "alert test");
      return c.body(null, 204);
    },
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/admin/invitations",
    access: { user: "muniInvitation.manage" },
    handler: (c) => {
      if (!db) return c.json({ invitations: [] } satisfies MuniInvitationListResponse);
      return c.json({
        invitations: listMuniInvitations(db, Date.now()),
      } satisfies MuniInvitationListResponse);
    },
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/admin/invitations",
    access: { user: "muniInvitation.manage" },
    handler: async (c) => {
      const body = await validateOptionalJson(c, confirmOverLimitBody);
      if (!body.ok) return body.response;
      if (!db || !gate) return c.json({ error: "unavailable" }, 503);
      if (!body.data.confirmOverLimit) {
        const over = overLimit(db);
        if (over) {
          c.get("log").info({ outcome: "over_limit" }, "muni invitation");
          return c.json({ error: "over_limit", ...over } satisfies OverLimitError, 409);
        }
      }
      const created = gate.run(() =>
        db.transaction((tx) => createMuniInvitation(tx, c.get("actor")!.userId, Date.now())),
      );
      // The token is sent only here, and is never logged.
      c.get("log").info({ outcome: "created" }, "muni invitation");
      return c.json(created satisfies CreateMuniInvitationResponse, 201);
    },
  });

  protectedRoute(app, {
    method: "delete",
    path: "/api/admin/invitations/:id",
    access: { user: "muniInvitation.manage" },
    handler: (c) => {
      const id = requestIdParam(c.req.param("id"));
      if (!id.success) return c.json({ error: "not_found" }, 404);
      if (!db || !gate) return c.json({ error: "unavailable" }, 503);
      const found = gate.run(() =>
        db.transaction((tx) => revokeMuniInvitation(tx, id.data, Date.now())),
      );
      if (!found) return c.json({ error: "not_found" }, 404);
      c.get("log").info({ outcome: "revoked" }, "muni invitation");
      return c.body(null, 204);
    },
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/admin/settings",
    access: "admin",
    handler: (c) => {
      if (!db) return c.json({ error: "unavailable" }, 503);
      return c.json(settingsAnswer(db));
    },
  });

  protectedRoute(app, {
    method: "patch",
    path: "/api/admin/settings",
    access: { user: "installation.update" },
    handler: async (c) => {
      const body = await validateJson(c, updateSettingsBody);
      if (!body.ok) return body.response;
      if (!db || !gate) return c.json({ error: "unavailable" }, 503);
      const changes: Partial<Parameters<typeof updateSettings>[2]> = {};
      if (body.data.userLimit !== undefined) changes.userLimit = body.data.userLimit;
      if (body.data.unbackedRequests !== undefined) {
        changes.unbackedRequests = body.data.unbackedRequests;
      }
      if (body.data.runBy !== undefined) changes.runBy = body.data.runBy;
      db.transaction((tx) => updateSettings(tx, gate, changes, c.get("actor")!.userId, Date.now()));
      // The names of the changed fields only, never their values.
      c.get("log").info({ outcome: "updated", fields: Object.keys(changes) }, "admin settings");
      return c.json(settingsAnswer(db));
    },
  });
}
