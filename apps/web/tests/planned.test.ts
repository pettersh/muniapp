// @vitest-environment node
import { describe, expect, it } from "vitest";
import { plannedGroup } from "../src/lists/planned";

describe("plannedGroup (feature 5 data-model.md)", () => {
  it.each([
    ["2026-12-13", "earlier"],
    ["2025-01-01", "earlier"],
    ["2026-12-14", "today"],
    ["2026-12-15", "tomorrow"],
    ["2026-12-16", "thisWeek"],
    ["2026-12-20", "thisWeek"],
    ["2026-12-21", "later"],
    ["2027-03-01", "later"],
  ])("%s on 2026-12-14 is %s", (due, group) => {
    expect(plannedGroup(due, "2026-12-14")).toBe(group);
  });

  it("crosses a month end", () => {
    expect(plannedGroup("2026-12-01", "2026-11-30")).toBe("tomorrow");
    expect(plannedGroup("2026-12-06", "2026-11-30")).toBe("thisWeek");
    expect(plannedGroup("2026-12-07", "2026-11-30")).toBe("later");
  });

  it("crosses a year end", () => {
    expect(plannedGroup("2027-01-01", "2026-12-31")).toBe("tomorrow");
    expect(plannedGroup("2027-01-06", "2026-12-31")).toBe("thisWeek");
    expect(plannedGroup("2027-01-07", "2026-12-31")).toBe("later");
    expect(plannedGroup("2026-12-30", "2026-12-31")).toBe("earlier");
  });

  it("knows the leap day", () => {
    expect(plannedGroup("2028-02-29", "2028-02-28")).toBe("tomorrow");
    expect(plannedGroup("2028-03-01", "2028-02-28")).toBe("thisWeek");
    expect(plannedGroup("2028-03-05", "2028-02-28")).toBe("thisWeek");
    expect(plannedGroup("2028-03-06", "2028-02-28")).toBe("later");
  });
});
