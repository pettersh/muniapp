import { describe, expect, it } from "vitest";
import {
  assessHealth,
  healthLimits,
  installationHealth,
  metricNames,
  type InstallationHealth,
} from "../src/index.js";

const now = 1_765_800_000_000;
const minute = 60_000;

type Figures = Omit<InstallationHealth, "assessment">;

const figures = (changes: Partial<Figures> = {}): Figures => ({
  release: "muniapp-2026-12-16_1200",
  startedAt: now - 3 * 60 * minute,
  databaseBytes: 3_400_000,
  backup: { state: "on", lastCopyAt: now - 2 * minute, lagSeconds: 0, lastErrorAt: null },
  reminders: { lastCheckAt: now - 30_000, late: 0, missed: 0 },
  errors: { server: 0, client: 0, pushFailed: 0, countedSince: now - 3 * 60 * minute },
  liveConnections: 2,
  cost: {
    state: "ok",
    spent: 41,
    forecast: 78,
    budget: 100,
    currency: "NOK",
    readAt: now - 3 * 60 * minute,
  },
  ...changes,
});

const warnings = (changes: Partial<Figures> = {}) => assessHealth(figures(changes), now).warnings;

describe("assessHealth (contracts/health-api.md)", () => {
  it("has no warnings for a healthy installation", () => {
    expect(warnings()).toEqual([]);
  });

  it("warns that backups are behind above the lag limit, not at it", () => {
    const lag = (lagSeconds: number) => ({
      backup: { state: "on" as const, lastCopyAt: null, lagSeconds, lastErrorAt: null },
    });
    expect(warnings(lag(healthLimits.backupLagSeconds))).toEqual([]);
    expect(warnings(lag(healthLimits.backupLagSeconds + 1))).toEqual(["backup_behind"]);
  });

  it("does not judge backups that are turned off", () => {
    expect(
      warnings({
        backup: { state: "off", lastCopyAt: null, lagSeconds: 5000, lastErrorAt: now },
      }),
    ).toEqual([]);
  });

  it("warns about a replication error in the last 15 minutes only", () => {
    const error = (ago: number) => ({
      backup: { state: "on" as const, lastCopyAt: null, lagSeconds: 0, lastErrorAt: now - ago },
    });
    expect(warnings(error(15 * minute))).toEqual(["backup_error"]);
    expect(warnings(error(15 * minute + 1))).toEqual([]);
  });

  it("warns that reminders are not checked when the last run is older than 10 minutes", () => {
    const check = (ago: number) => ({ reminders: { lastCheckAt: now - ago, late: 0, missed: 0 } });
    expect(warnings(check(10 * minute))).toEqual([]);
    expect(warnings(check(10 * minute + 1))).toEqual(["reminders_stopped"]);
  });

  it("warns when no reminder check ever ran, but not in the instance's first 10 minutes", () => {
    const never = { lastCheckAt: null, late: 0, missed: 0 };
    expect(warnings({ reminders: never })).toEqual(["reminders_stopped"]);
    expect(warnings({ reminders: never, startedAt: now - 10 * minute })).toEqual([]);
    expect(warnings({ reminders: never, startedAt: now - 10 * minute - 1 })).toEqual([
      "reminders_stopped",
    ]);
  });

  it("warns about one late or one missed reminder", () => {
    const base = { lastCheckAt: now, late: 0, missed: 0 };
    expect(warnings({ reminders: { ...base, late: 1 } })).toEqual(["reminders_late"]);
    expect(warnings({ reminders: { ...base, missed: 1 } })).toEqual(["reminders_late"]);
  });

  it("warns about server errors from 10 in 24 hours, not below", () => {
    const server = (n: number) => ({
      errors: { server: n, client: 0, pushFailed: 0, countedSince: null },
    });
    expect(warnings(server(9))).toEqual([]);
    expect(warnings(server(10))).toEqual(["server_errors"]);
  });

  it("warns about app errors from 20 in 24 hours, not below", () => {
    const client = (n: number) => ({
      errors: { server: 0, client: n, pushFailed: 0, countedSince: null },
    });
    expect(warnings(client(19))).toEqual([]);
    expect(warnings(client(20))).toEqual(["client_errors"]);
  });

  it("warns about the cost from 80% of the budget, spent or forecast", () => {
    const cost = (spent: number, forecast: number | null) => ({
      cost: { state: "ok" as const, spent, forecast, budget: 100, currency: "NOK", readAt: now },
    });
    expect(warnings(cost(79, 79))).toEqual([]);
    expect(warnings(cost(80, null))).toEqual(["cost_near_budget"]);
    expect(warnings(cost(10, 80))).toEqual(["cost_near_budget"]);
    expect(warnings(cost(99, 99))).toEqual(["cost_near_budget"]);
  });

  it("warns that the cost is over the budget from 100%, and not also as near", () => {
    const cost = (spent: number, forecast: number | null) => ({
      cost: { state: "ok" as const, spent, forecast, budget: 100, currency: "NOK", readAt: now },
    });
    expect(warnings(cost(100, null))).toEqual(["cost_over_budget"]);
    expect(warnings(cost(40, 120))).toEqual(["cost_over_budget"]);
  });

  it("gives no cost warning without a reading", () => {
    expect(warnings({ cost: { state: "unavailable", readAt: null } })).toEqual([]);
    expect(warnings({ cost: { state: "not_configured" } })).toEqual([]);
  });

  it("lists several warnings in a fixed order", () => {
    expect(
      warnings({
        backup: { state: "on", lastCopyAt: null, lagSeconds: 2000, lastErrorAt: null },
        errors: { server: 12, client: 0, pushFailed: 0, countedSince: null },
      }),
    ).toEqual(["backup_behind", "server_errors"]);
  });
});

describe("installationHealth", () => {
  const ok = { ...figures(), assessment: { warnings: [] } };

  it("accepts an installation with a cost reading", () => {
    expect(installationHealth.safeParse(ok).success).toBe(true);
  });

  it("accepts a reading without a forecast, an unavailable cost and no cost", () => {
    const noForecast = { ...ok, cost: { ...figures().cost, forecast: null } };
    expect(installationHealth.safeParse(noForecast).success).toBe(true);
    const unavailable = { ...ok, cost: { state: "unavailable", readAt: now } };
    expect(installationHealth.safeParse(unavailable).success).toBe(true);
    const never = { ...ok, cost: { state: "unavailable", readAt: null } };
    expect(installationHealth.safeParse(never).success).toBe(true);
    const off = { ...ok, cost: { state: "not_configured" } };
    expect(installationHealth.safeParse(off).success).toBe(true);
  });

  it("refuses extra fields, so a name or an ID cannot slip in (FR-027)", () => {
    expect(installationHealth.safeParse({ ...ok, email: "ola@example.com" }).success).toBe(false);
    expect(
      installationHealth.safeParse({ ...ok, cost: { state: "not_configured", subscription: "x" } })
        .success,
    ).toBe(false);
    expect(
      installationHealth.safeParse({
        ...ok,
        errors: { ...ok.errors, userId: "x" },
      }).success,
    ).toBe(false);
  });
});

describe("metricNames", () => {
  it("names nine measurements, all with the muni prefix", () => {
    const names = Object.values(metricNames);
    expect(names).toHaveLength(9);
    for (const name of names) expect(name.startsWith("muni.")).toBe(true);
  });
});
