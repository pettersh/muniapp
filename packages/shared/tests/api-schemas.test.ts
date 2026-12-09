import { describe, expect, it } from "vitest";
import { healthResponse, versionResponse } from "../src/index.js";

describe("versionResponse", () => {
  it("accepts the example from the contract", () => {
    expect(versionResponse.safeParse({ version: "muniapp-2026-12-09_1432" }).success).toBe(true);
    expect(versionResponse.safeParse({ version: "dev" }).success).toBe(true);
  });

  it.each([{}, { version: "" }, { version: 1 }, null])("rejects %j", (value) => {
    expect(versionResponse.safeParse(value).success).toBe(false);
  });
});

describe("healthResponse", () => {
  const ok = {
    status: "ok",
    version: "muniapp-2026-12-09_1432",
    checks: { restored: true, writable: true, writerLease: true, replicating: true },
  };

  it("accepts the example from the contract", () => {
    expect(healthResponse.safeParse(ok).success).toBe(true);
  });

  it.each(["starting", "drained"])("accepts status %s", (status) => {
    expect(healthResponse.safeParse({ ...ok, status }).success).toBe(true);
  });

  it("rejects an unknown status", () => {
    expect(healthResponse.safeParse({ ...ok, status: "ready" }).success).toBe(false);
  });

  it("rejects a missing check", () => {
    const { replicating: _, ...checks } = ok.checks;
    expect(healthResponse.safeParse({ ...ok, checks }).success).toBe(false);
  });

  it("rejects a check that is not a boolean", () => {
    expect(
      healthResponse.safeParse({ ...ok, checks: { ...ok.checks, writable: "yes" } }).success,
    ).toBe(false);
  });

  it("rejects extra fields, so nothing leaks into the body", () => {
    expect(healthResponse.safeParse({ ...ok, error: "/data/muni.db" }).success).toBe(false);
  });
});
