import type { LiveEventName } from "@muni/shared";
import type { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { AppEnv } from "../app.js";
import { protectedRoute } from "../access/routes.js";
import type { Auth } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import { currentVersion } from "../sharing/versions.js";
import type { LiveHub } from "./hub.js";

export const pingMs = 25_000;
export const sessionCheckMs = 5 * 60 * 1000;
export const retryMs = 3000;

export interface LiveRouteOptions {
  db?: Db;
  hub: LiveHub | null;
  auth: Auth | null;
  /** For tests. */
  timings?: { pingMs?: number; sessionCheckMs?: number };
}

/**
 * `GET /api/live` (signedIn, feature 4 contracts/live-updates.md): a Server-Sent Events stream that
 * says only "changed, version N". It sends `retry: 3000`, then `hello` with the current version, a
 * `: ping` comment every 25 seconds, and checks the session every 5 minutes, closing the stream when
 * it is no longer valid and confirmed. The request log line is written when the stream ends, and
 * never holds the events.
 */
export function registerLive(app: Hono<AppEnv>, options: LiveRouteOptions): void {
  const { db, hub, auth } = options;
  const ping = options.timings?.pingMs ?? pingMs;
  const sessionCheck = options.timings?.sessionCheckMs ?? sessionCheckMs;

  const sessionStillValid = async (headers: Headers): Promise<boolean> => {
    if (!auth) return false;
    try {
      const data = await auth.api.getSession({ headers, query: { disableRefresh: true } });
      return data?.session.confirmedAt != null;
    } catch {
      return false;
    }
  };

  protectedRoute(app, {
    method: "get",
    path: "/api/live",
    access: "signedIn",
    handler: (c) => {
      const actor = c.get("actor");
      if (!actor || !db || !hub) return c.json({ error: "not_signed_in" }, 401);
      let streamEnded!: () => void;
      c.set("streamEnded", new Promise<void>((resolve) => (streamEnded = resolve)));
      const headers = new Headers(c.req.raw.headers);

      return streamSSE(c, async (stream) => {
        let finish!: () => void;
        const done = new Promise<void>((resolve) => (finish = resolve));
        const send = (event: LiveEventName, data: { version: number }) =>
          void stream.writeSSE({ event, data: JSON.stringify(data) });
        const remove = hub.add(actor, { send, close: () => finish() });
        stream.onAbort(() => finish());

        const pinger = setInterval(() => void stream.write(": ping\n\n"), ping);
        const checker = setInterval(() => {
          void sessionStillValid(headers).then((valid) => {
            if (!valid) finish();
          });
        }, sessionCheck);
        try {
          void stream.write(`retry: ${retryMs}\n\n`);
          send("hello", { version: currentVersion(db) });
          await done;
        } finally {
          clearInterval(pinger);
          clearInterval(checker);
          remove();
          streamEnded();
        }
      });
    },
  });
}
