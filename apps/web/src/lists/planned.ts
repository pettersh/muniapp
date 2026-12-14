import { addDays } from "./dates";

/**
 * Planned's groups (feature 5 data-model.md "Derived on the device"), by the device's local date
 * (FR-033). Weeks are not tied to a weekday: "This week" is the rest of the next 7 days.
 */
export const plannedGroups = ["earlier", "today", "tomorrow", "thisWeek", "later"] as const;

export type PlannedGroup = (typeof plannedGroups)[number];

export function plannedGroup(dueDate: string, today: string): PlannedGroup {
  if (dueDate < today) return "earlier";
  if (dueDate === today) return "today";
  if (dueDate === addDays(today, 1)) return "tomorrow";
  if (dueDate <= addDays(today, 6)) return "thisWeek";
  return "later";
}
