import path from "node:path";
import { z } from "zod";

/** Treats an empty variable as unset, as `.env` files often have `NAME=` lines. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

const logLevels = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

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
  APPLICATIONINSIGHTS_CONNECTION_STRING: optional(z.string()),
  OTEL_EXPORTER_OTLP_ENDPOINT: optional(z.url()),
  OTEL_SERVICE_NAME: optional(z.string()),
  LOG_LEVEL: optional(z.enum(logLevels)),
  CONTAINER_APP_REVISION: optional(z.string()),
  WEB_DIST_PATH: optional(z.string()),
  LITESTREAM_PATH: optional(z.string()),
});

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

  return {
    port: e.PORT ?? 8080,
    appVersion: e.APP_VERSION ?? "dev",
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
  };
}
