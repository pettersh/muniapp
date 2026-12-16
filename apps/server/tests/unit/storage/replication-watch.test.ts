import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metricNames } from "@muni/shared";
import {
  parseLitestreamMetrics,
  ReplicationWatch,
  testLagSeconds,
  whenChanged,
} from "../../../src/storage/replication-watch.js";
import { useMeter } from "../../../src/telemetry/metrics.js";

// data-model.md, Backup progress: lastWriteAt, pendingSince, lastCopyAt, lastErrorAt, puts, errors
// and testUntil (feature 8 research R7).

const start = Date.UTC(2026, 11, 16, 9, 0, 0);

/** A Litestream metrics text with the given counters, as it labels them. */
const metricsText = (puts: number, errors = 0) =>
  [
    "# HELP litestream_replica_operation_total The number of replica operations",
    "# TYPE litestream_replica_operation_total counter",
    `litestream_replica_operation_total{db="/data/muni.db",operation="PUT",replica_type="abs"} ${puts}`,
    `litestream_replica_operation_total{db="/data/muni.db",operation="GET",replica_type="abs"} 7`,
    "# TYPE litestream_replica_operation_errors_total counter",
    `litestream_replica_operation_errors_total{db="/data/muni.db",operation="PUT",replica_type="abs"} ${errors}`,
    "litestream_something_else 99",
  ].join("\n");

let now = start;
let text: string | Error = metricsText(0);

function watch() {
  return new ReplicationWatch({
    clock: () => now,
    readMetrics: async () => {
      if (text instanceof Error) throw text;
      return text;
    },
  });
}

let collect: () => Promise<Array<{ name: string; value: number }>>;

beforeEach(() => {
  now = start;
  text = metricsText(0);
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
  const provider = new MeterProvider({ readers: [reader] });
  useMeter(provider.getMeter("muni"));
  collect = async () => {
    await reader.forceFlush();
    const last = exporter.getMetrics().at(-1);
    return (last?.scopeMetrics ?? [])
      .flatMap((scope) => scope.metrics)
      .map((metric) => ({
        name: metric.descriptor.name,
        value: metric.dataPoints.reduce((sum, point) => sum + Number(point.value), 0),
      }));
  };
});
afterEach(() => useMeter(undefined));

const valueOf = async (name: string) => (await collect()).find((m) => m.name === name)?.value ?? 0;

describe("parseLitestreamMetrics", () => {
  it("sums the PUT counter and the error counter over their labels", () => {
    expect(parseLitestreamMetrics(metricsText(12, 3))).toEqual({ puts: 12, errors: 3 });
    const two = `${metricsText(5, 1)}\n${metricsText(7, 2)}`;
    expect(parseLitestreamMetrics(two)).toEqual({ puts: 12, errors: 3 });
  });

  it("gives zero for a text without them", () => {
    expect(parseLitestreamMetrics("")).toEqual({ puts: 0, errors: 0 });
    expect(parseLitestreamMetrics("go_goroutines 12")).toEqual({ puts: 0, errors: 0 });
  });
});

describe("ReplicationWatch (research R7)", () => {
  it("has no lag when nothing was written, however long ago the last copy was", async () => {
    const w = watch();
    now = start + 3 * 60 * 60 * 1000;
    await w.poll();
    expect(w.lagSeconds()).toBe(0);
    expect(w.snapshot()).toEqual({ lastCopyAt: null, lagSeconds: 0, lastErrorAt: null });
  });

  it("starts the lag at the first write and grows it while nothing is copied", async () => {
    const w = watch();
    w.wrote(start);
    now = start + 60_000;
    w.wrote(now);
    // The lag counts from the oldest write that waits.
    expect(w.lagSeconds()).toBe(60);
    now = start + 20 * 60_000;
    await w.poll();
    expect(w.lagSeconds()).toBe(1200);
  });

  it("clears the lag when a higher PUT counter is read and the last write is 2 seconds older", async () => {
    const w = watch();
    w.wrote(start);
    now = start + 30_000;
    text = metricsText(1);
    await w.poll();
    expect(w.lagSeconds()).toBe(0);
    expect(w.snapshot().lastCopyAt).toBe(now);
    expect(await valueOf(metricNames.backupCopies)).toBe(1);
  });

  it("keeps a newer write, less than 2 seconds before the read, as the new pending write", async () => {
    const w = watch();
    w.wrote(start);
    w.wrote(start + 29_000);
    now = start + 30_000;
    text = metricsText(1);
    await w.poll();
    expect(w.lagSeconds()).toBe(1);
    // The next copy clears it.
    now = start + 60_000;
    text = metricsText(2);
    await w.poll();
    expect(w.lagSeconds()).toBe(0);
  });

  it("settles a write that a copy within 2 seconds held, when no error follows and no later copy comes", async () => {
    const w = watch();
    w.wrote(start + 29_000);
    now = start + 30_000;
    text = metricsText(1);
    await w.poll();
    expect(w.lagSeconds()).toBe(1);
    now = start + 60_000;
    await w.poll();
    expect(w.lagSeconds()).toBe(0);
  });

  it("does not settle it when an error came after the write", async () => {
    const w = watch();
    w.wrote(start + 29_000);
    now = start + 30_000;
    text = metricsText(1, 0);
    await w.poll();
    now = start + 40_000;
    text = metricsText(1, 1);
    await w.poll();
    now = start + 60_000;
    await w.poll();
    expect(w.lagSeconds()).toBeGreaterThan(0);
  });

  it("moves pendingSince to a newer write after a copy", async () => {
    const w = watch();
    w.wrote(start);
    now = start + 30_000;
    text = metricsText(1);
    await w.poll();
    now = start + 100_000;
    w.wrote(now);
    now = start + 160_000;
    expect(w.lagSeconds()).toBe(60);
  });

  it("does not clear the lag when the PUT counter has not moved", async () => {
    const w = watch();
    text = metricsText(4);
    await w.poll();
    w.wrote(now);
    now += 90_000;
    await w.poll();
    expect(w.lagSeconds()).toBe(90);
  });

  it("sets lastErrorAt and counts the increase when the error counter rises", async () => {
    const w = watch();
    now = start + 30_000;
    text = metricsText(0, 2);
    await w.poll();
    expect(w.snapshot().lastErrorAt).toBe(now);
    expect(await valueOf(metricNames.backupErrors)).toBe(2);
    now = start + 60_000;
    text = metricsText(0, 2);
    await w.poll();
    // No new error: lastErrorAt stays where it was.
    expect(w.snapshot().lastErrorAt).toBe(start + 30_000);
    expect(await valueOf(metricNames.backupErrors)).toBe(2);
  });

  it("counts a failed read of the metrics as an error", async () => {
    const w = watch();
    text = new Error("connect ECONNREFUSED");
    now = start + 30_000;
    await w.poll();
    expect(w.snapshot().lastErrorAt).toBe(now);
    expect(await valueOf(metricNames.backupErrors)).toBe(1);
  });

  it("reports a lag of 1,000 seconds until the test ends (testUntil)", async () => {
    const w = watch();
    w.startTest(start + 20 * 60_000);
    expect(w.lagSeconds()).toBe(testLagSeconds);
    now = start + 19 * 60_000;
    expect(w.lagSeconds()).toBe(testLagSeconds);
    now = start + 20 * 60_000;
    expect(w.lagSeconds()).toBe(0);
  });

  it("never throws from poll", async () => {
    const w = new ReplicationWatch({
      clock: () => now,
      readMetrics: async () => {
        throw "not an error";
      },
    });
    await expect(w.poll()).resolves.toBeUndefined();
  });
});

describe("whenChanged", () => {
  it("tells of a write only when the database's change count moved", () => {
    let changes = 5;
    const notify = vi.fn();
    const listener = whenChanged(() => changes, notify);
    listener(1);
    expect(notify).not.toHaveBeenCalled();
    changes = 6;
    listener(2);
    expect(notify).toHaveBeenCalledWith(2);
    listener(3);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("does not count a clean-up that deletes nothing, so no backup lag is invented", () => {
    const sqlite = new Database(":memory:");
    sqlite.exec("CREATE TABLE handoff (id TEXT PRIMARY KEY, expires_at INTEGER)");
    const total = sqlite.prepare("SELECT total_changes()").pluck();
    const w = watch();
    const listener = whenChanged(
      () => total.get() as number,
      (at) => w.wrote(at),
    );

    sqlite.prepare("DELETE FROM handoff WHERE expires_at < ?").run(now);
    listener(now);
    now += 30 * 60_000;
    expect(w.lagSeconds()).toBe(0);

    sqlite.prepare("INSERT INTO handoff VALUES ('a', 1)").run();
    listener(now);
    now += 20 * 60_000;
    expect(w.lagSeconds()).toBe(20 * 60);
    sqlite.close();
  });
});
