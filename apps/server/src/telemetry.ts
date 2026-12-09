/**
 * OpenTelemetry (ADR-014, research R11). Loaded before the app with
 * `node --import ./dist/telemetry.js dist/main.js`, so the instrumentations can patch the modules
 * before they are loaded.
 *
 * The exporter is chosen by configuration only (OB-04): Azure Monitor when
 * APPLICATIONINSIGHTS_CONNECTION_STRING is set, OTLP when OTEL_EXPORTER_OTLP_ENDPOINT is set,
 * otherwise none, and then telemetry is off.
 */
import { register } from "node:module";
import type { Attributes } from "@opentelemetry/api";
import type { ExportResult } from "@opentelemetry/core";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PinoInstrumentation } from "@opentelemetry/instrumentation-pino";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor, type LogRecordExporter } from "@opentelemetry/sdk-logs";
import { PeriodicExportingMetricReader, type PushMetricExporter } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import {
  BatchSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
} from "@opentelemetry/sdk-trace-base";
import { ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import { loadConfig, type Config } from "./config.js";

/**
 * Span attributes that can hold personal data, such as client IP addresses and query strings
 * (OB-02). They are removed before export.
 */
const removedAttributes = [
  "client.address",
  "client.port",
  "network.peer.address",
  "network.peer.port",
  "net.peer.ip",
  "net.peer.port",
  "net.sock.peer.addr",
  "net.sock.peer.port",
  "http.client_ip",
  "user_agent.original",
  "http.user_agent",
  "url.query",
];

/** Attributes that hold a URL or path, from which the query string is removed. */
const urlAttributes = ["url.full", "http.url", "http.target"];

export function scrubAttributes(attributes: Attributes): Attributes {
  const result: Attributes = { ...attributes };
  for (const key of removedAttributes) delete result[key];
  for (const key of urlAttributes) {
    const value = result[key];
    if (typeof value === "string") result[key] = value.split("?")[0];
  }
  return result;
}

/** Wraps a span exporter and removes personal data from every span before it is exported. */
export class ScrubbingSpanExporter implements SpanExporter {
  constructor(private readonly inner: SpanExporter) {}

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    const scrubbed = spans.map(
      (span) =>
        Object.create(span, {
          attributes: { value: scrubAttributes(span.attributes), enumerable: true },
        }) as ReadableSpan,
    );
    this.inner.export(scrubbed, resultCallback);
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush?.() ?? Promise.resolve();
  }
}

interface Exporters {
  traces: SpanExporter;
  logs: LogRecordExporter;
  metrics: PushMetricExporter;
}

async function createExporters(config: Config): Promise<Exporters | undefined> {
  const { applicationInsightsConnectionString: connectionString, otlpEndpoint } = config.telemetry;
  if (connectionString) {
    const azure = await import("@azure/monitor-opentelemetry-exporter");
    const logs = new azure.AzureMonitorLogExporter({ connectionString });
    return {
      traces: new azure.AzureMonitorTraceExporter({ connectionString }),
      // Built against an older sdk-logs, which had no forceFlush; it exports at once anyway.
      logs: {
        export: (records, callback) => logs.export(records, callback),
        shutdown: () => logs.shutdown(),
        forceFlush: () => Promise.resolve(),
      },
      metrics: new azure.AzureMonitorMetricExporter({ connectionString }),
    };
  }
  if (otlpEndpoint) {
    // The OTLP exporters read OTEL_EXPORTER_OTLP_ENDPOINT and add the signal paths themselves.
    const [{ OTLPTraceExporter }, { OTLPLogExporter }, { OTLPMetricExporter }] = await Promise.all([
      import("@opentelemetry/exporter-trace-otlp-http"),
      import("@opentelemetry/exporter-logs-otlp-http"),
      import("@opentelemetry/exporter-metrics-otlp-http"),
    ]);
    return {
      traces: new OTLPTraceExporter(),
      logs: new OTLPLogExporter(),
      metrics: new OTLPMetricExporter(),
    };
  }
  return undefined;
}

let sdk: NodeSDK | undefined;

async function startTelemetry(): Promise<void> {
  let config: Config;
  try {
    config = loadConfig();
  } catch {
    return; // main.ts reports the invalid configuration and exits.
  }
  const { applicationInsightsConnectionString, otlpEndpoint } = config.telemetry;
  if (!applicationInsightsConnectionString && !otlpEndpoint) return;

  // Lets the instrumentations patch ES modules too. This must happen before the first await:
  // registering a hook later in an --import module deadlocks the loading of the entry point.
  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);

  const exporters = await createExporters(config);
  if (!exporters) return;

  sdk = new NodeSDK({
    serviceName: config.telemetry.serviceName,
    resource: resourceFromAttributes({ [ATTR_SERVICE_VERSION]: config.appVersion }),
    spanProcessors: [new BatchSpanProcessor(new ScrubbingSpanExporter(exporters.traces))],
    logRecordProcessors: [new BatchLogRecordProcessor({ exporter: exporters.logs })],
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: exporters.metrics,
        exportIntervalMillis: 60_000,
      }),
    ],
    instrumentations: [
      new HttpInstrumentation({
        // The probes call /health every few seconds; tracing them would only cost money.
        ignoreIncomingRequestHook: (request) => request.url?.startsWith("/health") ?? false,
        // Outgoing calls are Blob Storage and the exporters themselves.
        disableOutgoingRequestInstrumentation: true,
      }),
      new PinoInstrumentation(),
    ],
  });
  sdk.start();
}

/** Exports what is buffered. Called by main.ts before the process exits. */
export async function shutdownTelemetry(): Promise<void> {
  await sdk?.shutdown().catch(() => undefined);
}

await startTelemetry();
