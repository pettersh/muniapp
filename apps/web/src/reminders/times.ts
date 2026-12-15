import {
  fromAbsolute,
  getDayOfWeek,
  getLocalTimeZone,
  toCalendarDate,
  toCalendarDateTime,
  toZoned,
  type ZonedDateTime,
} from "@internationalized/date";

/**
 * The reminder picker's quick picks (feature 6 research R13), in the device's time zone. Each gives
 * a moment in milliseconds, or null when it is left out.
 */

/** The given hour, on the hour, on the same local date as `day`. */
const atHour = (day: ZonedDateTime, hour: number) =>
  toZoned(toCalendarDateTime(toCalendarDate(day)).set({ hour }), day.timeZone);

/** "Later today": the next whole hour at least 3 hours ahead; null when that is after 23:00. */
export function laterToday(now: number, timeZone = getLocalTimeZone()): number | null {
  const start = fromAbsolute(now, timeZone);
  const ahead = start.add({ hours: 3 });
  const onTheHour = ahead.minute === 0 && ahead.second === 0 && ahead.millisecond === 0;
  const pick = onTheHour
    ? ahead
    : ahead.set({ minute: 0, second: 0, millisecond: 0 }).add({ hours: 1 });
  // Past midnight is after 23:00 too.
  if (toCalendarDate(pick).compare(toCalendarDate(start)) !== 0) return null;
  return pick.toDate().getTime();
}

/** "Tomorrow": 09:00 the next day. */
export function tomorrowMorning(now: number, timeZone = getLocalTimeZone()): number {
  return atHour(fromAbsolute(now, timeZone).add({ days: 1 }), 9)
    .toDate()
    .getTime();
}

/** "Next week": 09:00 the next Monday, a week ahead when today is Monday. */
export function nextWeekMorning(now: number, timeZone = getLocalTimeZone()): number {
  const today = fromAbsolute(now, timeZone);
  // In a locale whose week starts on Monday, Monday is 0.
  const weekday = getDayOfWeek(today, "en-GB");
  return atHour(today.add({ days: 7 - weekday }), 9)
    .toDate()
    .getTime();
}
