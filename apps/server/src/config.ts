import path from "node:path";
import { z } from "zod";

/** Treats an empty variable as unset, as `.env` files often have `NAME=` lines. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const logLevels = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

/** A budget's resource ID, as the template sets it (feature 8 research R10). */
const budgetIdPattern =
  /^\/subscriptions\/[0-9a-fA-F-]{36}\/resourceGroups\/[\w.()-]{1,90}\/providers\/Microsoft\.Consumption\/budgets\/[\w.-]{1,63}$/;

const environment = z.object({
  PORT: optional(z.coerce.number().int().min(1).max(65535)),
  APP_VERSION: optional(z.string()),
  DATABASE_PATH: optional(z.string()),
  BACKUP_MODE: optional(z.enum(["azure", "none"])),
  AZURE_STORAGE_ACCOUNT: optional(z.string().regex(/^[a-z0-9]{3,24}$/)),
  AZURE_STORAGE_CONTAINER: optional(z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/)),
  AZURE_STORAGE_ENDPOINT: optional(z.url()),
  AZURE_STORAGE_ACCOUNT_KEY: optional(z.string()),
  AZURE_CLIENT_ID: optional(z.string()),
  COST_BUDGET_ID: optional(z.string().regex(budgetIdPattern)),
  APPLICATIONINSIGHTS_CONNECTION_STRING: optional(z.string()),
  OTEL_EXPORTER_OTLP_ENDPOINT: optional(z.url()),
  OTEL_SERVICE_NAME: optional(z.string()),
  LOG_LEVEL: optional(z.enum(logLevels)),
  CONTAINER_APP_REVISION: optional(z.string()),
  WEB_DIST_PATH: optional(z.string()),
  LITESTREAM_PATH: optional(z.string()),
  NODE_ENV: optional(z.string()),
  APP_URL: optional(z.url({ protocol: /^https?$/ })),
  BETTER_AUTH_SECRET: optional(z.string().min(32)),
  MICROSOFT_CLIENT_ID: optional(z.string()),
  MICROSOFT_CLIENT_SECRET: optional(z.string()),
  MICROSOFT_AUTHORITY: optional(z.url({ protocol: /^https?$/ })),
  ADMIN_EMAIL: optional(z.string()),
  MUNI_SECRETS_STAMP: optional(z.string()),
  VAPID_PUBLIC_KEY: optional(z.string()),
  VAPID_PRIVATE_KEY: optional(z.string()),
  VAPID_SUBJECT: optional(z.url({ protocol: /^(https|mailto)$/ })),
});

/** Microsoft's real authority. Any other value is for the fake Microsoft (research R12). */
export const defaultMicrosoftAuthority = "https://login.microsoftonline.com";

/** The variables sign-in needs. Without any of them, sign-in is turned off (research R11). */
const signInVariables = [
  "BETTER_AUTH_SECRET",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
] as const;

export type SignInConfig =
  | {
      mode: "configured";
      secret: string;
      microsoft: { clientId: string; clientSecret: string; authority: string };
    }
  | { mode: "not_configured"; missing: string[] };

/**
 * Web push (feature 6 contracts/deploy-command.md): both VAPID keys, or neither. Without them the
 * server runs with notifications turned off (FR-037).
 */
export type PushConfig =
  | { mode: "configured"; publicKey: string; privateKey: string; subject: string }
  | { mode: "not_configured" };

/**
 * The subject used when the app's address is not `https:`, as on a local run: push services accept
 * only `https:` and `mailto:` subjects, and never one with personal data (research R10).
 */
export const localPushSubject = "https://muniapp.no";

export type LogLevel = (typeof logLevels)[number];

export interface AzureBackupConfig {
  account: string;
  container: string;
  /** Blob service endpoint, without a trailing slash. */
  endpoint: string;
  /** Only for Azurite. In Azure the managed identity is used. */
  accountKey: string | undefined;
  clientId: string | undefined;
}

export interface Config {
  port: number;
  appVersion: string;
  /** The budget the cost is read from, or null (feature 8 research R10). */
  costBudgetId: string | null;
  databasePath: string;
  backup: { mode: "none" } | ({ mode: "azure" } & AzureBackupConfig);
  telemetry: {
    applicationInsightsConnectionString: string | undefined;
    otlpEndpoint: string | undefined;
    serviceName: string;
  };
  logLevel: LogLevel;
  revision: string | null;
  webDistPath: string;
  litestreamPath: string;
  /** The app's public origin, without a trailing slash (contracts/runtime-config.md). */
  appUrl: string;
  signIn: SignInConfig;
  /** The raw value; parsed by `AccessRules`. It is personal data: never log it. */
  access: { adminEmail: string | undefined };
  secretsStamp: string | null;
  push: PushConfig;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

const serverRoot = path.resolve(import.meta.dirname, "..");

/**
 * Reads and validates the environment (contracts/runtime-config.md).
 * The error message names the variables that are wrong, never their values.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = environment.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")} is invalid`);
    throw new ConfigError(`Invalid configuration: ${[...new Set(problems)].join(", ")}`);
  }
  const e = result.data;
  const mode = e.BACKUP_MODE ?? "none";

  let backup: Config["backup"] = { mode: "none" };
  if (mode === "azure") {
    if (!e.AZURE_STORAGE_ACCOUNT) {
      throw new ConfigError(
        "Invalid configuration: AZURE_STORAGE_ACCOUNT is required when BACKUP_MODE=azure",
      );
    }
    backup = {
      mode: "azure",
      account: e.AZURE_STORAGE_ACCOUNT,
      container: e.AZURE_STORAGE_CONTAINER ?? "litestream",
      endpoint: (
        e.AZURE_STORAGE_ENDPOINT ?? `https://${e.AZURE_STORAGE_ACCOUNT}.blob.core.windows.net`
      ).replace(/\/+$/, ""),
      accountKey: e.AZURE_STORAGE_ACCOUNT_KEY,
      clientId: e.AZURE_CLIENT_ID,
    };
  }

  const authority = (e.MICROSOFT_AUTHORITY ?? defaultMicrosoftAuthority).replace(/\/+$/, "");
  if (e.NODE_ENV === "production" && authority !== defaultMicrosoftAuthority) {
    throw new ConfigError(
      "Invalid configuration: MICROSOFT_AUTHORITY may not be changed when NODE_ENV=production",
    );
  }
  const missing = signInVariables.filter((name) => e[name] === undefined);
  const signIn: SignInConfig =
    missing.length > 0
      ? { mode: "not_configured", missing }
      : {
          mode: "configured",
          secret: e.BETTER_AUTH_SECRET!,
          microsoft: {
            clientId: e.MICROSOFT_CLIENT_ID!,
            clientSecret: e.MICROSOFT_CLIENT_SECRET!,
            authority,
          },
        };

  const appUrl = new URL(e.APP_URL ?? "http://localhost:8080").origin;

  return {
    port: e.PORT ?? 8080,
    appVersion: e.APP_VERSION ?? "dev",
    costBudgetId: e.COST_BUDGET_ID ?? null,
    databasePath: path.resolve(e.DATABASE_PATH ?? "./data/muni.db"),
    backup,
    telemetry: {
      applicationInsightsConnectionString: e.APPLICATIONINSIGHTS_CONNECTION_STRING,
      otlpEndpoint: e.OTEL_EXPORTER_OTLP_ENDPOINT,
      serviceName: e.OTEL_SERVICE_NAME ?? "muni",
    },
    logLevel: e.LOG_LEVEL ?? "info",
    revision: e.CONTAINER_APP_REVISION ?? null,
    webDistPath: path.resolve(e.WEB_DIST_PATH ?? path.join(serverRoot, "../web/dist")),
    litestreamPath: e.LITESTREAM_PATH ?? path.join(serverRoot, ".bin/litestream"),
    appUrl,
    signIn,
    access: { adminEmail: e.ADMIN_EMAIL },
    secretsStamp: e.MUNI_SECRETS_STAMP ?? null,
    push: pushConfig(e.VAPID_PUBLIC_KEY, e.VAPID_PRIVATE_KEY, e.VAPID_SUBJECT, appUrl),
  };
}

const base64url = /^[A-Za-z0-9_-]+$/;

/** Whether `value` is base64url without padding and decodes to `bytes` bytes. */
function isKey(value: string, bytes: number, first?: number): boolean {
  if (!base64url.test(value)) return false;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === bytes && (first === undefined || decoded[0] === first);
}

/**
 * Reads the VAPID variables. One key without the other, or a key that does not parse, stops the
 * server with a message that names the variable, never a value.
 */
function pushConfig(
  publicKey: string | undefined,
  privateKey: string | undefined,
  subject: string | undefined,
  appUrl: string,
): PushConfig {
  if (publicKey === undefined && privateKey === undefined) return { mode: "not_configured" };
  if (publicKey === undefined || privateKey === undefined) {
    throw new ConfigError(
      "Invalid configuration: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must both be set",
    );
  }
  // An uncompressed P-256 public key is 65 bytes starting with 4; a private key is 32 bytes.
  if (!isKey(publicKey, 65, 4)) {
    throw new ConfigError("Invalid configuration: VAPID_PUBLIC_KEY is invalid");
  }
  if (!isKey(privateKey, 32)) {
    throw new ConfigError("Invalid configuration: VAPID_PRIVATE_KEY is invalid");
  }
  const fallback = appUrl.startsWith("https:") ? appUrl : localPushSubject;
  return { mode: "configured", publicKey, privateKey, subject: subject ?? fallback };
}
