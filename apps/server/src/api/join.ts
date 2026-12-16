import {
  invitationTokenBody,
  joinRequestBody,
  type AboutResponse,
  type JoinNotAllowed,
  type MuniInvitationLookupResponse,
} from "@muni/shared";
import { and, isNull } from "drizzle-orm";
import type { Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import type { AppEnv } from "../app.js";
import { joinPassCookieNames } from "../access/join-pass.js";
import { protectedRoute, type JoinRequester } from "../access/routes.js";
import type { AccessRules } from "../auth/access-rules.js";
import type { Db } from "../db/client.js";
import { user } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import { sendJoinRequest } from "../join/notices.js";
import { createRequest, withdrawRequest } from "../join/requests.js";
import { readSettings } from "../join/settings.js";
import { joinStateFor } from "../join/state.js";
import type { Logger } from "../logger.js";
import type { PushSender } from "../push/send.js";
import { validateJson, validateOptionalJson } from "./validate.js";

export interface JoinDeps {
  db?: Db;
  gate?: WriteGate;
  rules: AccessRules;
  push: PushSender;
  logger: Logger;
}

/**
 * The routes for people without an account (feature 7b contracts/join-api.md): reading their own
 * request, asking to join, withdrawing, "No thanks", and the public "About" answer. A requester is
 * never an actor. Every handler finds the request by the pass's fingerprint, never by an ID from
 * the client (contracts/access-layer.md). Logs hold outcomes only: no name, address, message,
 * subject, fingerprint or token.
 */
export function registerJoin(app: Hono<AppEnv>, deps: JoinDeps): void {
  const { db, gate, rules, push, logger } = deps;
  const holder = (requester: JoinRequester) => ({
    pass: requester.pass,
    fingerprint: requester.fingerprint,
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/about",
    access: "public",
    handler: (c) => {
      c.header("cache-control", "no-store");
      if (!db) return c.json({ runBy: null, adminName: null } satisfies AboutResponse);
      const runBy = readSettings(db).runBy;
      // The administrator's name goes only to users, who may know it (FR-003).
      let adminName: string | null = null;
      if (c.get("actor")) {
        adminName =
          db
            .select({ name: user.name, email: user.email })
            .from(user)
            .where(and(isNull(user.deletedAt), isNull(user.blockedAt)))
            .all()
            .find((row) => rules.isAdmin(row.email))?.name ?? null;
      }
      return c.json({ runBy, adminName } satisfies AboutResponse);
    },
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/join",
    access: "joinPass",
    handler: (c) => {
      const requester = c.get("requester");
      if (!db || !requester) return c.json({ error: "not_signed_in" }, 401);
      const state = joinStateFor(db, holder(requester), readSettings(db), rules, Date.now());
      c.header("cache-control", "no-store");
      c.get("log").info({ outcome: state.state }, "join state");
      return c.json(state);
    },
  });

  protectedRoute(app, {
    method: "post",
    path: "/api/join/request",
    access: "joinPass",
    handler: async (c) => {
      const requester = c.get("requester");
      if (!db || !gate || !requester) return c.json({ error: "not_signed_in" }, 401);
      // An empty body is a request without a message.
      const body = await validateOptionalJson(c, joinRequestBody);
      if (!body.ok) return body.response;
      const result = createRequest(
        db,
        gate,
        holder(requester),
        rules,
        body.data.message ?? null,
        Date.now(),
      );
      if (result.kind === "not_allowed") {
        c.get("log").info({ outcome: "not_allowed" }, "join request");
        return c.json({ error: "not_allowed", state: result.state } satisfies JoinNotAllowed, 409);
      }
      c.get("log").info({ outcome: "created", backed: result.backed }, "join request");
      // After the commit, without holding up the person (research R9).
      void sendJoinRequest({ db, gate, push, logger, rules }, result.id);
      return c.json(result.state, 201);
    },
  });

  protectedRoute(app, {
    method: "delete",
    path: "/api/join/request",
    access: "joinPass",
    handler: (c) => {
      const requester = c.get("requester");
      if (!db || !gate || !requester) return c.json({ error: "not_signed_in" }, 401);
      const result = withdrawRequest(db, gate, holder(requester), rules, Date.now());
      c.get("log").info({ outcome: result.kind }, "join request");
      if (result.kind === "not_allowed") {
        return c.json({ error: "not_allowed", state: result.state } satisfies JoinNotAllowed, 409);
      }
      return c.json(result.state);
    },
  });

  // "No thanks": clears the pass. Nothing else changes, and a link stays as it was.
  protectedRoute(app, {
    method: "delete",
    path: "/api/join",
    access: "public",
    handler: (c) => {
      for (const name of Object.values(joinPassCookieNames)) {
        deleteCookie(c, name, {
          path: "/api",
          secure: name.startsWith("__Secure-"),
          httpOnly: true,
          sameSite: "Lax",
        });
      }
      return c.body(null, 204);
    },
  });

  // A person who already has an account has access, and the link stays unused (US5 scenario 6).
  // The answer is `member` for every token, so it says nothing about the token.
  protectedRoute(app, {
    method: "post",
    path: "/api/muni-invitations/lookup",
    access: "signedIn",
    handler: async (c) => {
      const body = await validateJson(c, invitationTokenBody);
      if (!body.ok) return body.response;
      c.get("log").info({ outcome: "member" }, "muni invitation lookup");
      return c.json({ status: "member" } satisfies MuniInvitationLookupResponse);
    },
  });
}
