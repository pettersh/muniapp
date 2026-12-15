import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../app.js";
import type { AccessRules } from "../auth/access-rules.js";
import type { Auth } from "../auth/auth.js";
import type { Actor } from "./policy.js";

/** Whether the request carries a session, and whether it is confirmed (research R3). */
export type SessionState = "none" | "unconfirmed" | "confirmed";

/** What the actor middleware leaves in the context for the routes and for `me`. */
export interface SessionInfo {
  state: SessionState;
  /**
   * The session's ID, when there is one (feature 6): a device's subscription for notifications is
   * tied to it, and deleted with it (research R9). Never logged.
   */
  sessionId?: string | null;
  user: {
    id: string;
    email: string;
    name: string;
    language: string | null;
    /** The user's own picture, for `GET /api/me` only (ADR-025). */
    image: string | null;
  } | null;
}

/**
 * Builds the actor once per request (contracts/access-layer.md, "The actor"). No session, an expired
 * session, or an unconfirmed one gives a null actor. The administrator is decided on each request
 * from `ADMIN_EMAIL` (FR-025).
 *
 * The session is read without refreshing it first, so that an unconfirmed session is never moved
 * forward to 90 days. A confirmed session that is due a refresh (more than a day since the last) is
 * then read again with refreshing, which writes its new expiry and renews the cookie (research R4).
 * Any `set-cookie` header from Better Auth is passed on.
 */
export function actorMiddleware(auth: Auth | null, rules: AccessRules): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("actor", null);
    c.set("session", { state: "none", sessionId: null, user: null });
    if (!auth) return next();

    const headers = c.req.raw.headers;
    let result = await auth.api.getSession({
      headers,
      query: { disableRefresh: true },
      returnHeaders: true,
    });
    let data = result.response;
    const confirmed = data?.session.confirmedAt != null;
    if (data && confirmed && refreshDue(data.session.expiresAt, auth)) {
      result = await auth.api.getSession({ headers, returnHeaders: true });
      data = result.response;
    }
    const cookies = result.headers.getSetCookie?.() ?? [];
    for (const cookie of cookies) c.header("set-cookie", cookie, { append: true });

    if (data) {
      const user = data.user as typeof data.user & { language?: string | null };
      const image = typeof user.image === "string" ? user.image : null;
      const stillConfirmed = data.session.confirmedAt != null;
      c.set("session", {
        state: stillConfirmed ? "confirmed" : "unconfirmed",
        sessionId: data.session.id,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          language: user.language ?? null,
          image,
        },
      });
      if (stillConfirmed) {
        const actor: Actor = { userId: user.id, isAdmin: rules.isAdmin(user.email) };
        c.set("actor", actor);
      }
    }
    return next();
  };
}

/** Better Auth's own rule: refresh when more than `updateAge` has passed since the last refresh. */
function refreshDue(expiresAt: Date, auth: Auth): boolean {
  const { expiresIn = 0, updateAge = 0 } = auth.options.session ?? {};
  return new Date(expiresAt).getTime() - expiresIn * 1000 + updateAge * 1000 <= Date.now();
}
