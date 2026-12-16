import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import {
  handoffRedeemRequest,
  handoffStartRequest,
  parseAcceptLanguage,
  pickLanguage,
  type HandoffStartResponse,
  type HandoffStatusResponse,
} from "@muni/shared";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies";
import { eq, lt } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { signInHandoff, type SignInHandoffRow } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Logger } from "../logger.js";
import { joinPassCookie } from "../access/join-pass.js";
import { handoffPageCsp, renderHandoffPage } from "./handoff-page.js";

/** How long a handoff lives (data-model.md SignInHandoff.expiresAt). */
export const handoffLifetimeMs = 10 * 60 * 1000;
/** Wrong codes allowed before the handoff is deleted (data-model.md SignInHandoff.attempts). */
export const maxCodeAttempts = 5;
/** How long a confirmed session lives from its last refresh (research R4). */
export const sessionLifetimeSeconds = 90 * 24 * 60 * 60;

/**
 * The handoff cookie is sent to every Better Auth path, not only `/api/auth/handoff`, so that the
 * sign-in callback can tell whether it landed in the cookie store that started the sign-in. A
 * refused callback needs that to make a join pass that is "own" (feature 7b research R4).
 */
const cookiePath = "/api/auth";

type Endpoint = GenericEndpointContext;

/** The handoff cookie's name: `__Secure-` over HTTPS (contracts/http-api.md). */
export const handoffCookieName = (secure: boolean) =>
  secure ? "__Secure-muni.handoff" : "muni.handoff";

/**
 * The handoff a cookie value names, when its secret matches and it has not expired. Reads only: the
 * sign-in callback uses it to tell whether it landed in the cookie store that started the sign-in
 * (feature 7b research R4).
 */
export function handoffForCookie(
  db: Db,
  value: string | undefined | null,
  now = Date.now(),
): SignInHandoffRow | undefined {
  if (!value) return undefined;
  const [id, secret] = value.split(".");
  if (!id || !secret) return undefined;
  const row = handoffById(db, id, now);
  return row && sameHash(row.secretHash, sha256(secret)) ? row : undefined;
}

/** A handoff that has not expired, by ID. */
export function handoffById(db: Db, id: string, now = Date.now()): SignInHandoffRow | undefined {
  const row = db.select().from(signInHandoff).where(eq(signInHandoff.id, id)).get();
  return row && row.expiresAt.getTime() > now ? row : undefined;
}

export interface HandoffOptions {
  db: Db;
  gate: WriteGate;
  logger: Logger;
}

/**
 * The sign-in handoff (research R3, contracts/http-api.md "The sign-in handoff", data-model.md
 * "Sign-in handoff"). Every session Better Auth creates starts unconfirmed. The handoff confirms it
 * when Microsoft's callback lands in the cookie store that started the sign-in, and otherwise shows
 * a 6-digit code that signs in the app that holds the handoff cookie.
 */
export function handoffPlugin({ db, gate, logger }: HandoffOptions) {
  const log = logger.child({ component: "handoff" });

  const find = (id: string): SignInHandoffRow | undefined => {
    const row = db.select().from(signInHandoff).where(eq(signInHandoff.id, id)).get();
    if (row && row.expiresAt.getTime() <= Date.now()) {
      remove(id);
      return undefined;
    }
    return row;
  };
  const remove = (id: string) =>
    gate.run(() => db.delete(signInHandoff).where(eq(signInHandoff.id, id)).run());
  const removeExpired = () =>
    gate.run(() => db.delete(signInHandoff).where(lt(signInHandoff.expiresAt, new Date())).run());

  const cookieName = (ctx: Endpoint) =>
    handoffCookieName(ctx.context.authCookies.sessionToken.attributes.secure ?? false);
  const cookieAttributes = (ctx: Endpoint) => ({
    httpOnly: true,
    secure: ctx.context.authCookies.sessionToken.attributes.secure ?? false,
    sameSite: "lax" as const,
    path: cookiePath,
  });
  const clearCookie = (ctx: Endpoint) =>
    ctx.setCookie(cookieName(ctx), "", { ...cookieAttributes(ctx), maxAge: 0 });

  /** The handoff named by this browser's handoff cookie, if the cookie's secret matches. */
  const fromCookie = (ctx: Endpoint): SignInHandoffRow | undefined => {
    const value = ctx.getCookie(cookieName(ctx));
    if (!value) return undefined;
    const [id, secret] = value.split(".");
    if (!id || !secret) return undefined;
    const row = find(id);
    return row && sameHash(row.secretHash, sha256(secret)) ? row : undefined;
  };

  const redirectToSignIn = (ctx: Endpoint, error: string) =>
    ctx.redirect(`${ctx.context.options.baseURL}/sign-in?error=${encodeURIComponent(error)}`);

  return {
    id: "muni-handoff",
    endpoints: {
      handoffStart: createAuthEndpoint("/handoff/start", { method: "POST" }, async (ctx) => {
        const body = handoffStartRequest.safeParse(ctx.body ?? {});
        const returnTo = body.success ? body.data.returnTo : "/";
        removeExpired();
        const id = randomUUID();
        const secret = randomBytes(32).toString("base64url");
        const now = Date.now();
        gate.run(() =>
          db
            .insert(signInHandoff)
            .values({
              id,
              secretHash: sha256(secret),
              returnTo,
              attempts: 0,
              expiresAt: new Date(now + handoffLifetimeMs),
              createdAt: new Date(now),
            })
            .run(),
        );
        ctx.setCookie(cookieName(ctx), `${id}.${secret}`, {
          ...cookieAttributes(ctx),
          maxAge: handoffLifetimeMs / 1000,
        });
        return ctx.json({ handoffId: id } satisfies HandoffStartResponse);
      }),

      handoffComplete: createAuthEndpoint(
        "/handoff/complete",
        { method: "GET", requireHeaders: true },
        async (ctx) => {
          const handoffId = typeof ctx.query?.h === "string" ? ctx.query.h : "";
          const token = await ctx.getSignedCookie(
            ctx.context.authCookies.sessionToken.name,
            ctx.context.secret,
          );
          const found = token ? await ctx.context.internalAdapter.findSession(token) : null;
          if (!token || !found || found.session.expiresAt.getTime() <= Date.now()) {
            throw redirectToSignIn(ctx, "state_not_found");
          }

          const handoff = handoffId ? find(handoffId) : undefined;
          if (!handoff) {
            // A callback without a handoff this server started (login CSRF, research R3): the
            // session stays unconfirmed and is removed.
            await ctx.context.internalAdapter.deleteSession(token);
            deleteSessionCookie(ctx);
            throw redirectToSignIn(ctx, "handoff_expired");
          }

          const own = fromCookie(ctx);
          if (own?.id === handoff.id) {
            // The same cookie store that started the sign-in: confirm the session here.
            await ctx.context.internalAdapter.updateSession(token, {
              confirmedAt: new Date(),
              expiresAt: new Date(Date.now() + sessionLifetimeSeconds * 1000),
            });
            remove(handoff.id);
            clearCookie(ctx);
            log.info({ outcome: "confirmed" }, "sign-in handoff");
            throw ctx.redirect(handoff.returnTo);
          }

          // Another cookie store, such as the iPhone Safari sheet: hand the sign-in over with a code,
          // and remove the session here, where the app cannot use it.
          const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
          gate.run(() =>
            db
              .update(signInHandoff)
              .set({
                userId: found.session.userId,
                codeHash: codeHash(handoff.id, code),
                attempts: 0,
              })
              .where(eq(signInHandoff.id, handoff.id))
              .run(),
          );
          await ctx.context.internalAdapter.deleteSession(token);
          deleteSessionCookie(ctx);
          log.info({ outcome: "code_shown" }, "sign-in handoff");

          const language = pickLanguage(parseAcceptLanguage(ctx.headers?.get("accept-language")));
          const headers = new Headers({
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "content-security-policy": handoffPageCsp,
            "referrer-policy": "no-referrer",
          });
          return new Response(renderHandoffPage(language, code), { status: 200, headers });
        },
      ),

      handoffStatus: createAuthEndpoint("/handoff/status", { method: "GET" }, async (ctx) => {
        const handoff = fromCookie(ctx);
        const state: HandoffStatusResponse["state"] = !handoff
          ? "none"
          : handoff.joinPass
            ? "join"
            : handoff.userId && handoff.codeHash
              ? "code_needed"
              : "waiting";
        if (state === "none") clearCookie(ctx);
        if (handoff && state === "join" && handoff.joinPass) {
          // The sign-in was refused because the person has no account (feature 7b research R3).
          // This browser holds the handoff cookie, so it gets the join pass, once. The handoff is
          // deleted with the personal data it held.
          const secure = ctx.context.authCookies.sessionToken.attributes.secure ?? false;
          const cookie = joinPassCookie(secure);
          ctx.setCookie(cookie.name, handoff.joinPass, cookie.attributes);
          remove(handoff.id);
          clearCookie(ctx);
          log.info({ outcome: "join_pass_handed_over" }, "sign-in handoff");
        }
        ctx.setHeader("cache-control", "no-store");
        return ctx.json({ state } satisfies HandoffStatusResponse);
      }),

      handoffRedeem: createAuthEndpoint("/handoff/redeem", { method: "POST" }, async (ctx) => {
        const value = ctx.getCookie(cookieName(ctx));
        if (!value) return refuse(ctx, 401, { error: "not_signed_in" });
        const handoff = fromCookie(ctx);
        if (!handoff) {
          clearCookie(ctx);
          return refuse(ctx, 400, { error: "handoff_expired" });
        }
        const body = handoffRedeemRequest.safeParse(ctx.body ?? {});
        const right =
          body.success &&
          handoff.userId !== null &&
          handoff.codeHash !== null &&
          sameHash(handoff.codeHash, codeHash(handoff.id, body.data.code));

        if (!right || !handoff.userId) {
          const attempts = handoff.attempts + 1;
          if (attempts >= maxCodeAttempts) {
            remove(handoff.id);
            clearCookie(ctx);
            log.info({ outcome: "rejected", reason: "attempts" }, "sign-in handoff");
            return refuse(ctx, 400, { error: "handoff_expired" });
          }
          gate.run(() =>
            db
              .update(signInHandoff)
              .set({ attempts })
              .where(eq(signInHandoff.id, handoff.id))
              .run(),
          );
          return refuse(ctx, 400, {
            error: "wrong_code",
            attemptsLeft: maxCodeAttempts - attempts,
          });
        }

        const user = await ctx.context.internalAdapter.findUserById(handoff.userId);
        remove(handoff.id);
        clearCookie(ctx);
        if (!user) return refuse(ctx, 400, { error: "handoff_expired" });
        let session;
        try {
          session = await ctx.context.internalAdapter.createSession(user.id, false, {
            confirmedAt: new Date(),
          });
        } catch (error) {
          // The session hook refuses a blocked user (feature 7 research R3).
          if ((error as { body?: { code?: unknown } }).body?.code === "account_blocked") {
            return refuse(ctx, 403, { error: "account_blocked" });
          }
          throw error;
        }
        if (!session) return refuse(ctx, 503, { error: "unavailable" });
        await setSessionCookie(ctx, { session, user });
        log.info({ outcome: "redeemed" }, "sign-in handoff");
        return ctx.json({ ok: true });
      }),
    },
  } satisfies BetterAuthPlugin;
}

/** Removes expired handoffs. Run at start (data-model.md SignInHandoff). */
export function removeExpiredHandoffs(db: Db, gate: WriteGate): void {
  gate.run(() => db.delete(signInHandoff).where(lt(signInHandoff.expiresAt, new Date())).run());
}

/** A refusal with a status. Better Auth keeps the status set with `setStatus`. */
function refuse(ctx: Endpoint, status: 400 | 401 | 403 | 503, body: Record<string, unknown>) {
  ctx.setStatus(status);
  return ctx.json(body);
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** The code is hashed with the handoff ID, so the same code in two handoffs hashes differently. */
function codeHash(handoffId: string, code: string): string {
  return sha256(`${handoffId}:${code}`);
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}
