import { joinState, type JoinState } from "@muni/shared";
import { JoinPasses, type JoinPass } from "../../src/access/join-pass.js";
import type { Browser, TestApp } from "./fake-microsoft.js";

/** The test app's secret is "test" x 12 (`createTestApp`), so these read and sign its passes. */
export const passes = new JoinPasses("test".repeat(12));

/** The join pass this browser holds, read with the app's key, or null. */
export function passOf(browser: Browser): JoinPass | null {
  const value =
    browser.cookies.get("muni.join")?.value ?? browser.cookies.get("__Secure-muni.join")?.value;
  return passes.read(value ? decodeURIComponent(value) : undefined, Date.now());
}

/** The location is the sign-in page: its `error` code, else null. */
export function errorOf(location: string | null): string | null {
  if (!location) return null;
  const url = new URL(location, "http://x");
  return url.pathname === "/sign-in" ? url.searchParams.get("error") : null;
}

/**
 * A person with no account signs in and is refused with `join_needed`. The browser then holds a
 * join pass, and `GET /api/join` works for it.
 */
export async function signInRefused(
  t: TestApp,
  identity: { email: string; name?: string; oid?: string },
  options: { invitation?: string; muniInvitation?: string; browser?: Browser } = {},
): Promise<Browser> {
  const browser = options.browser ?? t.browser();
  const { handoffId, microsoftUrl } = await browser.startSignIn("/", options.invitation, {
    muniInvitation: options.muniInvitation,
  });
  void handoffId;
  const callback = await browser.approveAtMicrosoft(microsoftUrl, identity);
  const result = await browser.follow(callback);
  if (errorOf(result.location) !== "join_needed") {
    throw new Error(`expected join_needed, got ${result.location}`);
  }
  return browser;
}

/** `GET /api/join` as this browser, parsed with the shared schema. */
export async function stateOf(browser: Browser): Promise<JoinState> {
  const res = await browser.request("/api/join");
  if (res.status !== 200) throw new Error(`GET /api/join answered ${res.status}`);
  return joinState.parse(await res.json());
}

/** `POST /api/join/request` as this browser. */
export function askToJoin(browser: Browser, message?: string) {
  return browser.request("/api/join/request", {
    method: "POST",
    json: message === undefined ? {} : { message },
  });
}

/**
 * The routes feature 7b added. `access.test.ts` leaves them to `invite-only-access.test.ts`, which
 * makes each one's request for seven roles, and checks that it covers them all.
 */
export function isFeature7bRoute(route: { method: string; path: string }): boolean {
  return (
    route.path === "/api/join" ||
    route.path.startsWith("/api/join/") ||
    route.path === "/api/about" ||
    route.path.startsWith("/api/muni-invitations/") ||
    route.path.startsWith("/api/admin/requests") ||
    route.path.startsWith("/api/admin/invitations") ||
    route.path === "/api/admin/settings"
  );
}
