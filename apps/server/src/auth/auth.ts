import { invitationToken } from "@muni/shared";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import {
  addOAuthServerContext,
  APIError,
  createAuthMiddleware,
  getOAuthState,
} from "better-auth/api";
import { microsoft as microsoftProvider } from "better-auth/social-providers";
import { and, eq, isNull } from "drizzle-orm";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { invitation, user as userTable } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Logger } from "../logger.js";
import { findInvitation, usableBy } from "../sharing/invitations.js";
import { normaliseEmail, type AccessRules, type NewAccountRoute } from "./access-rules.js";
import { gatedDrizzleAdapter } from "./gated-adapter.js";
import { handoffLifetimeMs, handoffPlugin, sessionLifetimeSeconds } from "./handoff-plugin.js";
import { pictureFrom } from "./picture.js";
import { platformFrom } from "./platform.js";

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
 * session unconfirmed until the sign-in handoff confirms it, and accounts only for the
 * administrator and the allowlist. Returns null when sign-in is not configured (research R11).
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

  const invitationUsed = () => {
    log.info({ outcome: "rejected", reason: "invitation_used" }, "sign-in");
    return new APIError("FORBIDDEN", {
      code: "invitation_used",
      message: "The invitation has been used",
    });
  };

  /**
   * The invitation carried through this sign-in in Better Auth's server-trusted OAuth state
   * (feature 4 research R5): `usable` when it is still active and not claimed by another account,
   * `used` when the sign-in carried one that no longer works, such as a link another new person
   * claimed first.
   */
  const invitationInState = async () => {
    const state = await getOAuthState();
    const id = state?.serverContext?.invitationId;
    if (typeof id !== "string") return { kind: "none" as const };
    const found = findInvitation(db, { id }, Date.now());
    return found && usableBy(found, null) && found.row.claimedBy === null
      ? { kind: "usable" as const, row: found.row }
      : { kind: "used" as const };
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
      validateUserInfo: ({ source }) => {
        if (source.method !== "oauth") return { error: "personal_accounts_only" };
        const tid = (source.oauth?.profile as { tid?: unknown } | undefined)?.tid;
        if (tid !== personalAccountTenant) {
          log.info({ outcome: "rejected", reason: "personal_accounts_only" }, "sign-in");
          return { error: "personal_accounts_only" };
        }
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
          // Only the administrator, the allowlist and a valid invitation may create an account
          // (research R5, feature 4 research R5).
          before: async (user) => {
            const email = normaliseEmail(user.email);
            let registeredVia: NewAccountRoute | null = rules.newAccountRoute(email);
            let invitedBy: string | undefined;
            if (!registeredVia) {
              const viaInvitation = await invitationInState();
              if (viaInvitation.kind === "usable") {
                registeredVia = "invitation";
                invitedBy = viaInvitation.row.createdBy;
              }
              if (viaInvitation.kind === "used") throw invitationUsed();
            }
            if (!registeredVia) {
              log.info({ outcome: "rejected", reason: "not_invited" }, "sign-in");
              throw new APIError("FORBIDDEN", {
                code: "not_invited",
                message: "An invitation is needed",
              });
            }
            log.info({ outcome: "account_created", registeredVia }, "sign-in");
            return {
              data: {
                ...user,
                email,
                image: pictureFrom(user.image),
                emailVerified: true,
                registeredVia,
                ...(invitedBy ? { invitedBy } : {}),
              },
            };
          },
          // An account made through an invitation claims it, so one link makes at most one
          // account. When another account claimed it first, this one is removed again, and the
          // person is told the invitation has been used (feature 4 research R5).
          after: async (created) => {
            const row = created as { id: string; registeredVia?: unknown };
            if (row.registeredVia !== "invitation") return;
            const state = await getOAuthState();
            const invitationId = state?.serverContext?.invitationId;
            const claimed =
              typeof invitationId === "string" &&
              gate.run(
                () =>
                  db
                    .update(invitation)
                    .set({ claimedBy: row.id })
                    .where(
                      and(
                        eq(invitation.id, invitationId),
                        isNull(invitation.claimedBy),
                        isNull(invitation.usedAt),
                        isNull(invitation.revokedAt),
                      ),
                    )
                    .run().changes === 1,
              );
            if (claimed) return;
            gate.run(() => db.delete(userTable).where(eq(userTable.id, row.id)).run());
            throw invitationUsed();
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
      // A person with an invitation link signs in with its token in `additionalData`. When the
      // invitation can be used, its ID rides the OAuth state, where the client cannot change it.
      // The token itself is taken out, so it is never stored in the state (feature 4 research R5).
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/social") return;
        const additional = (ctx.body as { additionalData?: Record<string, unknown> } | undefined)
          ?.additionalData;
        if (!additional || !("invitation" in additional)) return;
        const token = invitationToken.safeParse(additional.invitation);
        delete additional.invitation;
        if (!token.success) return;
        const found = findInvitation(db, { token: token.data }, Date.now());
        if (found && usableBy(found, null) && found.row.claimedBy === null) {
          await addOAuthServerContext({ invitationId: found.row.id });
        }
      }),
    },
    plugins: [handoffPlugin({ db, gate, logger })],
  } satisfies BetterAuthOptions;

  return betterAuth(options);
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
