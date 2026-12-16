import { z } from "zod";

export const healthStatus = z.enum(["ok", "starting", "drained"]);

export type HealthStatus = z.infer<typeof healthStatus>;

/** Response of `GET /health`, in both `200` and `503` (contracts/http-api.md). */
export const healthResponse = z.strictObject({
  status: healthStatus,
  version: z.string().min(1),
  checks: z.strictObject({
    restored: z.boolean(),
    writable: z.boolean(),
    writerLease: z.boolean(),
    replicating: z.boolean(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponse>;

// Feature 8: the health section of the Usage and health page, and the limits the alert rules share
// with it (specs/010-install-monitoring-alerts/contracts/health-api.md, research R9 and R11).

/**
 * The limits of the health warnings. `infra/modules/alerts.bicep` uses the same numbers: a build
 * step writes them to `dist/health-limits.json`, and `infra/tests/alert-limits.bats` compares
 * (FR-024), so the page and the emails warn at the same point.
 */
export const healthLimits = {
  /** Backups are behind when a write has waited this long (FR-018). */
  backupLagSeconds: 900,
  /** A replication error counts for this long. */
  backupErrorWindowSeconds: 900,
  /** A reminder is late when it is sent this long after its time (NO-01). */
  reminderLateSeconds: 300,
  /** Reminders are not checked when the last run is older than this (ADR-026's timer). */
  reminderCheckSeconds: 600,
  /** The same window as an ISO 8601 duration, for the alert rule. */
  reminderCheckWindow: "PT10M",
  /** Server errors in 24 hours that give a warning. */
  serverErrorsPerDay: 10,
  /** Server errors in the alert's window that fire the alert, and the share of all requests. */
  serverErrorAlertCount: 10,
  serverErrorAlertShare: 0.05,
  /** App errors in 24 hours that give a warning. No alert. */
  clientErrorsPerDay: 20,
  /** The cost share of the budget that gives the first cost warning (HO-06). */
  costWarnShare: 0.8,
} as const;

/** The nine measurements (research R11). A rename here changes the alert queries in the same commit. */
export const metricNames = {
  httpDuration: "muni.http.server.duration",
  startDuration: "muni.server.start.duration",
  liveConnections: "muni.live.connections",
  backupLag: "muni.backup.lag",
  backupCopies: "muni.backup.copies",
  backupErrors: "muni.backup.errors",
  pushFailed: "muni.push.failed",
  remindersLate: "muni.reminders.late",
  remindersChecks: "muni.reminders.checks",
} as const;

export const healthWarnings = [
  "backup_behind",
  "backup_error",
  "reminders_stopped",
  "reminders_late",
  "server_errors",
  "client_errors",
  "cost_near_budget",
  "cost_over_budget",
] as const;
export type HealthWarning = (typeof healthWarnings)[number];

const count = z.number().int().nonnegative();
const time = z.number().int();

/** What the server knows about the cost (research R10). A union on `state`. */
export const costReading = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("ok"),
    spent: z.number().nonnegative(),
    forecast: z.number().nonnegative().nullable(),
    budget: z.number().nonnegative(),
    currency: z.string().min(1),
    readAt: time,
  }),
  z.strictObject({ state: z.literal("unavailable"), readAt: time.nullable() }),
  z.strictObject({ state: z.literal("not_configured") }),
]);
export type CostReading = z.infer<typeof costReading>;

export const healthAssessment = z.strictObject({ warnings: z.array(z.enum(healthWarnings)) });
export type HealthAssessment = z.infer<typeof healthAssessment>;

/** The figures of the health section (contracts/health-api.md). Strict: no personal data (FR-027). */
export const installationHealth = z.strictObject({
  release: z.string().min(1),
  startedAt: time,
  databaseBytes: count,
  backup: z.strictObject({
    state: z.enum(["on", "off"]),
    lastCopyAt: time.nullable(),
    lagSeconds: z.number().nonnegative(),
    lastErrorAt: time.nullable(),
  }),
  reminders: z.strictObject({
    lastCheckAt: time.nullable(),
    late: count,
    missed: count,
  }),
  errors: z.strictObject({
    server: count,
    client: count,
    pushFailed: count,
    countedSince: time.nullable(),
  }),
  liveConnections: count,
  cost: costReading,
  assessment: healthAssessment,
});
export type InstallationHealth = z.infer<typeof installationHealth>;

/** How much of the budget the month's cost or its forecast has used, or null without a reading. */
export function costShare(cost: CostReading): number | null {
  if (cost.state !== "ok" || cost.budget <= 0) return null;
  return Math.max(cost.spent, cost.forecast ?? 0) / cost.budget;
}

/** The cost warning of a reading, or null (80% and 100% of the budget, spent or forecast). */
export function costWarning(cost: CostReading): "cost_near_budget" | "cost_over_budget" | null {
  const share = costShare(cost);
  if (share === null) return null;
  if (share >= 1) return "cost_over_budget";
  if (share >= healthLimits.costWarnShare) return "cost_near_budget";
  return null;
}

/**
 * Turns the figures into warnings. The one place that judges, used by the health section and by
 * `assessJoinRequest`, so the app never works one out on its own.
 */
export function assessHealth(
  health: Omit<InstallationHealth, "assessment">,
  now: number,
): HealthAssessment {
  const warnings: HealthWarning[] = [];
  const { backup, reminders, errors } = health;
  if (backup.state === "on" && backup.lagSeconds > healthLimits.backupLagSeconds) {
    warnings.push("backup_behind");
  }
  if (
    backup.state === "on" &&
    backup.lastErrorAt !== null &&
    now - backup.lastErrorAt <= healthLimits.backupErrorWindowSeconds * 1000
  ) {
    warnings.push("backup_error");
  }
  const ranLongEnough = now - health.startedAt > healthLimits.reminderCheckSeconds * 1000;
  if (
    ranLongEnough &&
    (reminders.lastCheckAt === null ||
      now - reminders.lastCheckAt > healthLimits.reminderCheckSeconds * 1000)
  ) {
    warnings.push("reminders_stopped");
  }
  if (reminders.late + reminders.missed > 0) warnings.push("reminders_late");
  if (errors.server >= healthLimits.serverErrorsPerDay) warnings.push("server_errors");
  if (errors.client >= healthLimits.clientErrorsPerDay) warnings.push("client_errors");
  const cost = costWarning(health.cost);
  if (cost) warnings.push(cost);
  return { warnings };
}
