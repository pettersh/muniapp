import { invitationToken } from "@muni/shared";
import { betterAuth, type BetterAuthOptions, type GenericEndpointContext } from "better-auth";
import {
  addOAuthServerContext,
  APIError,
  createAuthMiddleware,
  getOAuthState,
} from "better-auth/api";
import { microsoft as microsoftProvider } from "better-auth/social-providers";
import { eq } from "drizzle-orm";
import { JoinPasses, joinPassCookie, joinProvider, passFor } from "../access/join-pass.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { signInHandoff, user as userTable } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Logger } from "../logger.js";
import { findMuniInvitation } from "../join/muni-invitations.js";
import { withdrawOpenRequestByFingerprint } from "../join/requests.js";
import { findInvitation, usableBy } from "../sharing/invitations.js";
import { normaliseEmail, type AccessRules } from "./access-rules.js";
import { gatedDrizzleAdapter } from "./gated-adapter.js";
import {
  handoffById,
  handoffCookieName,
  handoffForCookie,
  handoffLifetimeMs,
  handoffPlugin,
  sessionLifetimeSeconds,
} from "./handoff-plugin.js";
import { joinPlugin } from "./join-plugin.js";
import { pictureFrom } from "./picture.js";
import { platformFrom } from "./platform.js";
import { signInScope } from "./sign-in-scope.js";

/** Microsoft's fixed tenant for personal accounts (research R2). */
export const personalAccountTenant = "9188040d-6c67-4c5b-b112-36a304b66dad";

/**
 * The header the app sets from `x-forwarded-for` before Better Auth sees a request, holding the
 * address the Container Apps ingress added (research R17). Any value the client sends is replaced.
 */
export const clientIpHeader = "x-muni-client-ip";

/**
 * Better Auth's endpoints that Muni does not use and that would let a user change what Muni keeps
 * control of: the display name without its rule (`/update-user`), the email address, account links
 * and Microsoft's tokens. They answer 404.
 */
const disabledPaths = [
  "/update-user",
  "/change-email",
  "/delete-user",
  "/link-social",
  "/unlink-account",
  "/account-info",
  "/refresh-token",
  "/get-access-token",
];

export interface AuthDependencies {
  config: Config;
  db: Db;
  gate: WriteGate;
  logger: Logger;
  rules: AccessRules;
}

export type Auth = NonNullable<ReturnType<typeof createAuth>>;

/**
 * The Better Auth instance (research R1–R8, R17): Microsoft personal accounts only, name, email
 * and the user's own picture (ADR-025), no tokens stored, sessions 90 days from last use, every new
 * session unconfirmed until the sign-in handoff confirms it, and accounts here only for the
 * administrator and the allowlist: everyone else is refused with a join pass (feature 7b). Returns null when sign-in is not configured (research R11).
 */
export function createAuth({ config, db, gate, logger, rules }: AuthDependencies) {
  if (config.signIn.mode !== "configured") return null;
  const { secret, microsoft } = config.signIn;
  const log = logger.child({ component: "auth" });

  const markActive = async (row: { userId?: unknown } | null) => {
    if (!row || typeof row.userId !== "string") return;
    const userId = row.userId;
    gate.run(() =>
      db.update(userTable).set({ lastActiveAt: new Date() }).where(eq(userTable.id, userId)).run(),
    );
  };

  // Microsoft gives the name and email address in the ID token. `User.Read` lets Better Auth fetch
  // the 96 px picture from Microsoft Graph with the access token during the callback; the token is
  // not kept (feature 3b research R3, ADR-025).
  const microsoftOptions = {
    clientId: microsoft.clientId,
    clientSecret: microsoft.clientSecret,
    tenantId: "consumers",
    authority: microsoft.authority,
    disableDefaultScope: true,
    scope: ["openid", "profile", "email", "User.Read"],
    overrideUserInfoOnSignIn: true,
    mapProfileToUser: (profile: { name?: unknown; email?: unknown }) => ({
      name: displayNameFrom(profile.name, profile.email),
      emailVerified: true,
    }),
  };
  const withPicture = microsoftProvider({
    ...microsoftOptions,
    disableProfilePhoto: false,
    profilePhotoSize: 96,
  });
  const withoutPicture = microsoftProvider({ ...microsoftOptions, disableProfilePhoto: true });

  const passes = new JoinPasses(secret);

  /**
   * Refuses a person who has no account and may not get one by the allowlist: sets their join pass,
   * and throws `join_needed`, which sends them to `/join` (feature 7b research R1 to R4). No user,
   * account or session row is written (FR-001). The pass holds the list invitation or invitation to
   * Muni that this sign-in carried in Better Auth's server-trusted OAuth state, when it was usable.
   * Nothing here logs a name, an address, a subject or the pass.
   */
  const refuseForJoin = async (name: string, email: string): Promise<APIError> => {
    const { subject, endpoint } = signInScope();
    if (subject && endpoint) {
      const now = Date.now();
      const state = await getOAuthState();
      const listInvitation = state?.serverContext?.invitationId;
      const muniInvitation = state?.serverContext?.muniInvitationId;
      const invitationId =
        typeof listInvitation === "string" && usableListInvitation(listInvitation, now)
          ? listInvitation
          : null;
      const muniInvitationId =
        typeof muniInvitation === "string" &&
        findMuniInvitation(db, { id: muniInvitation }, rules, now)?.state === "active"
          ? muniInvitation
          : null;
      const secure = endpoint.context.authCookies.sessionToken.attributes.secure ?? false;
      const handoff = handoffIdOf(state?.callbackURL)
        ? handoffById(db, handoffIdOf(state?.callbackURL)!, now)
        : undefined;
      // The callback landed in the cookie store that started the sign-in when it carries that
      // handoff's cookie (research R4). The pass is then the browser's own.
      const own =
        handoff !== undefined &&
        handoffForCookie(db, endpoint.getCookie(handoffCookieName(secure)), now)?.id === handoff.id;
      const fields = { subject, name, email, invitationId, muniInvitationId };
      const cookie = joinPassCookie(secure);
      endpoint.setCookie(
        cookie.name,
        passes.sign(passFor({ ...fields, own }, now)),
        cookie.attributes,
      );
      if (handoff && own) {
        gate.run(() => db.delete(signInHandoff).where(eq(signInHandoff.id, handoff.id)).run());
        endpoint.setCookie(handoffCookieName(secure), "", {
          httpOnly: true,
          secure,
          sameSite: "lax",
          path: "/api/auth",
          maxAge: 0,
        });
      } else if (handoff) {
        // Another cookie store, such as the iPhone Safari sheet: the app that started the sign-in
        // gets its own pass through the handoff's status (research R3).
        const joinPass = passes.sign(passFor({ ...fields, own: true }, now));
        gate.run(() =>
          db.update(signInHandoff).set({ joinPass }).where(eq(signInHandoff.id, handoff.id)).run(),
        );
      }
    }
    log.info({ outcome: "rejected", reason: "join_needed" }, "sign-in");
    return new APIError("FORBIDDEN", {
      code: "join_needed",
      message: "Muni is by invitation only",
    });
  };

  /** Whether a list invitation can still be asked from by a person without an account. */
  const usableListInvitation = (id: string, now: number) => {
    const found = findInvitation(db, { id }, now);
    return found !== undefined && usableBy(found, null) && found.row.claimedBy === null;
  };

  const options = {
    appName: "Muni",
    baseURL: config.appUrl,
    basePath: "/api/auth",
    secret,
    database: gatedDrizzleAdapter(db, gate),
    telemetry: { enabled: false },
    // Better Auth's own log lines may carry errors with personal data in their arguments. Only the
    // message is kept (OB-02).
    logger: {
      level: "warn",
      log: (level, message) => {
        const pinoLevel = level === "debug" ? "debug" : level === "info" ? "info" : level;
        log[pinoLevel]({}, String(message).split("\n")[0]);
      },
    },
    disabledPaths,
    onAPIError: { errorURL: `${config.appUrl}/sign-in` },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: [clientIpHeader] },
    },
    rateLimit: { enabled: true, storage: "memory", window: 10, max: 100 },
    socialProviders: {
      microsoft: {
        ...microsoftOptions,
        disableProfilePhoto: false,
        profilePhotoSize: 96,
        // Better Auth's call to Graph throws when Graph cannot be reached. Sign-in then goes on
        // without the picture, and the user sees initials (feature 3b FR-019).
        getUserInfo: async (token) => {
          try {
            return await withPicture.getUserInfo(token);
          } catch {
            log.warn({ outcome: "picture_unavailable" }, "sign-in");
            return withoutPicture.getUserInfo(token);
          }
        },
      },
    },
    user: {
      additionalFields: {
        language: { type: "string", required: false, input: false },
        registeredVia: { type: "string", required: false, input: false },
        invitedBy: { type: "string", required: false, input: false },
        lastActiveAt: { type: "date", required: false, input: false },
        // Set by the administrator (feature 7): `getSession` returns it so the actor middleware can
        // refuse a blocked user, and a client can never set it (research R3).
        blockedAt: { type: "date", required: false, input: false },
      },
      // Defence in depth for `tenantId: "consumers"`: only personal Microsoft accounts (research R2).
      // Runs when a user is created, signs in, and when an account is linked.
      // It also hands the Microsoft subject (`oid`, Better Auth's account ID) and the callback's
      // endpoint context to the create hook below through the sign-in scope: Better Auth removes
      // the ID from the user data before that hook runs (feature 7b research R2).
      validateUserInfo: ({ source }, ctx) => {
        if (source.method !== "oauth") return { error: "personal_accounts_only" };
        const profile = source.oauth?.profile as { tid?: unknown; oid?: unknown } | undefined;
        if (profile?.tid !== personalAccountTenant) {
          log.info({ outcome: "rejected", reason: "personal_accounts_only" }, "sign-in");
          return { error: "personal_accounts_only" };
        }
        const scope = signInScope();
        if (typeof profile.oid === "string" && profile.oid !== "") scope.subject = profile.oid;
        scope.endpoint = ctx as GenericEndpointContext;
        return undefined;
      },
    },
    session: {
      expiresIn: sessionLifetimeSeconds,
      updateAge: 24 * 60 * 60,
      cookieCache: { enabled: false },
      additionalFields: {
        confirmedAt: { type: "date", required: false, input: false },
        platform: { type: "string", required: false, input: false },
      },
    },
    account: {
      // The handoff's confirmation replaces the state cookie, which is missing when the callback
      // lands in the iPhone Safari sheet (research R3). The state itself is still checked.
      skipStateCookieCheck: true,
      accountLinking: { enabled: true, trustedProviders: ["microsoft"] },
    },
    databaseHooks: {
      user: {
        create: {
          // Only the administrator and the allowlist may create an account here. Everyone else is
          // refused with `join_needed` and gets a join pass (feature 7b research R2). The other
          // ways in, an approved request and the administrator's invitation to Muni, write the
          // account themselves (contracts/access-layer.md "Who creates an account").
          before: async (user) => {
            const email = normaliseEmail(user.email);
            const registeredVia = rules.newAccountRoute(email);
            if (!registeredVia) throw await refuseForJoin(user.name, email);
            log.info({ outcome: "account_created", registeredVia }, "sign-in");
            return {
              data: {
                ...user,
                email,
                image: pictureFrom(user.image),
                emailVerified: true,
                registeredVia,
              },
            };
          },
          // A person with an open request who gets an account another way, such as an address
          // added to the allowlist, has the request withdrawn (spec edge case 3).
          after: async () => {
            const { subject } = signInScope();
            if (!subject) return;
            const fingerprint = passes.fingerprintOf(joinProvider, subject);
            gate.run(() => withdrawOpenRequestByFingerprint(db, fingerprint, Date.now()));
          },
        },
        update: {
          // Keep the name the user chose during sign-in (research R7). The picture follows
          // Microsoft's at each sign-in, and is null when there is none or it could not be fetched;
          // nothing else changes it (feature 3b research R3, ADR-025).
          before: async (data, ctx) => {
            const changes = data as Record<string, unknown>;
            if (ctx?.path?.startsWith("/callback")) {
              delete changes.name;
              changes.image = pictureFrom(changes.image);
            } else {
              delete changes.image;
            }
            if (typeof changes.email === "string") changes.email = normaliseEmail(changes.email);
            return { data: changes };
          },
        },
      },
      account: {
        // Microsoft's tokens are never stored (research R7, AC-01).
        create: { before: async (account) => ({ data: { ...account, ...noTokens } }) },
        update: { before: async (account) => ({ data: { ...account, ...noTokens } }) },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            // A blocked user cannot get a session, by any way in, unless they are the
            // administrator (feature 7 research R3, AC-11).
            const who = db
              .select({ email: userTable.email, blockedAt: userTable.blockedAt })
              .from(userTable)
              .where(eq(userTable.id, (session as { userId: string }).userId))
              .get();
            if (who?.blockedAt && !rules.isAdmin(who.email)) {
              log.info({ outcome: "rejected", reason: "account_blocked" }, "sign-in");
              throw new APIError("FORBIDDEN", {
                code: "account_blocked",
                message: "The account is blocked",
              });
            }
            const confirmed = (session as { confirmedAt?: unknown }).confirmedAt instanceof Date;
            return {
              data: {
                ...session,
                ipAddress: null,
                userAgent: null,
                platform: platformFrom(requestHeaders(ctx)),
                // An unconfirmed session lives only as long as a handoff (data-model.md Session).
                ...(confirmed ? {} : { expiresAt: new Date(Date.now() + handoffLifetimeMs) }),
              },
            };
          },
          after: markActive,
        },
        update: {
          // The refresh happens inside `getSession`, which may run without a request context. Then
          // the platform stays as the session was created with (feature 7 research R10).
          before: async (data, ctx) => {
            const headers = requestHeaders(ctx);
            if (!headers) return { data };
            return { data: { ...data, platform: platformFrom(headers) } };
          },
          after: markActive,
        },
      },
    },
    hooks: {
      // A person with an invitation link signs in with its token in `additionalData`: a list
      // invitation (feature 4) or an invitation to Muni (feature 7b). When the invitation can be
      // used, its ID rides the OAuth state, where the client cannot change it. The token itself
      // is taken out, so it is never stored in the state (feature 4 research R5).
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/social") return;
        const additional = (ctx.body as { additionalData?: Record<string, unknown> } | undefined)
          ?.additionalData;
        if (!additional) return;
        const now = Date.now();
        const trusted: Record<string, string> = {};
        if ("invitation" in additional) {
          const token = invitationToken.safeParse(additional.invitation);
          delete additional.invitation;
          if (token.success) {
            const found = findInvitation(db, { token: token.data }, now);
            if (found && usableBy(found, null) && found.row.claimedBy === null) {
              trusted.invitationId = found.row.id;
            }
          }
        }
        if ("muniInvitation" in additional) {
          const token = invitationToken.safeParse(additional.muniInvitation);
          delete additional.muniInvitation;
          if (token.success) {
            const found = findMuniInvitation(db, { token: token.data }, rules, now);
            if (found?.state === "active") trusted.muniInvitationId = found.row.id;
          }
        }
        if (Object.keys(trusted).length > 0) await addOAuthServerContext(trusted);
      }),
    },
    plugins: [handoffPlugin({ db, gate, logger }), joinPlugin({ db, gate, logger, rules, passes })],
  } satisfies BetterAuthOptions;

  return betterAuth(options);
}

/** The handoff's ID from the callback URL of a sign-in (`/api/auth/handoff/complete?h=…`). */
function handoffIdOf(callbackURL: string | undefined): string | null {
  if (!callbackURL) return null;
  try {
    return new URL(callbackURL, "http://muni.invalid").searchParams.get("h");
  } catch {
    return null;
  }
}

/** The request's headers from a Better Auth hook's context, when it has one. */
function requestHeaders(ctx: unknown): Headers | null {
  const context = ctx as { headers?: unknown; request?: { headers?: unknown } } | null | undefined;
  const headers = context?.headers ?? context?.request?.headers;
  return headers instanceof Headers ? headers : null;
}

const noTokens = { accessToken: null, refreshToken: null, idToken: null };

/**
 * The display name for a new account: Microsoft's name, or the part of the email address before
 * `@`, cut to 50 characters (research R2, FR-019).
 */
export function displayNameFrom(name: unknown, email: unknown): string {
  const fromName = typeof name === "string" ? name.trim() : "";
  const fromEmail = typeof email === "string" ? (email.split("@")[0] ?? "").trim() : "";
  const chosen = fromName || fromEmail || "Muni";
  return [...chosen].slice(0, 50).join("").trim();
}
