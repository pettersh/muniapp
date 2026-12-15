// @vitest-environment node
import type { ReminderRow } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { reminderState } from "../src/reminders/state";
import { formatRowTime, formatTime, formatWhen, localeOf } from "../src/reminders/format";

const now = Date.UTC(2026, 11, 15, 10, 0);
const row = (overrides: Partial<ReminderRow> = {}): ReminderRow => ({
  taskId: "22222222-2222-4222-8222-222222222222",
  remindAt: now + 60_000,
  outcome: null,
  outcomeAt: null,
  updatedAt: 1,
  deletedAt: null,
  ...overrides,
});

describe("reminderState (feature 6 data-model.md, research R14)", () => {
  it("is none without a row, or for a deleted one", () => {
    expect(reminderState(undefined, false, now)).toBe("none");
    expect(reminderState(row({ deletedAt: 5 }), true, now)).toBe("none");
  });

  it("is pending while the time is ahead, waiting or not", () => {
    expect(reminderState(row(), false, now)).toBe("pending");
    expect(reminderState(row(), true, now)).toBe("pending");
  });

  it("is due when the time has passed and nothing waits", () => {
    expect(reminderState(row({ remindAt: now }), false, now)).toBe("due");
  });

  it("is waitingToSend when the time has passed with the change still waiting (FR-028)", () => {
    expect(reminderState(row({ remindAt: now - 1 }), true, now)).toBe("waitingToSend");
  });

  it.each(["sent", "missed", "skipped"] as const)("is the outcome %s once settled", (outcome) => {
    expect(reminderState(row({ outcome, outcomeAt: now }), false, now)).toBe(outcome);
  });
});

describe("reminder times in words (feature 6 contracts/screens.md)", () => {
  const local = (y: number, m: number, d: number, h: number, min = 0) =>
    new Date(y, m - 1, d, h, min).getTime();
  const at = local(2026, 12, 15, 9);

  it("gives the time of day in the language's form", () => {
    expect(formatTime(local(2026, 12, 15, 13, 5), "nb")).toBe(
      new Intl.DateTimeFormat("nb-NO", { hour: "2-digit", minute: "2-digit" }).format(
        local(2026, 12, 15, 13, 5),
      ),
    );
    expect(localeOf("en")).toBe("en-GB");
  });

  it("shows a row's time: today, within 6 days with the weekday, later as a date", () => {
    expect(formatRowTime(local(2026, 12, 15, 10), "en", at)).toBe("10:00");
    expect(formatRowTime(local(2026, 12, 16, 10), "en", at)).toBe("Wed 10:00");
    expect(formatRowTime(local(2026, 12, 21, 10), "en", at)).toBe("Mon 10:00");
    expect(formatRowTime(local(2026, 12, 22, 10), "en", at)).toBe("22 Dec");
    expect(formatRowTime(local(2027, 1, 16, 10), "en", at)).toBe("16 Jan 2027");
  });

  it("writes the moment out for announcements", () => {
    const t = ((key: string, values: Record<string, string>) =>
      key === "reminder.when" ? `${values.date} at ${values.time}` : key) as never;
    expect(formatWhen(local(2026, 12, 16, 10), "en", at, t)).toBe("Wednesday 16 December at 10:00");
  });
});
