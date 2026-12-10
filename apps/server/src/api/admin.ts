import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";

/** `GET /api/admin` (admin): the admin page's data. Feature 7 fills it (AD-02 to AD-05). */
export function registerAdmin(app: Hono<AppEnv>): void {
  protectedRoute(app, {
    method: "get",
    path: "/api/admin",
    access: "admin",
    handler: (c) => c.json({ ok: true }),
  });
}
