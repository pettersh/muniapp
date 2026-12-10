import type { SessionStatusResponse } from "@muni/shared";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";

/** `GET /api/session-status` (public): whether sign-in is available (contracts/http-api.md). */
export function registerSessionStatus(app: Hono<AppEnv>, signInAvailable: boolean): void {
  protectedRoute(app, {
    method: "get",
    path: "/api/session-status",
    access: "public",
    handler: (c) =>
      c.json({
        signIn: signInAvailable ? "available" : "not_configured",
      } satisfies SessionStatusResponse),
  });
}
