import { describe, expect, it } from "vitest";
import { HealthCounters } from "../../src/health/counters.js";
import { createTestApp, useFakeMicrosoft, type TestApp } from "../support/fake-microsoft.js";
import { kari, signedIn } from "../support/sync.js";

// Error reports from the app (feature 8 US8, contracts/error-reports.md).

const fake = useFakeMicrosoft();

const report = (changes: Record<string, unknown> = {}) => ({
  source: "error",
  kind: "TypeError",
  message: "Cannot read properties of undefined (reading ‹text›)",
  frame: "index-abc.js:1:2",
  route: "/lists/:id",
  platform: "android",
  installed: true,
  firstAt: 1_765_800_000_000,
  lastAt: 1_765_800_060_000,
  count: 3,
  ...changes,
});

const post = (
  browser: { request: TestApp["browser"] extends () => infer B ? B["request"] : never },
  json: unknown,
  headers?: Record<string, string>,
) => browser.request("/api/client-errors", { method: "POST", json, headers });

const logs = (t: TestApp) =>
  t.logLines.map((line) => JSON.parse(line)).filter((entry) => entry.msg === "client error");

describe("POST /api/client-errors", () => {
  it("accepts a batch without a session, logs one warn line per report, and counts them", async () => {
    const counters = new HealthCounters();
    const t = createTestApp(fake(), { counters });
    const res = await post(t.browser(), {
      reports: [report(), report({ source: "render", count: 2 })],
    });
    expect(res.status).toBe(202);
    const lines = logs(t);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      level: "warn",
      kind: "TypeError",
      route: "/lists/:id",
      version: "test",
      signedIn: false,
      count: 3,
    });
    expect(counters.sum("clientErrors")).toBe(5);
  });

  it("says signedIn for a session", async () => {
    const t = createTestApp(fake(), { counters: new HealthCounters() });
    const browser = await signedIn(t, kari);
    expect((await post(browser, { reports: [report()] })).status).toBe(202);
    expect(logs(t)[0]).toMatchObject({ signedIn: true });
  });

  it("scrubs the message again", async () => {
    const t = createTestApp(fake());
    await post(t.browser(), {
      reports: [report({ message: "Failed for 'Buy milk' ola@example.com 1234567" })],
    });
    const line = JSON.stringify(logs(t)[0]);
    expect(line).not.toContain("Buy milk");
    expect(line).not.toContain("ola@example.com");
    expect(line).not.toContain("1234567");
  });

  it("refuses an invalid batch with 400", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    for (const json of [
      {},
      { reports: [] },
      { reports: [report({ source: "nope" })] },
      { reports: [report({ extra: 1 })] },
      { reports: Array.from({ length: 11 }, () => report()) },
    ]) {
      expect((await post(browser, json)).status).toBe(400);
    }
    expect(logs(t)).toHaveLength(0);
  });

  it("refuses a body over 16 KB with 413", async () => {
    const t = createTestApp(fake());
    const res = await post(t.browser(), { reports: [report({ message: "x".repeat(17_000) })] });
    expect(res.status).toBe(413);
  });

  it("refuses another origin", async () => {
    const t = createTestApp(fake());
    const res = await post(
      t.browser(),
      { reports: [report()] },
      { origin: "https://evil.example" },
    );
    expect(res.status).toBe(403);
    expect(logs(t)).toHaveLength(0);
  });

  it("answers 429 beyond 5 reports for an address, and 20 for a session", async () => {
    const t = createTestApp(fake());
    const stranger = t.browser();
    for (let i = 0; i < 5; i++)
      expect((await post(stranger, { reports: [report()] })).status).toBe(202);
    expect((await post(stranger, { reports: [report()] })).status).toBe(429);
    const member = await signedIn(t, kari);
    for (let i = 0; i < 20; i++)
      expect((await post(member, { reports: [report()] })).status).toBe(202);
    expect((await post(member, { reports: [report()] })).status).toBe(429);
  });

  it("answers 429 beyond 200 reports in all", async () => {
    const t = createTestApp(fake());
    // Each new address may send 5, so 40 addresses fill the server's 200.
    for (let i = 0; i < 40; i++) {
      const res = await post(t.browser(), { reports: Array.from({ length: 5 }, () => report()) });
      expect(res.status).toBe(202);
    }
    expect((await post(t.browser(), { reports: [report()] })).status).toBe(429);
  });
});
