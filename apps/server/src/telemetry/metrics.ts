/**
 * The measurements (feature 8 research R11): one meter, `muni`, and nine instruments. Their names
 * come from `metricNames` in the shared package, which the alert rules are checked against. No
 * attribute holds an ID, a path, a user agent or an address (FR-016).
 *
 * Without telemetry configured, the OpenTelemetry API gives no-op instruments, so callers need no
 * checks. The instruments are made on first use, so that a test can give them its own meter.
 */
import {
  metrics,
  type Counter,
  type Histogram,
  type Meter,
  type ObservableGauge,
} from "@opentelemetry/api";
import { metricNames } from "@muni/shared";

export interface Instruments {
  httpDuration: Histogram;
  startDuration: Histogram;
  liveConnections: ObservableGauge;
  backupLag: ObservableGauge;
  backupCopies: Counter;
  backupErrors: Counter;
  pushFailed: Counter;
  remindersLate: Counter;
  remindersChecks: Counter;
}

/** The attribute keys the instruments may carry (research R11). */
export const allowedAttributeKeys = [
  "http.route",
  "http.request.method",
  "http.response.status_class",
  "push.result",
] as const;

export function createInstruments(meter: Meter): Instruments {
  return {
    httpDuration: meter.createHistogram(metricNames.httpDuration, {
      unit: "ms",
      description: "Time to answer a request, by route pattern, method and status class",
    }),
    startDuration: meter.createHistogram(metricNames.startDuration, {
      unit: "ms",
      description: "Time from process start to listening",
    }),
    liveConnections: meter.createObservableGauge(metricNames.liveConnections, {
      unit: "1",
      description: "Open live streams on this instance",
    }),
    backupLag: meter.createObservableGauge(metricNames.backupLag, {
      unit: "s",
      description: "How long the oldest write not yet copied to Blob Storage has waited",
    }),
    backupCopies: meter.createCounter(metricNames.backupCopies, {
      unit: "1",
      description: "Files Litestream wrote to Blob Storage",
    }),
    backupErrors: meter.createCounter(metricNames.backupErrors, {
      unit: "1",
      description: "Failed calls to Blob Storage, and failed reads of Litestream's metrics",
    }),
    pushFailed: meter.createCounter(metricNames.pushFailed, {
      unit: "1",
      description: "Push requests that failed or were rejected",
    }),
    remindersLate: meter.createCounter(metricNames.remindersLate, {
      unit: "1",
      description: "Reminders sent more than 5 minutes late, and reminders missed",
    }),
    remindersChecks: meter.createCounter(metricNames.remindersChecks, {
      unit: "1",
      description: "Runs of the reminder timer on the instance holding the writer lease",
    }),
  };
}

let current: Instruments | undefined;

/** The instruments, made on first use from the global meter provider. */
export function instruments(): Instruments {
  current ??= createInstruments(metrics.getMeter("muni"));
  return current;
}

/** For tests: use another meter from now on. Callbacks registered before are not carried over. */
export function useMeter(meter: Meter | undefined): void {
  current = meter ? createInstruments(meter) : undefined;
}

export interface GaugeSources {
  /** Open live streams on this instance. */
  liveConnections(): number;
  /** Seconds the oldest uncopied write has waited, or null when backups are off. */
  backupLag(): number | null;
}

/** Registers what the observable gauges read at each export. Called once, at start. */
export function registerGauges(sources: GaugeSources): void {
  const { liveConnections, backupLag } = instruments();
  liveConnections.addCallback((result) => result.observe(sources.liveConnections()));
  backupLag.addCallback((result) => {
    const lag = sources.backupLag();
    if (lag !== null) result.observe(lag);
  });
}

/** The status class of an HTTP status, such as `5xx`. */
export function statusClass(status: number): string {
  return `${Math.floor(status / 100)}xx`;
}
