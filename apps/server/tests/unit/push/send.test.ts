import { metricNames, type PushPayload } from "@muni/shared";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HealthCounters } from "../../../src/health/counters.js";
import { useMeter } from "../../../src/telemetry/metrics.js";
import { generateVAPIDKeys } from "web-push";
import {
  PushSender,
  resultOf,
  vapidKeyFingerprint,
  type PushMessage,
} from "../../../src/push/send.js";
import {
  decryptFor,
  deviceKeys,
  startFakePushService,
  type FakeAnswer,
  type FakePushService,
} from "../../support/fake-push-service.js";

const keys = generateVAPIDKeys();
const configured = {
  mode: "configured" as const,
  publicKey: keys.publicKey,
  privateKey: keys.privateKey,
  subject: "https://muni.example.com",
};
const payload: PushPayload = {
  kind: "reminder",
  title: "Call the dentist",
  body: "Home",
  tag: "reminder:t1",
  url: "/lists/l1/tasks/t1",
  lang: "en",
};

let service: FakePushService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
});

function message(endpoint: string, device = deviceKeys(), ttl = 3600): PushMessage {
  return {
    target: { id: endpoint, endpoint, p256dh: device.p256dh, auth: device.auth },
    payload,
    ttl,
    urgency: "high",
  };
}

describe("sending web push (feature 6 contracts/push-api.md)", () => {
  it("sends TTL, Urgency and a VAPID Authorization, with a body only the device can read", async () => {
    service = await startFakePushService();
    const device = deviceKeys();
    const sender = new PushSender(configured);
    const outcomes = await sender.send([message(service.endpoint(), device, 1234)]);
    expect(outcomes.map((o) => o.result)).toEqual(["accepted"]);
    const [request] = service.requests;
    expect(request!.headers.ttl).toBe("1234");
    expect(request!.headers.urgency).toBe("high");
    expect(request!.headers.authorization).toMatch(/^vapid t=.+, k=/);
    expect(request!.headers["content-encoding"]).toBe("aes128gcm");
    // The push service cannot read the content (FR-033); the device can.
    expect(request!.body.toString("latin1")).not.toContain("Call the dentist");
    expect(JSON.parse(decryptFor(device, request!.body))).toEqual(payload);
  });

  it.each([
    ["201", "accepted"],
    ["404", "gone"],
    ["410", "gone"],
    ["413", "rejected"],
    ["429", "failed"],
    ["500", "failed"],
  ] as const)("reads %s as %s, with one request and no retry", async (answer, result) => {
    service = await startFakePushService();
    const sender = new PushSender(configured);
    const outcomes = await sender.send([message(service.endpoint(answer as FakeAnswer))]);
    expect(outcomes.map((o) => o.result)).toEqual([result]);
    expect(service.requests).toHaveLength(1);
  });

  it("gives up after the timeout, as a failure, without a second request", async () => {
    service = await startFakePushService();
    const sender = new PushSender(configured, { timeoutMs: 200 });
    const outcomes = await sender.send([message(service.endpoint("slow"))]);
    expect(outcomes.map((o) => o.result)).toEqual(["failed"]);
    expect(service.requests).toHaveLength(1);
  });

  it("counts a network error as a failure", async () => {
    const sender = new PushSender(configured);
    const outcomes = await sender.send([message("http://127.0.0.1:1/nothing")]);
    expect(outcomes.map((o) => o.result)).toEqual(["failed"]);
  });

  it("never has more than 10 requests in flight, across calls", async () => {
    service = await startFakePushService({ delayMs: 30 });
    const sender = new PushSender(configured);
    const device = deviceKeys();
    const batch = () => Array.from({ length: 25 }, () => message(service!.endpoint(), device));
    const results = await Promise.all([sender.send(batch()), sender.send(batch())]);
    expect(results.flat()).toHaveLength(50);
    expect(service.requests).toHaveLength(50);
    expect(service.maxInFlight()).toBeLessThanOrEqual(10);
    expect(service.maxInFlight()).toBeGreaterThan(1);
  });

  it("sends nothing without keys (FR-037)", async () => {
    service = await startFakePushService();
    const sender = new PushSender({ mode: "not_configured" });
    expect(sender.configured).toBe(false);
    expect(sender.publicKey).toBeNull();
    expect(sender.vapidKey).toBeNull();
    expect(await sender.send([message(service.endpoint())])).toEqual([]);
    expect(service.requests).toHaveLength(0);
  });

  it("fingerprints the public key in 16 base64url characters", () => {
    const fingerprint = vapidKeyFingerprint(keys.publicKey);
    expect(fingerprint).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(new PushSender(configured).vapidKey).toBe(fingerprint);
    expect(vapidKeyFingerprint(generateVAPIDKeys().publicKey)).not.toBe(fingerprint);
  });

  it("maps statuses to results", () => {
    expect([200, 201, 202, 400, 403, 404, 410, 413, 429, 500, 503].map(resultOf)).toEqual([
      "accepted",
      "accepted",
      "accepted",
      "rejected",
      "rejected",
      "gone",
      "gone",
      "rejected",
      "failed",
      "failed",
      "failed",
    ]);
  });
});

describe("counting failed push (feature 8 FR-015, data-model.md Health counters)", () => {
  let collect: () => Promise<Array<{ result: unknown; value: number }>>;

  beforeEach(() => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
    useMeter(new MeterProvider({ readers: [reader] }).getMeter("muni"));
    collect = async () => {
      await reader.forceFlush();
      const metric = exporter
        .getMetrics()
        .at(-1)
        ?.scopeMetrics.flatMap((scope) => scope.metrics)
        .find((m) => m.descriptor.name === metricNames.pushFailed);
      return (metric?.dataPoints ?? []).map((point) => ({
        result: point.attributes["push.result"],
        value: Number(point.value),
      }));
    };
  });
  afterEach(() => useMeter(undefined));

  it("adds each failed and rejected result to the measurement and the counter, and no other", async () => {
    service = await startFakePushService();
    const counters = new HealthCounters();
    const sender = new PushSender(configured, { counters });
    await sender.send([
      message(service.endpoint("201")),
      message(service.endpoint("410")),
      message(service.endpoint("500")),
      message(service.endpoint("500")),
      message(service.endpoint("413")),
    ]);
    const points = await collect();
    expect(points).toContainEqual({ result: "failed", value: 2 });
    expect(points).toContainEqual({ result: "rejected", value: 1 });
    expect(points).toHaveLength(2);
    expect(counters.sum("pushFailed")).toBe(3);
  });

  it("counts a network error as failed", async () => {
    const counters = new HealthCounters();
    const sender = new PushSender(configured, { counters, timeoutMs: 500 });
    await sender.send([message("http://127.0.0.1:1/never")]);
    expect(counters.sum("pushFailed")).toBe(1);
  });
});
