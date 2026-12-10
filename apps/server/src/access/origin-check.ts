import type { MiddlewareHandler } from "hono";

const changingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * CSRF protection for Muni's own `/api` endpoints (research R9, SV-06, contracts/http-api.md
 * "CSRF"). Better Auth checks its own endpoints under `/api/auth`. A change must come from the app's
 * own origin, and carry a JSON body, which a plain HTML form cannot send.
 */
export function originCheck(appUrl: string): MiddlewareHandler {
  const appOrigin = new URL(appUrl).origin;
  return async (c, next) => {
    if (!changingMethods.has(c.req.method) || c.req.path.startsWith("/api/auth/")) return next();
    const origin = c.req.header("origin");
    const sameOrigin =
      origin !== undefined
        ? origin === appOrigin
        : c.req.header("sec-fetch-site") === "same-origin";
    if (!sameOrigin) return c.json({ error: "invalid_origin" }, 403);
    const contentType = c.req.header("content-type");
    const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
    // A DELETE may have no body at all.
    const bodyless = contentType === undefined && c.req.method === "DELETE";
    if (!bodyless && type !== "application/json") {
      return c.json({ error: "unsupported_media_type" }, 415);
    }
    return next();
  };
}
