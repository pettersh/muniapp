import type { AlertTestKind } from "@muni/shared";
import type { HealthCounters } from "../health/counters.js";
import type { ReminderSender } from "../reminders/sender.js";
import type { ReplicationWatch } from "../storage/replication-watch.js";
import { instruments, statusClass } from "../telemetry/metrics.js";

/**
 * What the alert test acts on. The reminder sender is made after the app, so `main.ts` fills it
 * in later (feature 8 research R12).
 */
export interface AlertTargets {
  watch?: ReplicationWatch;
  reminders?: ReminderSender;
  counters?: HealthCounters;
}

/** How long a test lasts: longer than the slowest rule's window and frequency (research R12). */
export const alertTestMs = 20 * 60 * 1000;
export const alertTestRoute = "/api/admin/alert-test";
const serverErrorAnswers = 20;

/**
 * Makes the server record what a rule watches, as if the problem happened. Returns false when
 * there is nothing to act on, such as a replication test without a backup to watch.
 */
export function runAlertTest(kind: AlertTestKind, targets: AlertTargets, now: number): boolean {
  switch (kind) {
    case "replication":
      if (!targets.watch) return false;
      targets.watch.startTest(now + alertTestMs);
      return true;
    case "late-reminder":
      instruments().remindersLate.add(1);
      return true;
    case "reminder-check":
      if (!targets.reminders) return false;
      targets.reminders.suppressChecksUntil(now + alertTestMs);
      return true;
    case "server-errors":
      for (let i = 0; i < serverErrorAnswers; i++) {
        instruments().httpDuration.record(1, {
          "http.route": alertTestRoute,
          "http.request.method": "POST",
          "http.response.status_class": statusClass(500),
        });
      }
      targets.counters?.add("serverErrors", serverErrorAnswers);
      return true;
  }
}
