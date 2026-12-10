import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { healthResponse, versionResponse } from "@muni/shared";
import { context } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { Health, type HealthOptions } from "../../src/health.js";
import { createLogger } from "../../src/logger.js";
import { temporaryDatabase } from "./helpers.js";

const silent = createLogger("silent");

function setup(overrides: Partial<HealthOptions> = {}, webDistPath = "/nonexistent") {
  const health = new Health({
    version: "sha-abc",
    writerLease: () => true,
    replicating: () => true,
    mayWrite: () => true,
    ...overrides,
  });
  const app = createApp({ version: "sha-abc", health, logger: silent, webDistPath });
  return { app, health };
}

describe("GET /api/version", () => {
  it("returns the version in the shared schema", async () => {
    const res = await setup().app.request("/api/version");
    expect(res.status).toBe(200);
    expect(versionResponse.parse(await res.json())).toEqual({ version: "sha-abc" });
  });
});

describe("GET /health", () => {
  it("returns 503 while starting", async () => {
    const res = await setup().app.request("/health");
    expect(res.status).toBe(503);
    const body = healthResponse.parse(await res.json());
    expect(body.status).toBe("starting");
    expect(body.checks.restored).toBe(false);
  });

  it("returns 200 when restored, writable, holding the lease and replicating", async () => {
    const { app, health } = setup();
    health.setRestored(temporaryDatabase().sqlite);
    health.setStatus("ok");
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(healthResponse.parse(await res.json())).toEqual({
      status: "ok",
      version: "sha-abc",
      checks: { restored: true, writable: true, writerLease: true, replicating: true },
    });
  });

  it.each([
    ["writerLease", { writerLease: () => false }],
    ["replicating", { replicating: () => false }],
    ["writable", { mayWrite: () => false }],
  ] as const)("returns 503 when %s fails", async (check, overrides) => {
    const { app, health } = setup(overrides);
    health.setRestored(temporaryDatabase().sqlite);
    health.setStatus("ok");
    const res = await app.request("/health");
    expect(res.status).toBe(503);
    expect(healthResponse.parse(await res.json()).checks[check]).toBe(false);
  });

  it("reports not writable once the database is closed", async () => {
    const { app, health } = setup();
    const database = temporaryDatabase();
    health.setRestored(database.sqlite);
    health.setStatus("ok");
    database.close();
    const res = await app.request("/health");
    expect(res.status).toBe(503);
  });

  it("keeps the liveness probe at 200 while starting", async () => {
    const res = await setup().app.request("/health?probe=live");
    expect(res.status).toBe(200);
    healthResponse.parse(await res.json());
  });
});

describe("liveness when drained (contracts/http-api.md)", () => {
  function drained(othersHoldLease: boolean) {
    let now = 0;
    const { app, health } = setup({
      writerLease: () => false,
      othersHoldLease: () => othersHoldLease,
      now: () => now,
    });
    health.setStatus("drained");
    return { app, advance: (ms: number) => (now += ms) };
  }

  it("stays alive within 60 s of being drained", async () => {
    const { app, advance } = drained(false);
    advance(59_000);
    expect((await app.request("/health?probe=live")).status).toBe(200);
    expect((await app.request("/health")).status).toBe(503);
  });

  it("reports dead after 60 s when no other instance took the lease", async () => {
    const { app, advance } = drained(false);
    advance(60_000);
    const res = await app.request("/health?probe=live");
    expect(res.status).toBe(503);
    expect(healthResponse.parse(await res.json()).status).toBe("drained");
  });

  it("stays alive after 60 s when another instance holds the lease", async () => {
    const { app, advance } = drained(true);
    advance(120_000);
    expect((await app.request("/health?probe=live")).status).toBe(200);
  });

  it("reports dead once the instance that took over is gone (ADR-022)", async () => {
    let now = 0;
    let othersHold = true;
    const { app, health } = setup({
      writerLease: () => false,
      othersHoldLease: () => othersHold,
      now: () => now,
    });
    health.setStatus("drained");
    now += 120_000;
    expect((await app.request("/health?probe=live")).status).toBe(200);
    othersHold = false;
    expect((await app.request("/health?probe=live")).status).toBe(503);
  });
});

describe("x-correlation-id", () => {
  it.each(["/api/version", "/health", "/health?probe=live", "/api/unknown", "/"])(
    "is set on %s",
    async (url) => {
      const res = await setup().app.request(url);
      expect(res.headers.get("x-correlation-id")).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  it("differs between requests", async () => {
    const { app } = setup();
    const a = (await app.request("/health")).headers.get("x-correlation-id");
    const b = (await app.request("/health")).headers.get("x-correlation-id");
    expect(a).not.toBe(b);
  });
});

describe("the web app", () => {
  function withDist() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muni-web-"));
    fs.mkdirSync(path.join(dir, "assets"));
    fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>Muni</title>");
    fs.writeFileSync(path.join(dir, "assets", "index-abc.js"), "console.log(1)");
    return setup({}, dir).app;
  }

  it("serves index.html with no-cache at /", async () => {
    const res = await withDist().request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toContain("<title>Muni</title>");
  });

  it("serves assets with immutable cache headers", async () => {
    const res = await withDist().request("/assets/index-abc.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("immutable");
  });

  it("falls back to index.html for paths without a file extension", async () => {
    const res = await withDist().request("/lists/123");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<title>Muni</title>");
  });

  it("returns 404 for missing files and unknown API paths", async () => {
    const app = withDist();
    expect((await app.request("/missing.png")).status).toBe(404);
    expect((await app.request("/api/unknown")).status).toBe(404);
  });
});

describe("the request log", () => {
  it("records the route pattern of the handler that answered", async () => {
    const lines: Record<string, unknown>[] = [];
    const logger = createLogger("debug", { write: (line: string) => lines.push(JSON.parse(line)) });
    const health = new Health({
      version: "dev",
      writerLease: () => true,
      replicating: () => true,
      mayWrite: () => true,
    });
    const app = createApp({ version: "dev", health, logger, webDistPath: "/nonexistent" });
    await app.request("/api/version");
    await app.request("/health?probe=live");
    expect(lines.map((l) => l.route)).toEqual(["/api/version", "/health"]);
  });
});

describe("correlation ID (OB-01)", () => {
  function capture() {
    const lines: Record<string, unknown>[] = [];
    const logger = createLogger("info", { write: (line: string) => lines.push(JSON.parse(line)) });
    const health = new Health({
      version: "dev",
      writerLease: () => true,
      replicating: () => true,
      mayWrite: () => true,
    });
    return {
      lines,
      app: createApp({ version: "dev", health, logger, webDistPath: "/nonexistent" }),
    };
  }

  it("is the same in the header and the request's log line, a UUID without telemetry", async () => {
    const { app, lines } = capture();
    const res = await app.request("/api/version");
    const id = res.headers.get("x-correlation-id");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(lines.at(-1)).toMatchObject({ correlation_id: id, route: "/api/version" });
  });

  it("is the trace ID of the active span when telemetry is on", async () => {
    const contextManager = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(contextManager);
    const provider = new BasicTracerProvider();
    const tracer = provider.getTracer("test");
    try {
      const { app, lines } = capture();
      let traceId = "";
      const res = await tracer.startActiveSpan("GET", async (span) => {
        traceId = span.spanContext().traceId;
        const response = await app.request("/api/version");
        span.end();
        return response;
      });
      expect(traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(res.headers.get("x-correlation-id")).toBe(traceId);
      expect(lines.at(-1)).toMatchObject({ correlation_id: traceId });
    } finally {
      context.disable();
      await provider.shutdown();
    }
  });
});
