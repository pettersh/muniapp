import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { VersionResponse } from "@muni/shared";
import { isSpanContextValid, trace } from "@opentelemetry/api";
import { Hono, type Context } from "hono";
import { matchedRoutes } from "hono/route";
import { actorMiddleware, type SessionInfo } from "./access/actor.js";
import { originCheck } from "./access/origin-check.js";
import type { Actor } from "./access/policy.js";
import { JoinPasses } from "./access/join-pass.js";
import { protectedRoute, type JoinRequester } from "./access/routes.js";
import { registerAccount } from "./account/delete.js";
import { readInstallationHealth, type HealthDeps } from "./health/figures.js";
import type { AlertTargets } from "./admin/alert-test.js";
import { registerClientErrors } from "./api/client-errors.js";
import { registerAdmin } from "./api/admin.js";
import { registerCompleted } from "./api/completed.js";
import { registerJoin } from "./api/join.js";
import { registerMe } from "./api/me.js";
import { registerSessionStatus } from "./api/session-status.js";
import { liveLookup } from "./access/membership.js";
import { AccessRules } from "./auth/access-rules.js";
import { clientIpHeader, type Auth } from "./auth/auth.js";
import { runInSignInScope } from "./auth/sign-in-scope.js";
import type { Db } from "./db/client.js";
import { WriteNotAllowedError, type WriteGate } from "./db/write-gate.js";
import type { HealthCounters } from "./health/counters.js";
import type { Health } from "./health.js";
import { LiveHub } from "./live/hub.js";
import { registerLive } from "./live/route.js";
import type { Logger } from "./logger.js";
import { PushSender } from "./push/send.js";
import { instruments, statusClass } from "./telemetry/metrics.js";
import { registerPushSubscriptions } from "./push/subscriptions.js";
import { registerInvitations } from "./sharing/invitations.js";
import { registerMembers } from "./sharing/members.js";
import { registerPull } from "./sync/pull.js";
import { registerPush } from "./sync/push.js";

export interface AppOptions {
  version: string;
  health: Health;
  logger: Logger;
  /** The web app's build output. When it does not exist, only the API is served. */
  webDistPath: string;
  /** Returns the ID to use for a request. Defaults to the trace ID, or a new UUID without one. */
  correlationId?: () => string;
  /** Better Auth, or null when sign-in is not configured (research R11). Default null. */
  auth?: Auth | null;
  /** The administrator and the allowlist. Default: nobody. */
  rules?: AccessRules;
  /** The app's public origin, for the CSRF check. Default `http://localhost:8080`. */
  appUrl?: string;
  /** For Muni's own reads and writes, such as `PATCH /api/me` and the sync endpoints. */
  db?: Db;
  gate?: WriteGate;
  /**
   * The live hub (feature 4 contracts/live-updates.md). `main.ts` creates it so it can close the
   * streams on drain and shutdown; by default each app gets its own, which suits tests.
   */
  liveHub?: LiveHub;
  /** For tests of the live stream. */
  liveTimings?: { pingMs?: number; sessionCheckMs?: number };
  /**
   * Signs and reads join passes (feature 7b). By default made from Better Auth's secret, so it
   * matches the passes the sign-in callback sets.
   */
  joinPasses?: JoinPasses | null;
  /**
   * Sends web push (feature 6). `main.ts` creates it from the VAPID keys and shares it with the
   * reminder sender, so one pool limits every request. Default: push turned off.
   */
  push?: PushSender;
  /** The error counters of the health section (feature 8). Default: none are kept. */
  counters?: HealthCounters;
  /** What the alert test acts on (feature 8). `main.ts` fills in the reminder sender later. */
  alertTargets?: AlertTargets;
  /** The sources of the health section (feature 8). Anything left out reads as nothing there. */
  healthSources?: Partial<Omit<HealthDeps, "db" | "release">>;
}

export type AppEnv = {
  Variables: {
    correlationId: string;
    log: Logger;
    actor: Actor;
    session: SessionInfo;
    /** Signs and reads join passes (feature 7b), or null without sign-in. */
    joinPasses: JoinPasses | null;
    /** Set by `joinPass` routes: the person without an account, from their join pass. */
    requester: JoinRequester | null;
    /** Set by a streaming route: the request log waits for it, to record the full duration. */
    streamEnded?: Promise<void>;
  };
};

/**
 * Better Auth endpoints that work without a confirmed session: starting and finishing a sign-in,
 * the handoff, and signing out. Every other one refuses an unconfirmed session, which counts as no
 * session (research R3).
 */
const openAuthPaths = [
  "/api/auth/sign-in/",
  "/api/auth/callback/",
  "/api/auth/handoff/",
  "/api/auth/sign-out",
  "/api/auth/error",
  "/api/auth/ok",
];

const isOpenAuthPath = (path: string) => openAuthPaths.some((open) => path.startsWith(open));

export function createApp(options: AppOptions): Hono<AppEnv> {
  const { health, logger, webDistPath } = options;
  const correlationId = options.correlationId ?? traceIdOrUuid;
  const auth = options.auth ?? null;
  const rules = options.rules ?? new AccessRules({ adminEmail: undefined });
  const app = new Hono<AppEnv>();
  const liveHub = options.liveHub ?? (options.db ? new LiveHub(liveLookup(options.db)) : null);
  const push = options.push ?? new PushSender({ mode: "not_configured" });
  const joinPasses =
    options.joinPasses ??
    (typeof auth?.options.secret === "string" ? new JoinPasses(auth.options.secret) : null);

  app.onError((error, c) => {
    if (error instanceof WriteNotAllowedError) return c.json({ error: "unavailable" }, 503);
    c.get("log")?.error({ err: error.name }, "unhandled error");
    return c.json({ error: "internal" }, 500);
  });

  // Correlation ID and request log (OB-01, OB-02). The log has the method, the route pattern
  // (never the raw path or query string), the status and the duration: no IP addresses, headers
  // or bodies. The same route pattern, the method and the status class go to the measurement
  // `muni.http.server.duration`, and name the request's span (feature 8 research R11).
  app.use("*", async (c, next) => {
    const id = correlationId();
    const log = logger.child({ correlation_id: id });
    c.set("correlationId", id);
    c.set("log", log);
    const started = performance.now();
    await next();
    c.header("x-correlation-id", id);
    // The probes call /health every few seconds; at info level they would fill the log cap.
    const level = c.req.path === "/health" ? "debug" : "info";
    const route = answeringRoute(c);
    const status = c.res.status;
    if (c.req.path !== "/health") {
      recordRequest(c, route, status, performance.now() - started, options);
    }
    const write = () =>
      log[level](
        {
          method: c.req.method,
          route,
          status,
          duration_ms: Math.round(performance.now() - started),
        },
        "request",
      );
    // A stream is logged when it ends, with its whole duration (contracts/live-updates.md).
    const streamEnded = c.get("streamEnded");
    if (streamEnded) void streamEnded.then(write);
    else write();
  });

  // Every /api response is private and changes with the session.
  app.use("/api/*", async (c, next) => {
    c.set("joinPasses", joinPasses);
    c.set("requester", null);
    await next();
    c.res.headers.set("cache-control", "no-store");
  });
  app.use("/api/*", originCheck(options.appUrl ?? "http://localhost:8080"));
  const actor = actorMiddleware(
    auth,
    rules,
    options.db && options.gate ? { db: options.db, gate: options.gate } : undefined,
  );
  app.use("/api/*", async (c, next) => {
    if (isOpenAuthPath(c.req.path)) {
      c.set("actor", null);
      c.set("session", { state: "none", sessionId: null, user: null });
      return next();
    }
    return actor(c, next);
  });

  // Better Auth (research R1). Mounted before the /api not-found route.
  app.all("/api/auth/*", async (c) => {
    if (!auth) return c.json({ error: "sign_in_not_configured" }, 503);
    if (options.gate && !options.gate.isOpen()) return c.json({ error: "unavailable" }, 503);
    if (!isOpenAuthPath(c.req.path) && c.get("session").state === "unconfirmed") {
      return c.json({ error: "not_signed_in" }, 401);
    }
    // Each call runs in its own sign-in scope, where the callback hands the Microsoft subject to
    // the user create hook (feature 7b research R2).
    const request = withClientIp(c.req.raw);
    return runInSignInScope(() => auth.handler(request));
  });

  protectedRoute(app, {
    method: "get",
    path: "/api/version",
    access: "public",
    handler: (c) => c.json({ version: options.version } satisfies VersionResponse),
  });
  registerSessionStatus(app, auth !== null, options.db);
  registerMe(app, { db: options.db, gate: options.gate });
  registerAdmin(app, {
    allowlist: rules.allowlist,
    db: options.db,
    gate: options.gate,
    hub: liveHub,
    rules,
    push,
    logger,
    alertTargets: options.alertTargets,
    health: options.db
      ? (now) =>
          readInstallationHealth(
            {
              release: options.version,
              startedAt: options.counters?.startedAt ?? Date.now(),
              databaseBytes: () => 0,
              lastReminderCheckAt: () => options.alertTargets?.reminders?.lastCheckAt ?? null,
              counters: options.counters,
              liveConnections: () => liveHub?.count() ?? 0,
              cost: () => ({ state: "not_configured" }),
              ...options.healthSources,
              db: options.db!,
            },
            now,
          )
      : undefined,
  });
  registerClientErrors(app, { counters: options.counters, version: options.version });
  registerJoin(app, { db: options.db, gate: options.gate, rules, push, logger });
  registerPush(app, { db: options.db, gate: options.gate, hub: liveHub, push, logger });
  registerPushSubscriptions(app, { db: options.db, gate: options.gate, push });
  registerPull(app, { db: options.db });
  registerCompleted(app, { db: options.db });
  registerLive(app, { db: options.db, hub: liveHub, auth, timings: options.liveTimings });
  registerInvitations(app, { db: options.db, gate: options.gate, hub: liveHub, auth });
  registerMembers(app, { db: options.db, gate: options.gate, hub: liveHub, push, logger });
  registerAccount(app, { db: options.db, gate: options.gate, hub: liveHub, auth });

  app.get("/health", (c) => {
    const result = c.req.query("probe") === "live" ? health.liveness() : health.readiness();
    c.header("cache-control", "no-store");
    return c.json(result.body, result.code);
  });

  protectedRoute(app, {
    method: "all",
    path: "/api/*",
    access: "public",
    handler: (c) => c.json({ error: "not_found" }, 404),
  });

  const indexPath = path.join(webDistPath, "index.html");
  if (fs.existsSync(indexPath)) {
    // Cache headers are set after the static handler, which builds its own response.
    app.use("*", async (c, next) => {
      await next();
      if (c.res.status !== 200 || c.req.path.startsWith("/api/") || c.req.path === "/health")
        return;
      c.res.headers.set(
        "cache-control",
        c.req.path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      );
    });
    app.use("*", serveStatic({ root: webDistPath }));
    // Single-page app: paths without a file extension get index.html.
    app.get("*", (c) => {
      if (path.extname(c.req.path) !== "") return c.notFound();
      c.header("cache-control", "no-cache");
      return c.html(fs.readFileSync(indexPath, "utf8"));
    });
  }

  return app;
}

/**
 * Copies the request with the client address in `x-muni-client-ip`, for Better Auth's rate limit
 * (research R17). The address is the last one in `x-forwarded-for`: the one the Container Apps
 * ingress added. Earlier entries come from the client and cannot be trusted. Any
 * `x-muni-client-ip` the client sent is replaced. The address is never logged or stored.
 */
function withClientIp(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete(clientIpHeader);
  const forwarded = request.headers.get("x-forwarded-for");
  const last = forwarded
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);
  if (last) headers.set(clientIpHeader, last);
  return new Request(request, { headers });
}

/**
 * The measurement of one answer, the span's name, and the server error counter (feature 8
 * research R11, data-model.md Health counters). Only the pattern, the method and the status class:
 * no ID, path, user agent or address (FR-016).
 */
function recordRequest(
  c: Context,
  route: string,
  status: number,
  durationMs: number,
  options: AppOptions,
): void {
  const method = c.req.method;
  instruments().httpDuration.record(durationMs, {
    "http.route": route,
    "http.request.method": method,
    "http.response.status_class": statusClass(status),
  });
  const span = trace.getActiveSpan();
  span?.updateName(`${method} ${route}`);
  span?.setAttribute("http.route", route);
  if (status >= 500) {
    // A closed write gate answers 503 on a drained instance: the handover, not an error.
    const gateClosed = status === 503 && options.gate !== undefined && !options.gate.isOpen();
    if (!gateClosed) options.counters?.add("serverErrors", 1);
  }
}

/**
 * The pattern of the route that answered, such as `/api/version`. Handlers take only the context,
 * middleware also takes `next`, so the first matched handler is the one that answered.
 */
function answeringRoute(c: Context): string {
  return matchedRoutes(c).find((route) => route.handler.length < 2)?.path ?? "*";
}

/**
 * The correlation ID is the trace ID of the request's span (OB-01, research R11), so log lines and
 * traces of one request share it. Without telemetry there is no span, and a UUID is used.
 */
export function traceIdOrUuid(): string {
  const spanContext = trace.getActiveSpan()?.spanContext();
  return spanContext && isSpanContextValid(spanContext) ? spanContext.traceId : randomUUID();
}
