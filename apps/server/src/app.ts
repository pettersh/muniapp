import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { VersionResponse } from "@muni/shared";
import { Hono, type Context } from "hono";
import { matchedRoutes } from "hono/route";
import type { Health } from "./health.js";
import type { Logger } from "./logger.js";

export interface AppOptions {
  version: string;
  health: Health;
  logger: Logger;
  /** The web app's build output. When it does not exist, only the API is served. */
  webDistPath: string;
  /** Returns the ID to use for a request. Defaults to a new UUID. */
  correlationId?: () => string;
}

export type AppEnv = { Variables: { correlationId: string; log: Logger } };

export function createApp(options: AppOptions): Hono<AppEnv> {
  const { health, logger, webDistPath } = options;
  const correlationId = options.correlationId ?? randomUUID;
  const app = new Hono<AppEnv>();

  // Correlation ID and request log (OB-01, OB-02). The log has the method, the route pattern
  // (never the raw path or query string), the status and the duration: no IP addresses, headers
  // or bodies.
  app.use("*", async (c, next) => {
    const id = correlationId();
    const log = logger.child({ correlation_id: id });
    c.set("correlationId", id);
    c.set("log", log);
    const started = performance.now();
    await next();
    c.header("x-correlation-id", id);
    log.info(
      {
        method: c.req.method,
        route: answeringRoute(c),
        status: c.res.status,
        duration_ms: Math.round(performance.now() - started),
      },
      "request",
    );
  });

  app.get("/api/version", (c) => c.json({ version: options.version } satisfies VersionResponse));

  app.get("/health", (c) => {
    const result = c.req.query("probe") === "live" ? health.liveness() : health.readiness();
    c.header("cache-control", "no-store");
    return c.json(result.body, result.code);
  });

  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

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
 * The pattern of the route that answered, such as `/api/version`. Handlers take only the context,
 * middleware also takes `next`, so the first matched handler is the one that answered.
 */
function answeringRoute(c: Context): string {
  return matchedRoutes(c).find((route) => route.handler.length < 2)?.path ?? "*";
}
