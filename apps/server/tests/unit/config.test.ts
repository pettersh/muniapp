import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../../src/config.js";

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
