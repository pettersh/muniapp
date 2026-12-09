import { pino, type DestinationStream, type Logger } from "pino";
import type { LogLevel } from "./config.js";

export type { Logger } from "pino";

/**
 * Structured JSON logs on stdout (ADR-014). Never log personal data (OB-02): the request log
 * records only the method, the route pattern, the status and the duration, and these headers are
 * redacted in case a caller logs them.
 */
export function createLogger(level: LogLevel, destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: {
        paths: [
          "headers.authorization",
          "headers.cookie",
          'headers["set-cookie"]',
          "req.headers.authorization",
          "req.headers.cookie",
          'req.headers["set-cookie"]',
          "res.headers['set-cookie']",
        ],
        censor: "[redacted]",
      },
    },
    destination,
  );
}
