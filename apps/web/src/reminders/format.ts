import type { TFunction } from "i18next";
import { isoDate } from "../lists/dates";

/**
 * A reminder's time in the user's language (feature 6 contracts/screens.md): the time of day, the
 * day it is on, and the short form for a task row.
 */

const dayMs = 24 * 60 * 60 * 1000;

/** The locale for a language, as React Aria's dates use it (app.tsx): "Wednesday 16 December". */
export function localeOf(language: string): string {
  return language === "nb" ? "nb-NO" : language === "en" ? "en-GB" : language;
}

/** Whole calendar days from `now`'s local date to `at`'s local date. */
export function daysAhead(at: number, now: number): number {
  const [a, b] = [isoDate(new Date(at)), isoDate(new Date(now))].map((iso) => {
    const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  }) as [number, number];
  return Math.round((a - b) / dayMs);
}

/** "09:00", 24-hour or 12-hour as the language does. */
export function formatTime(at: number, language: string): string {
  return new Intl.DateTimeFormat(localeOf(language), { hour: "2-digit", minute: "2-digit" }).format(
    at,
  );
}

/** "Wednesday 16 December", with the year when it is not this year. */
export function formatLongDate(at: number, language: string, now: number): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(localeOf(language), {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(at);
}

/** "Wed", the short weekday. */
export function formatWeekday(at: number, language: string): string {
  return new Intl.DateTimeFormat(localeOf(language), { weekday: "short" }).format(at);
}

/** The day below the task page's row: "Today", "Tomorrow" or the long date. */
export function formatDay(at: number, language: string, now: number, t: TFunction): string {
  const days = daysAhead(at, now);
  if (days === 0) return t("reminder.today");
  if (days === 1) return t("reminder.tomorrow");
  return formatLongDate(at, language, now);
}

/** "Wednesday 16 December at 10:00", for announcements and accessible names. */
export function formatWhen(at: number, language: string, now: number, t: TFunction): string {
  return t("reminder.when", {
    date: formatLongDate(at, language, now),
    time: formatTime(at, language),
  });
}

/**
 * The short form on a task row: "10:00" today, "Wed 10:00" up to 6 days ahead, and else the date,
 * "16 Jan", with the year when it is not this year.
 */
export function formatRowTime(at: number, language: string, now: number): string {
  const days = daysAhead(at, now);
  if (days === 0) return formatTime(at, language);
  if (days > 0 && days < 7) return `${formatWeekday(at, language)} ${formatTime(at, language)}`;
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(localeOf(language), {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(at);
}
