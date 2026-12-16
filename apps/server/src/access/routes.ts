import type { Context, Handler, Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "../app.js";
import { joinPassCookieNames, joinProvider, type JoinPass, type JoinPasses } from "./join-pass.js";
import {
  decide,
  decideRequester,
  type ListAction,
  type MembershipLookup,
  type UserAction,
} from "./policy.js";

/**
 * How a route is protected (contracts/access-layer.md, "Declaring routes"). `joinPass` comes in
 * feature 7b: a person without an account with a valid join pass, who may reach only their own
 * request (feature 7b contracts/access-layer.md).
 */
export type Access =
  | "public"
  | "signedIn"
  | "admin"
  | "joinPass"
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
    if (access === "joinPass") {
      const requester = readRequester(c, Date.now());
      c.set("requester", requester);
      const decision = decideRequester(requester, "joinRequest.own");
      if (decision.allow) return next();
      return c.json({ error: "not_signed_in" }, 401);
    }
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

/** A requester as the join routes see them: the checked pass and its fingerprint. */
export interface JoinRequester {
  pass: JoinPass;
  fingerprint: string;
  own: boolean;
}

/**
 * The requester of this request, from the join pass cookie, or null when there is no valid pass
 * (feature 7b research R1). A `__Secure-` cookie can only have been set over HTTPS, so both names
 * are read.
 */
export function readRequester(c: Context<AppEnv>, now: number): JoinRequester | null {
  return requesterFrom(
    c.get("joinPasses") ?? null,
    getCookie(c, joinPassCookieNames.secure) ?? getCookie(c, joinPassCookieNames.plain),
    now,
  );
}

export function requesterFrom(
  passes: JoinPasses | null,
  value: string | null | undefined,
  now: number,
): JoinRequester | null {
  const pass = passes?.read(value, now) ?? null;
  if (!pass || !passes) return null;
  return { pass, fingerprint: passes.fingerprintOf(joinProvider, pass.s), own: pass.o };
}
