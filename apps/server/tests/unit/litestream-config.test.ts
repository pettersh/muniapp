import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  configTemplatePath,
  LITESTREAM_METRICS_PORT,
  renderConfig,
} from "../../src/storage/litestream.js";

const template = fs.readFileSync(configTemplatePath, "utf8");
const values = {
  DATABASE_PATH: "/data/muni.db",
  AZURE_STORAGE_ACCOUNT: "stprodx7k2m9qa",
  AZURE_STORAGE_CONTAINER: "litestream",
  AZURE_STORAGE_ENDPOINT: "https://stprodx7k2m9qa.blob.core.windows.net",
  REPLICA_PATH: "db",
};

describe("litestream.yml.template", () => {
  it("leaves out the account key in Azure, where the managed identity is used", () => {
    const config = renderConfig(template, values);
    expect(config).not.toContain("account-key");
    expect(config).not.toContain("${");
    expect(config).toContain("path: /data/muni.db");
    expect(config).toContain("type: abs");
    expect(config).toContain("account-name: stprodx7k2m9qa");
    expect(config).toContain("bucket: litestream");
  });

  it("includes the account key for Azurite", () => {
    const config = renderConfig(template, { ...values, AZURE_STORAGE_ACCOUNT_KEY: "a2V5" });
    expect(config).toContain("account-key: a2V5");
  });

  it("keeps 30 days of history (research R4)", () => {
    const config = renderConfig(template, values);
    expect(config).toMatch(/snapshot:\n\s+interval: 24h\n\s+retention: 720h/);
  });

  it("keeps copies for 30 days, in the template and in restore.sh (feature 8 FR-031)", () => {
    const restore = fs.readFileSync(
      new URL("../../../../infra/restore.sh", import.meta.url),
      "utf8",
    );
    for (const text of [template, restore]) {
      expect(text).toMatch(/snapshot:\n\s+interval: 24h\n\s+retention: 720h/);
    }
  });

  it("serves Litestream's metrics on the loopback address only (feature 8 research R7)", () => {
    const config = renderConfig(template, {
      ...values,
      LITESTREAM_METRICS_PORT: LITESTREAM_METRICS_PORT,
    });
    expect(config).toMatch(/^addr: 127\.0\.0\.1:9091$/m);
    // Never on every interface, and never on a port that can be reached from outside.
    expect(config).not.toMatch(/addr: (0\.0\.0\.0|:|\[::\])/);
    expect(LITESTREAM_METRICS_PORT).toBe("9091");
  });
});
