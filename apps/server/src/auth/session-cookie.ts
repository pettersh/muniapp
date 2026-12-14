import type { Context } from "hono";
import { deleteCookie } from "hono/cookie";
import type { Auth } from "./auth.js";

/**
 * Removes the session cookie from the browser, after the session itself is gone (an account that
 * was deleted). Better Auth names the cookie, with the `__Secure-` prefix over HTTPS.
 */
export async function clearSessionCookie(c: Context, auth: Auth | null): Promise<void> {
  if (!auth) return;
  const { name, attributes } = (await auth.$context).authCookies.sessionToken;
  deleteCookie(c, name, {
    path: attributes.path,
    secure: attributes.secure,
    httpOnly: true,
    sameSite: "Lax",
  });
}
