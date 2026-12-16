import { z } from "zod";

/**
 * Error reports from the app (feature 8 contracts/error-reports.md). The app builds a report with
 * these schemas and the server checks it with the same ones (constitution IV).
 */

export const clientErrorSources = ["error", "rejection", "render"] as const;
export const clientErrorPlatforms = ["ios", "android", "desktop", "other"] as const;

/** A batch holds 1 to 10 reports, and the whole body is at most 16 KB. */
export const clientErrorBatchMax = 10;
export const clientErrorBodyMaxBytes = 16 * 1024;
export const clientErrorMessageMax = 200;

/** The error's `name`: letters, digits, `_`, `.` and `$`. Anything else becomes `Error`. */
export function errorKind(name: unknown): string {
  if (typeof name !== "string") return "Error";
  const kind = name.slice(0, 60);
  return /^[A-Za-z0-9_.$]+$/.test(kind) ? kind : "Error";
}

/**
 * Removes what could be user text from an error message, in this order: anything in quotes, URLs and
 * email addresses, UUIDs and long digit runs, then cuts to 200 characters (FR-011, OB-02). Run by
 * the app before queueing and again by the server before logging.
 */
export function scrubErrorMessage(message: string): string {
  let text = message;
  // 1. Anything in quotes, in single, double and back quotes. Typographic quotes too.
  text = text.replace(/'[^']*'|"[^"]*"|`[^`]*`|‘[^’]*’|“[^”]*”/g, "‹text›");
  // An unclosed quote runs to the end: what follows it may be user text.
  text = text.replace(/['"`‘“][^'"`’”]*$/, "‹text›");
  // 2. URLs, then email addresses.
  text = text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "‹url›");
  text = text.replace(/[^\s@‹›]+@[^\s@‹›]+\.[^\s@‹›]+/g, "‹email›");
  // 3. UUIDs, then runs of 6 or more digits.
  text = text.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "‹id›");
  text = text.replace(/\d{6,}/g, "‹n›");
  // Long bare tokens the quotes rule cannot see, such as a bearer token or a long hex string.
  text = text.replace(/[A-Za-z0-9_-]{32,}/g, "‹id›");
  return text.slice(0, clientErrorMessageMax);
}

const uuidSegment = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page as a pattern: UUID segments become `:id`, no query, no fragment, at most 100 characters. */
export function routeOf(path: string): string {
  const bare = path.split("#")[0]!.split("?")[0]!;
  const route = bare
    .split("/")
    .map((segment) => (uuidSegment.test(segment) ? ":id" : segment))
    .join("/");
  return route.slice(0, 100) || "/";
}

export const clientErrorReport = z.strictObject({
  source: z.enum(clientErrorSources),
  kind: z.string().min(1).max(60).regex(/^[A-Za-z0-9_.$]+$/),
  message: z.string().max(clientErrorMessageMax),
  frame: z.string().max(200),
  route: z.string().min(1).max(100),
  platform: z.enum(clientErrorPlatforms),
  installed: z.boolean(),
  firstAt: z.number().int().nonnegative(),
  lastAt: z.number().int().nonnegative(),
  count: z.number().int().min(1).max(10_000),
});
export type ClientErrorReport = z.infer<typeof clientErrorReport>;

/** Body of `POST /api/client-errors`. */
export const clientErrorBatch = z.strictObject({
  reports: z.array(clientErrorReport).min(1).max(clientErrorBatchMax),
});
export type ClientErrorBatch = z.infer<typeof clientErrorBatch>;
