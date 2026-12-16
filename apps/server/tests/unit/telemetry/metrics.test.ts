import { afterEach, describe, expect, it } from "vitest";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { metricNames } from "@muni/shared";
import {
  instruments,
  registerGauges,
  statusClass,
  useMeter,
} from "../../../src/telemetry/metrics.js";

afterEach(() => useMeter(undefined));

function memoryMeter() {
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({
    exporter,
    exportIntervalMillis: 3_600_000,
  });
  const provider = new MeterProvider({ readers: [reader] });
  return {
    meter: provider.getMeter("muni"),
    async collect() {
      await reader.forceFlush();
      return exporter.getMetrics().flatMap((m) => m.scopeMetrics.flatMap((s) => s.metrics));
    },
  };
}

describe("the instruments (research R11)", () => {
  it("exports exactly the names in metricNames", async () => {
    const { meter, collect } = memoryMeter();
    useMeter(meter);
    const i = instruments();
    i.httpDuration.record(1);
    i.startDuration.record(1);
    i.backupCopies.add(1);
    i.backupErrors.add(1);
    i.pushFailed.add(1);
    i.remindersLate.add(1);
    i.remindersChecks.add(1);
    registerGauges({ liveConnections: () => 2, backupLag: () => 3 });
    const names = (await collect()).map((m) => m.descriptor.name).sort();
    expect(names).toEqual(Object.values(metricNames).sort());
  });

  it("reads the gauges from their sources, and leaves out the lag when backups are off", async () => {
    const { meter, collect } = memoryMeter();
    useMeter(meter);
    registerGauges({ liveConnections: () => 4, backupLag: () => null });
    const metrics = await collect();
    const live = metrics.find((m) => m.descriptor.name === metricNames.liveConnections);
    expect(live?.dataPoints[0]?.value).toBe(4);
    expect(
      metrics.find((m) => m.descriptor.name === metricNames.backupLag)?.dataPoints ?? [],
    ).toEqual([]);
  });

  it("gives the status class", () => {
    expect(statusClass(200)).toBe("2xx");
    expect(statusClass(404)).toBe("4xx");
    expect(statusClass(503)).toBe("5xx");
  });
});
