import {
  initials,
  language as languageSchema,
  profilePicture,
  updateMeRequest,
  type MeResponse,
} from "@muni/shared";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import type { Db } from "../db/client.js";
import { user as userTable } from "../db/schema.js";
import { openRequestCount } from "../join/signals.js";
import type { WriteGate } from "../db/write-gate.js";
import { validateJson } from "./validate.js";

function toMe(
  user: { id: string; name: string; email: string; language: string | null; image?: string | null },
  isAdmin: boolean,
  confirmDelete: boolean,
  openJoinRequests: number | null = null,
): MeResponse {
  const language = languageSchema.safeParse(user.language);
  return {
    id: user.id,
    displayName: user.name,
    initials: initials(user.name),
    email: user.email,
    language: language.success ? language.data : null,
    isAdmin,
    confirmDelete,
    // The user's own picture (ADR-025). This route only ever answers about the signed-in user.
    picture: profilePicture.safeParse(user.image).success ? user.image! : null,
    openJoinRequests,
  };
}

/** The "Confirm before deleting" setting; on when it cannot be read (FR-014). */
function confirmDeleteOf(db: Db | undefined, userId: string): boolean {
  if (!db) return true;
  const row = db
    .select({ confirmDelete: userTable.confirmDelete })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .get();
  return row?.confirmDelete ?? true;
}

/**
 * `GET /api/me` and `PATCH /api/me`, both signedIn (contracts/http-api.md). `PATCH` cannot set the
 * picture: the request schema refuses unknown fields (feature 3b contracts/me-api.md).
 */
export function registerMe(app: Hono<AppEnv>, deps: { db?: Db; gate?: WriteGate }): void {
  protectedRoute(app, {
    method: "get",
    path: "/api/me",
    access: "signedIn",
    handler: (c) => {
      const { user } = c.get("session");
      const actor = c.get("actor");
      if (!user || !actor) return c.json({ error: "not_signed_in" }, 401);
      // The number of open requests to join, for the administrator only (feature 7b FR-010).
      const open = actor.isAdmin && deps.db ? openRequestCount(deps.db, Date.now()) : null;
      return c.json(toMe(user, actor.isAdmin, confirmDeleteOf(deps.db, actor.userId), open));
    },
  });

  protectedRoute(app, {
    method: "patch",
    path: "/api/me",
    access: "signedIn",
    handler: async (c) => {
      const actor = c.get("actor");
      const { db, gate } = deps;
      if (!actor || !db || !gate) return c.json({ error: "not_signed_in" }, 401);
      const body = await validateJson(c, updateMeRequest);
      if (!body.ok) return body.response;
      const changes: { name?: string; language?: string; updatedAt: Date } = {
        updatedAt: new Date(),
      };
      if (body.data.displayName !== undefined) changes.name = body.data.displayName;
      if (body.data.language !== undefined) changes.language = body.data.language;
      gate.run(() => db.update(userTable).set(changes).where(eq(userTable.id, actor.userId)).run());
      const user = db.select().from(userTable).where(eq(userTable.id, actor.userId)).get();
      if (!user) return c.json({ error: "not_signed_in" }, 401);
      c.get("log").info({ outcome: "profile_updated", fields: Object.keys(body.data) }, "profile");
      const open = actor.isAdmin ? openRequestCount(db, Date.now()) : null;
      return c.json(toMe(user, actor.isAdmin, user.confirmDelete, open));
    },
  });
}
