import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { microsoft as microsoftProvider } from "better-auth/social-providers";
import { eq } from "drizzle-orm";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { user as userTable } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Logger } from "../logger.js";
import { normaliseEmail, type AccessRules } from "./access-rules.js";
import { gatedDrizzleAdapter } from "./gated-adapter.js";
import { handoffLifetimeMs, handoffPlugin, sessionLifetimeSeconds } from "./handoff-plugin.js";
import { pictureFrom } from "./picture.js";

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
        lastActiveAt: { type: "date", required: false, input: false },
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
          // Only the administrator and the allowlist may create an account (research R5).
          before: async (user) => {
            const email = normaliseEmail(user.email);
            const registeredVia = rules.newAccountRoute(email);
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
              },
            };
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
          before: async (session) => {
            const confirmed = (session as { confirmedAt?: unknown }).confirmedAt instanceof Date;
            return {
              data: {
                ...session,
                ipAddress: null,
                userAgent: null,
                // An unconfirmed session lives only as long as a handoff (data-model.md Session).
                ...(confirmed ? {} : { expiresAt: new Date(Date.now() + handoffLifetimeMs) }),
              },
            };
          },
          after: markActive,
        },
        update: { after: markActive },
      },
    },
    plugins: [handoffPlugin({ db, gate, logger })],
  } satisfies BetterAuthOptions;

  return betterAuth(options);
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
