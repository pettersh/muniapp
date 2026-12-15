import type { ReminderRow } from "@muni/shared";

/**
 * What the device shows for a reminder (feature 6 data-model.md "Derived on the device", research
 * R14), from the row, whether a `reminder.set` for it is waiting in the outbox, and the time now.
 */
export type ReminderState =
  "none" | "pending" | "waitingToSend" | "due" | "sent" | "missed" | "skipped";

export function reminderState(
  row: ReminderRow | undefined,
  waiting: boolean,
  now: number,
): ReminderState {
  if (!row || row.deletedAt !== null) return "none";
  if (row.outcome !== null) return row.outcome;
  if (row.remindAt > now) return "pending";
  return waiting ? "waitingToSend" : "due";
}
