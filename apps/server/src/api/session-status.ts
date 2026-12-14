import { type SessionStatusResponse } from "@muni/shared";
import { eq, isNotNull, and } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import type { Db } from "../db/client.js";
import { user } from "../db/schema.js";

const userParam = z.uuid();

/**
 * `GET /api/session-status` (public): whether sign-in is available (contracts/http-api.md). With
 * `?user=<id>` of a deleted account it also says `account: "deleted"`, so an app that got a `401`
 * knows to delete its local data (feature 4 FR-036). Any other value changes nothing, so the answer
 * tells nothing about accounts that exist.
 */
export function registerSessionStatus(app: Hono<AppEnv>, signInAvailable: boolean, db?: Db): void {
  protectedRoute(app, {
    method: "get",
    path: "/api/session-status",
    access: "public",
    handler: (c) => {
      const answer: SessionStatusResponse = {
        signIn: signInAvailable ? "available" : "not_configured",
      };
      const id = userParam.safeParse(c.req.query("user"));
      if (db && id.success) {
        const deleted = db
          .select({ id: user.id })
          .from(user)
          .where(and(eq(user.id, id.data), isNotNull(user.deletedAt)))
          .get();
        if (deleted) answer.account = "deleted";
      }
      return c.json(answer);
    },
  });
}
