import { metricNames } from "@muni/shared";
import { describe, expect, it, vi } from "vitest";
import { HealthCounters } from "../../src/health/counters.js";
import { PushSender } from "../../src/push/send.js";
import { ReminderSender } from "../../src/reminders/sender.js";
import { ReplicationWatch } from "../../src/storage/replication-watch.js";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { useMetricReader } from "../support/metrics.js";
import { admin, signedIn } from "../support/sync.js";

// The alert test route (feature 8 US5, research R12): the server records what a rule watches, as
// if the problem happened.

const fake = useFakeMicrosoft();
const reader = useMetricReader();

function sum(metric: { dataPoints: Array<{ value: unknown }> } | undefined): number {
  return (metric?.dataPoints ?? []).reduce((total, point) => total + Number(point.value), 0);
}

describe("POST /api/admin/alert-test", () => {
  it("makes the replication watch report a lag for 20 minutes", async () => {
    const watch = new ReplicationWatch();
    const t = createTestApp(fake(), { alertTargets: { watch } });
    const browser = await signedIn(t, admin);
    expect(watch.lagSeconds()).toBeLessThan(900);
    const res = await browser.request("/api/admin/alert-test", {
      method: "POST",
      json: { alert: "replication" },
    });
    expect(res.status).toBe(204);
    expect(watch.lagSeconds()).toBe(1000);
    expect(watch.lagSeconds(Date.now() + 21 * 60 * 1000)).toBeLessThan(900);
  });

  it("adds 1 to the late reminders", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t, admin);
    const res = await browser.request("/api/admin/alert-test", {
      method: "POST",
      json: { alert: "late-reminder" },
    });
    expect(res.status).toBe(204);
    expect(sum((await reader.collect()).get(metricNames.remindersLate))).toBe(1);
  });

  it("leaves out the reminder checks for 20 minutes", async () => {
    const t = createTestApp(fake());
    const reminders = new ReminderSender({
      db: t.db,
      gate: t.gate,
      push: new PushSender({ mode: "not_configured" }),
      logger: t.logger,
    });
    const suppress = vi.spyOn(reminders, "suppressChecksUntil");
    t.alertTargets.reminders = reminders;
    const browser = await signedIn(t, admin);
    const before = Date.now();
    const res = await browser.request("/api/admin/alert-test", {
      method: "POST",
      json: { alert: "reminder-check" },
    });
    expect(res.status).toBe(204);
    const until = suppress.mock.calls[0]![0];
    expect(until - before).toBeGreaterThanOrEqual(20 * 60 * 1000);
    expect(until - before).toBeLessThan(21 * 60 * 1000);
  });

  it("records 20 server errors on its own route", async () => {
    const counters = new HealthCounters();
    const t = createTestApp(fake(), { alertTargets: { counters } });
    const browser = await signedIn(t, admin);
    const res = await browser.request("/api/admin/alert-test", {
      method: "POST",
      json: { alert: "server-errors" },
    });
    expect(res.status).toBe(204);
    const metric = (await reader.collect()).get(metricNames.httpDuration);
    const failed = (metric?.dataPoints ?? []).find(
      (point) => point.attributes["http.response.status_class"] === "5xx",
    );
    expect(failed?.attributes["http.route"]).toBe("/api/admin/alert-test");
    expect(Number((failed?.value as { count: number }).count)).toBe(20);
    expect(counters.sum("serverErrors", Date.now())).toBeGreaterThanOrEqual(20);
  });

  it("answers 503 when there is nothing to act on", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t, admin);
    for (const alert of ["replication", "reminder-check"]) {
      const res = await browser.request("/api/admin/alert-test", {
        method: "POST",
        json: { alert },
      });
      expect(res.status, alert).toBe(503);
    }
  });

  it("answers 400 for an unknown kind, and for no kind", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t, admin);
    for (const json of [{ alert: "fire" }, {}, { alert: "replication", extra: 1 }]) {
      const res = await browser.request("/api/admin/alert-test", { method: "POST", json });
      expect(res.status).toBe(400);
    }
  });

  it("logs the kind, and nothing else", async () => {
    const t = createTestApp(fake());
    const browser = await signedIn(t, admin);
    await browser.request("/api/admin/alert-test", {
      method: "POST",
      json: { alert: "late-reminder" },
    });
    const line = t.logLines.map((l) => JSON.parse(l)).find((entry) => entry.msg === "alert test");
    expect(line).toMatchObject({ alert: "late-reminder" });
    expect(Object.keys(line).sort()).toEqual(["alert", "correlation_id", "level", "msg", "time"]);
  });
});
