import type { Context, Handler, Hono } from "hono";
import type { AppEnv } from "../app.js";
import { decide, type ListAction, type MembershipLookup, type UserAction } from "./policy.js";

/** How a route is protected (contracts/access-layer.md, "Declaring routes"). */
export type Access =
  | "public"
  | "signedIn"
  | "admin"
  | { list: ListAction; listId: (c: Context<AppEnv>) => string }
  | { user: UserAction };

export type Method = "get" | "post" | "put" | "patch" | "delete" | "all";

export interface RouteDeclaration {
  method: Method;
  path: string;
  access: Access;
}

/**
 * The declarations made through `protectedRoute`, per app. A test compares them with every route
 * Hono has registered, so an `/api` route cannot be added without one (SV-03).
 */
const registries = new WeakMap<Hono<AppEnv>, RouteDeclaration[]>();

export function declaredRoutes(app: Hono<AppEnv>): readonly RouteDeclaration[] {
  return registries.get(app) ?? [];
}

/** Every handler registered through `protectedRoute`, so the test can tell them from others. */
const handlers = new WeakSet<Handler<AppEnv>>();

export function isDeclaredHandler(handler: unknown): boolean {
  return typeof handler === "function" && handlers.has(handler as Handler<AppEnv>);
}

/**
 * Registers a route with its access declaration. Refusals are `401 not_signed_in` and
 * `403 forbidden` (contracts/http-api.md).
 */
export function protectedRoute(
  app: Hono<AppEnv>,
  route: RouteDeclaration & {
    handler: Handler<AppEnv>;
    /** Needed for `{ list }` access. Feature 3 provides the one that reads the database. */
    membership?: MembershipLookup;
  },
): void {
  const { method, path, access, handler, membership } = route;
  const registry = registries.get(app) ?? [];
  registry.push({ method, path, access });
  registries.set(app, registry);

  const guard: Handler<AppEnv> = async (c, next) => {
    if (access === "public") return next();
    const actor = c.get("actor");
    const decision =
      access === "signedIn"
        ? decide(actor, "profile.update")
        : access === "admin"
          ? decide(actor, "admin.view")
          : "user" in access
            ? decide(actor, access.user)
            : membership
              ? decide(actor, access.list, { listId: access.listId(c), lookup: membership })
              : decide(actor, access.list);
    if (decision.allow) return next();
    return decision.reason === "not_signed_in"
      ? c.json({ error: "not_signed_in" }, 401)
      : c.json({ error: "forbidden" }, 403);
  };

  handlers.add(guard);
  handlers.add(handler);
  if (method === "all") app.all(path, guard, handler);
  else app.on(method.toUpperCase(), path, guard, handler);
}
