import {
  clientErrorBatch,
  clientErrorBodyMaxBytes,
  scrubErrorMessage,
  type ClientErrorReport,
} from "@muni/shared";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import type { HealthCounters } from "../health/counters.js";
import { ClientErrorLimits } from "../health/client-error-limits.js";
import { validateValue } from "./validate.js";

export interface ClientErrorsDeps {
  counters?: HealthCounters;
  limits?: ClientErrorLimits;
  /** The release this server runs, put on each log line. */
  version: string;
}

/** The address the ingress added: the last entry of `x-forwarded-for` (research R17). */
function addressOf(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  return (
    forwarded
      ?.split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .at(-1) ?? "unknown"
  );
}

/**
 * `POST /api/client-errors` (public, so that errors on the sign-in page reach us; feature 8 US8).
 * The body is refused above 16 KB before it is parsed, checked with the shared schema, limited,
 * scrubbed again, logged one `warn` line per report, and counted. Nothing is stored.
 */
export function registerClientErrors(app: Hono<AppEnv>, deps: ClientErrorsDeps): void {
  const limits = deps.limits ?? new ClientErrorLimits();

  protectedRoute(app, {
    method: "post",
    path: "/api/client-errors",
    access: "public",
    handler: async (c) => {
      const declared = Number(c.req.header("content-length") ?? "0");
      if (declared > clientErrorBodyMaxBytes) return c.json({ error: "too_large" }, 413);
      const raw = await c.req.text();
      if (Buffer.byteLength(raw) > clientErrorBodyMaxBytes) {
        return c.json({ error: "too_large" }, 413);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return c.json({ error: "invalid" }, 400);
      }
      const body = validateValue(c, clientErrorBatch, parsed);
      if (!body.ok) return body.response;

      const session = c.get("session");
      const signedIn = session.state === "confirmed" && session.sessionId !== null;
      const admitted = limits.admit(
        {
          sessionId: signedIn ? (session.sessionId ?? null) : null,
          address: addressOf(c.req.raw.headers),
        },
        body.data.reports.length,
      );
      if (!admitted) return c.json({ error: "rate_limited" }, 429);

      const log = c.get("log");
      let counted = 0;
      for (const report of body.data.reports) {
        const scrubbed: ClientErrorReport = {
          ...report,
          message: scrubErrorMessage(report.message),
        };
        log.warn({ ...scrubbed, version: deps.version, signedIn }, "client error");
        counted += report.count;
      }
      deps.counters?.add("clientErrors", counted);
      return c.body(null, 202);
    },
  });
}
