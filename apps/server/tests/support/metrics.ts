import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
  type MetricData,
} from "@opentelemetry/sdk-metrics";
import { afterEach, beforeEach } from "vitest";
import { useMeter } from "../../src/telemetry/metrics.js";

/**
 * An in-memory metric reader for the measurements (feature 8 research R11): installs a meter for
 * each test, and gives what was recorded. Call it inside `describe`, or at the top of a file.
 */
export function useMetricReader() {
  let reader: PeriodicExportingMetricReader | undefined;
  let exporter: InMemoryMetricExporter | undefined;

  beforeEach(() => {
    exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
    useMeter(new MeterProvider({ readers: [reader] }).getMeter("muni"));
  });
  afterEach(() => useMeter(undefined));

  return {
    /** Every measurement recorded so far, by name. */
    async collect(): Promise<Map<string, MetricData>> {
      await reader!.forceFlush();
      const last = exporter!.getMetrics().at(-1);
      const all = (last?.scopeMetrics ?? []).flatMap((scope) => scope.metrics);
      return new Map(all.map((metric) => [metric.descriptor.name, metric]));
    },
  };
}
