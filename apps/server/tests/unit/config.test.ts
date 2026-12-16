import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { ConfigError, loadConfig, localPushSubject } from "../../src/config.js";

describe("loadConfig", () => {
  it("applies the defaults", () => {
    const config = loadConfig({});
    expect(config.port).toBe(8080);
    expect(config.appVersion).toBe("dev");
    expect(config.databasePath).toBe(path.resolve("./data/muni.db"));
    expect(config.backup).toEqual({ mode: "none" });
    expect(config.logLevel).toBe("info");
    expect(config.telemetry.serviceName).toBe("muni");
    expect(config.revision).toBeNull();
  });

  it("treats empty variables as unset", () => {
    const config = loadConfig({ APP_VERSION: "", PORT: "", BACKUP_MODE: "" });
    expect(config.appVersion).toBe("dev");
    expect(config.port).toBe(8080);
    expect(config.backup.mode).toBe("none");
  });

  it("reads the Azure backup settings", () => {
    const config = loadConfig({
      BACKUP_MODE: "azure",
      AZURE_STORAGE_ACCOUNT: "stprodx7k2m9qa",
      AZURE_CLIENT_ID: "11111111-1111-1111-1111-111111111111",
    });
    expect(config.backup).toEqual({
      mode: "azure",
      account: "stprodx7k2m9qa",
      container: "litestream",
      endpoint: "https://stprodx7k2m9qa.blob.core.windows.net",
      accountKey: undefined,
      clientId: "11111111-1111-1111-1111-111111111111",
    });
  });

  it("uses an endpoint override for Azurite, without a trailing slash", () => {
    const config = loadConfig({
      BACKUP_MODE: "azure",
      AZURE_STORAGE_ACCOUNT: "devstoreaccount1",
      AZURE_STORAGE_ENDPOINT: "http://127.0.0.1:10000/devstoreaccount1/",
    });
    expect(config.backup.mode === "azure" && config.backup.endpoint).toBe(
      "http://127.0.0.1:10000/devstoreaccount1",
    );
  });

  it("requires AZURE_STORAGE_ACCOUNT when BACKUP_MODE=azure", () => {
    expect(() => loadConfig({ BACKUP_MODE: "azure" })).toThrow(/AZURE_STORAGE_ACCOUNT/);
  });

  it.each([
    ["PORT", "eighty"],
    ["PORT", "70000"],
    ["BACKUP_MODE", "s3"],
    ["LOG_LEVEL", "verbose"],
    ["AZURE_STORAGE_ENDPOINT", "not a url"],
    ["APP_URL", "not a url"],
    ["APP_URL", "ftp://muniapp.no"],
    ["BETTER_AUTH_SECRET", "too-short-secret-value"],
    ["MICROSOFT_AUTHORITY", "nowhere"],
  ])("rejects %s=%s and names the variable without its value", (name, value) => {
    let error: unknown;
    try {
      loadConfig({ [name]: value });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain(name);
    expect((error as Error).message).not.toContain(value);
  });
});

const secret = "s3cr3t-value-that-is-long-enough-0123456789";
const signInEnv = {
  BETTER_AUTH_SECRET: secret,
  MICROSOFT_CLIENT_ID: "client-id-value",
  MICROSOFT_CLIENT_SECRET: "client-secret-value",
};

describe("sign-in configuration (contracts/runtime-config.md)", () => {
  it("defaults APP_URL to localhost, and keeps only the origin", () => {
    expect(loadConfig({}).appUrl).toBe("http://localhost:8080");
    expect(loadConfig({ APP_URL: "https://muniapp.no/" }).appUrl).toBe("https://muniapp.no");
  });

  it("turns sign-in off and names the missing variables when any is missing", () => {
    expect(loadConfig({}).signIn).toEqual({
      mode: "not_configured",
      missing: ["BETTER_AUTH_SECRET", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"],
    });
    expect(loadConfig({ ...signInEnv, MICROSOFT_CLIENT_SECRET: "" }).signIn).toEqual({
      mode: "not_configured",
      missing: ["MICROSOFT_CLIENT_SECRET"],
    });
  });

  it("is configured with all three, with Microsoft's authority by default", () => {
    expect(loadConfig(signInEnv).signIn).toEqual({
      mode: "configured",
      secret,
      microsoft: {
        clientId: "client-id-value",
        clientSecret: "client-secret-value",
        authority: "https://login.microsoftonline.com",
      },
    });
  });

  it("accepts another authority outside production, for the fake Microsoft", () => {
    const config = loadConfig({ ...signInEnv, MICROSOFT_AUTHORITY: "http://localhost:8090/" });
    expect(config.signIn.mode === "configured" && config.signIn.microsoft.authority).toBe(
      "http://localhost:8090",
    );
  });

  it("refuses another authority in production, without naming its value", () => {
    expect(() =>
      loadConfig({
        ...signInEnv,
        NODE_ENV: "production",
        MICROSOFT_AUTHORITY: "http://fake.example",
      }),
    ).toThrow(/^(?!.*fake\.example).*MICROSOFT_AUTHORITY/);
    expect(() =>
      loadConfig({
        ...signInEnv,
        NODE_ENV: "production",
        MICROSOFT_AUTHORITY: "https://login.microsoftonline.com",
      }),
    ).not.toThrow();
  });

  it("keeps the administrator's address and the stamp", () => {
    const config = loadConfig({
      ADMIN_EMAIL: "admin@example.com",
      MUNI_SECRETS_STAMP: "abc",
    });
    expect(config.access).toEqual({ adminEmail: "admin@example.com" });
    expect(config.secretsStamp).toBe("abc");
  });

  it("ignores ALLOWED_EMAILS, which feature 4 replaced with the admin page (ADR-024)", () => {
    const config = loadConfig({
      ADMIN_EMAIL: "admin@example.com",
      ALLOWED_EMAILS: "a@example.com",
    });
    expect(config.access).toEqual({ adminEmail: "admin@example.com" });
  });
});

describe("push configuration (feature 6 contracts/deploy-command.md)", () => {
  // Made at run time, so the secret scan never finds a key in the repo.
  const keys = generateVAPIDKeys();

  it("turns push off without either key", () => {
    expect(loadConfig({}).push).toEqual({ mode: "not_configured" });
    expect(loadConfig({ VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "" }).push).toEqual({
      mode: "not_configured",
    });
  });

  it("is configured with both keys, the subject defaulting to an https: APP_URL", () => {
    const config = loadConfig({
      APP_URL: "https://muni.example.com/",
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
    });
    expect(config.push).toEqual({
      mode: "configured",
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      subject: "https://muni.example.com",
    });
  });

  it("uses the project's address as subject when APP_URL is not https:, as on a local run", () => {
    const config = loadConfig({
      VAPID_PUBLIC_KEY: keys.publicKey,
      VAPID_PRIVATE_KEY: keys.privateKey,
    });
    expect(config.push).toMatchObject({ subject: localPushSubject });
  });

  it("takes VAPID_SUBJECT, which must be mailto: or https:", () => {
    const base = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey };
    expect(loadConfig({ ...base, VAPID_SUBJECT: "mailto:ops@example.com" }).push).toMatchObject({
      subject: "mailto:ops@example.com",
    });
    expect(() => loadConfig({ ...base, VAPID_SUBJECT: "http://example.com" })).toThrow(
      "VAPID_SUBJECT is invalid",
    );
  });

  it.each([
    ["only the public key", { VAPID_PUBLIC_KEY: keys.publicKey }],
    ["only the private key", { VAPID_PRIVATE_KEY: keys.privateKey }],
  ])("refuses %s, naming both variables and no value", (_, env) => {
    expect(() => loadConfig(env)).toThrow(
      new ConfigError(
        "Invalid configuration: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must both be set",
      ),
    );
  });

  it.each([
    [
      "a public key of the wrong length",
      "VAPID_PUBLIC_KEY",
      { publicKey: keys.publicKey.slice(4) },
    ],
    ["a public key with padding", "VAPID_PUBLIC_KEY", { publicKey: `${keys.publicKey}=` }],
    ["a private key of the wrong length", "VAPID_PRIVATE_KEY", { privateKey: "abc" }],
    [
      "the keys swapped",
      "VAPID_PUBLIC_KEY",
      { publicKey: keys.privateKey, privateKey: keys.publicKey },
    ],
  ] as [string, string, { publicKey?: string; privateKey?: string }][])(
    "refuses %s, naming the variable and never the value",
    (_, name, swap) => {
      const env = {
        VAPID_PUBLIC_KEY: swap.publicKey ?? keys.publicKey,
        VAPID_PRIVATE_KEY: swap.privateKey ?? keys.privateKey,
      };
      let message = "";
      try {
        loadConfig(env);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toBe(`Invalid configuration: ${name} is invalid`);
      expect(message).not.toContain(keys.privateKey);
      expect(message).not.toContain(keys.publicKey);
    },
  );
});

describe("COST_BUDGET_ID (feature 8 research R10)", () => {
  const id =
    "/subscriptions/00000000-0000-4000-8000-000000000000/resourceGroups/rg-muni/providers/Microsoft.Consumption/budgets/budget-muni-prod";

  it("is accepted unset, empty or as a budget resource ID", () => {
    expect(loadConfig({}).costBudgetId).toBeNull();
    expect(loadConfig({ COST_BUDGET_ID: "" }).costBudgetId).toBeNull();
    expect(loadConfig({ COST_BUDGET_ID: id }).costBudgetId).toBe(id);
  });

  it("stops the server for a wrong value, naming the variable and never the value", () => {
    const wrong = "/subscriptions/not-an-id/secret-value";
    let message = "";
    try {
      loadConfig({ COST_BUDGET_ID: wrong });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe("Invalid configuration: COST_BUDGET_ID is invalid");
    expect(message).not.toContain("secret-value");
  });
});
