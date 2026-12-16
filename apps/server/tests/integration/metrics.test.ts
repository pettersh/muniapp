import { randomUUID } from "node:crypto";
import { metricNames } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { HealthCounters } from "../../src/health/counters.js";
import { LiveHub } from "../../src/live/hub.js";
import { allowedAttributeKeys, registerGauges } from "../../src/telemetry/metrics.js";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { openLive } from "../support/live.js";
import { useMetricReader } from "../support/metrics.js";
import { liveLookup } from "../../src/access/membership.js";
import { admin, kari, signedIn } from "../support/sync.js";

// The measurements (feature 8 US9, research R11): names, attributes and what is recorded. No
// attribute holds an ID, a path, a user agent or an address (FR-016).

const fake = useFakeMicrosoft();
const reader = useMetricReader();

/** The attribute sets of a measurement's points. */
async function points(name: string): Promise<Array<Record<string, unknown>>> {
  const metric = (await reader.collect()).get(name);
  return (metric?.dataPoints ?? []).map((point) => ({ ...point.attributes }));
}

describe("muni.http.server.duration", () => {
  it("is recorded for each answer with the route pattern, the method and the status class", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    expect((await browser.request("/api/version")).status).toBe(200);
    expect((await browser.request("/api/nothing-here")).status).toBe(404);
    expect((await browser.request("/api/me")).status).toBe(401);
    const recorded = await points(metricNames.httpDuration);
    expect(recorded).toContainEqual({
      "http.route": "/api/version",
      "http.request.method": "GET",
      "http.response.status_class": "2xx",
    });
    expect(recorded).toContainEqual({
      "http.route": "/api/*",
      "http.request.method": "GET",
      "http.response.status_class": "4xx",
    });
    expect(recorded).toContainEqual({
      "http.route": "/api/me",
      "http.request.method": "GET",
      "http.response.status_class": "4xx",
    });
  });

  it("uses the pattern, never the path with an ID in it", async () => {
    const t = createTestApp(fake());
    const administrator = await signedIn(t, admin);
    const id = randomUUID();
    await administrator.request(`/api/admin/requests/${id}/approve`, { method: "POST", json: {} });
    const recorded = await points(metricNames.httpDuration);
    expect(recorded.some((p) => p["http.route"] === "/api/admin/requests/:id/approve")).toBe(true);
    expect(JSON.stringify(recorded)).not.toContain(id);
  });

  it("records nothing for /health", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    // The status is not the point: the test app has not been marked ready.
    await browser.request("/health");
    const recorded = await points(metricNames.httpDuration);
    expect(recorded.some((p) => p["http.route"] === "/health")).toBe(false);
  });

  it("counts an answer with status 500 or more as a server error, except from a closed gate", async () => {
    const counters = new HealthCounters();
    const t = createTestApp(fake(), { counters, signIn: false });
    const browser = t.browser();
    // Sign-in is not set up: the auth routes answer 503 sign_in_not_configured, which counts.
    expect(
      (await browser.request("/api/auth/sign-in/social", { method: "POST", json: {} })).status,
    ).toBe(503);
    expect(counters.sum("serverErrors")).toBe(1);
    expect((await browser.request("/api/version")).status).toBe(200);
    expect(counters.sum("serverErrors")).toBe(1);
  });
});

describe("the other measurements", () => {
  it("records the number of open live streams through the gauge", async () => {
    const database = createTestApp(fake()).database;
    const hub = new LiveHub(liveLookup(database.db));
    const t = createTestApp(fake(), { database, liveHub: hub });
    registerGauges({ liveConnections: () => hub.count(), backupLag: () => null });
    const phone = await signedIn(t, kari);
    const stream = await openLive(phone);
    expect(stream.response.status).toBe(200);
    const metric = (await reader.collect()).get(metricNames.liveConnections);
    expect(metric?.dataPoints[0]?.value).toBe(1);
    await stream.close();
  });
});

describe("what the measurements may carry (FR-016)", () => {
  it("has only the attribute keys in the table of research R11, and no ID, path, agent or address", async () => {
    const t = createTestApp(fake());
    const browser = t.browser("203.0.113.77");
    await browser.request("/api/version", { headers: { "user-agent": "SecretAgent/9.9" } });
    await browser.request(`/api/lists/${randomUUID()}`);
    const metrics = await reader.collect();
    const allowed = new Set<string>(allowedAttributeKeys);
    for (const metric of metrics.values()) {
      for (const point of metric.dataPoints) {
        for (const [key, value] of Object.entries(point.attributes)) {
          expect(allowed.has(key), `${metric.descriptor.name}: ${key}`).toBe(true);
          const text = String(value);
          expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
          expect(text).not.toContain("SecretAgent");
          expect(text).not.toContain("203.0.113.77");
          expect(text).not.toContain("?");
        }
      }
    }
  });
});
