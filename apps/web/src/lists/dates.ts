/**
 * Due dates are calendar dates without a time, `YYYY-MM-DD` (research R16). "Today" and "overdue"
 * follow the device's calendar date (FR-012).
 */

const pad = (n: number) => String(n).padStart(2, "0");

export function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIso(now = new Date()): string {
  return isoDate(now);
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return isoDate(new Date(y, m - 1, d + days));
}

export type DueState = "overdue" | "today" | "later";

export function dueState(iso: string, today = todayIso()): DueState {
  if (iso < today) return "overdue";
  return iso === today ? "today" : "later";
}

/** A due date in the language's format, with the year only when it is not this year. */
export function formatDueDate(iso: string, language: string, now = new Date()): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    ...(y === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}
