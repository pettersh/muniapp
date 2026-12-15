// @vitest-environment node
import { describe, expect, it } from "vitest";
import { laterToday, nextWeekMorning, tomorrowMorning } from "../src/reminders/times";

/**
 * The quick pick times (feature 6 research R13), in Europe/Oslo, so they are tested across
 * midnight, Mondays, month ends and both summer time nights whatever the machine's zone.
 */
const zone = "Europe/Oslo";
/** A moment from Oslo's local time, as "2026-12-15T10:20". */
const oslo = (local: string): number => {
  // Oslo is UTC+1 in winter and UTC+2 in summer; find the offset that gives the local time back.
  for (const offset of [1, 2]) {
    const guess = Date.parse(`${local}:00Z`) - offset * 3600_000;
    if (show(guess) === local) return guess;
  }
  throw new Error(`no such local time: ${local}`);
};
const show = (ms: number): string =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(ms)
    .replace(" ", "T");

describe("Later today", () => {
  it("is the next whole hour at least 3 hours ahead", () => {
    expect(show(laterToday(oslo("2026-12-15T10:00"), zone)!)).toBe("2026-12-15T13:00");
    expect(show(laterToday(oslo("2026-12-15T10:20"), zone)!)).toBe("2026-12-15T14:00");
    expect(show(laterToday(oslo("2026-12-15T10:59"), zone)!)).toBe("2026-12-15T14:00");
  });

  it("can be 23:00, and is left out after that", () => {
    expect(show(laterToday(oslo("2026-12-15T20:00"), zone)!)).toBe("2026-12-15T23:00");
    expect(laterToday(oslo("2026-12-15T20:01"), zone)).toBeNull();
    expect(laterToday(oslo("2026-12-15T23:30"), zone)).toBeNull();
  });

  it("counts real hours on the night summer time starts", () => {
    // 29 March 2026: 02:00 becomes 03:00, so 3 hours after 00:30 is 04:30.
    expect(show(laterToday(oslo("2026-03-29T00:30"), zone)!)).toBe("2026-03-29T05:00");
  });
});

describe("Tomorrow", () => {
  it("is 09:00 the next day, across a month end and a year end", () => {
    expect(show(tomorrowMorning(oslo("2026-12-15T10:00"), zone))).toBe("2026-12-16T09:00");
    expect(show(tomorrowMorning(oslo("2026-11-30T23:59"), zone))).toBe("2026-12-01T09:00");
    expect(show(tomorrowMorning(oslo("2026-12-31T00:05"), zone))).toBe("2027-01-01T09:00");
  });

  it("is 09:00 local time across both summer time nights", () => {
    expect(show(tomorrowMorning(oslo("2026-03-28T12:00"), zone))).toBe("2026-03-29T09:00");
    expect(show(tomorrowMorning(oslo("2026-10-24T12:00"), zone))).toBe("2026-10-25T09:00");
  });
});

describe("Next week", () => {
  it("is 09:00 the next Monday", () => {
    // 15 December 2026 is a Tuesday.
    expect(show(nextWeekMorning(oslo("2026-12-15T10:00"), zone))).toBe("2026-12-21T09:00");
    expect(show(nextWeekMorning(oslo("2026-12-20T23:00"), zone))).toBe("2026-12-21T09:00");
  });

  it("is a week ahead when today is Monday, even before 09:00", () => {
    expect(show(nextWeekMorning(oslo("2026-12-14T07:00"), zone))).toBe("2026-12-21T09:00");
  });

  it("keeps 09:00 across the night summer time ends", () => {
    expect(show(nextWeekMorning(oslo("2026-10-22T12:00"), zone))).toBe("2026-10-26T09:00");
  });
});
