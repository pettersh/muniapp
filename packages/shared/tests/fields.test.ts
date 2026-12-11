import { describe, expect, it } from "vitest";
import {
  dueDate,
  isCalendarDate,
  listName,
  sortKey,
  taskSort,
  taskTitle,
  textProblem,
  uuid,
} from "../src/index.js";

describe("listName (data-model.md List.name, FR-006)", () => {
  it.each([
    ["1 code point", "a", "a"],
    ["100 code points", "a".repeat(100), "a".repeat(100)],
    ["100 emoji", "🛒".repeat(100), "🛒".repeat(100)],
    ["trimmed", "  Groceries  ", "Groceries"],
  ])("accepts %s", (_label, input, expected) => {
    expect(listName.parse(input)).toBe(expected);
  });

  it.each([
    ["empty", "", "empty"],
    ["only spaces", "   ", "empty"],
    ["101 code points", "a".repeat(101), "tooLong"],
    ["101 emoji", "🛒".repeat(101), "tooLong"],
  ])("refuses %s", (_label, input, problem) => {
    const result = listName.safeParse(input);
    expect(result.success).toBe(false);
    expect(textProblem(result.error!)).toBe(problem);
  });
});

describe("taskTitle (data-model.md Task.title, FR-008)", () => {
  it.each([
    ["255 code points", "a".repeat(255), "a".repeat(255)],
    ["emoji", "Milk 🥛", "Milk 🥛"],
    ["line breaks as spaces", "Milk\nand\r\nbread\r", "Milk and bread"],
    ["trimmed after line breaks", "\n Milk \n", "Milk"],
  ])("accepts %s", (_label, input, expected) => {
    expect(taskTitle.parse(input)).toBe(expected);
  });

  it.each([
    ["empty", "", "empty"],
    ["only line breaks", "\n\n", "empty"],
    ["256 code points", "a".repeat(256), "tooLong"],
  ])("refuses %s", (_label, input, problem) => {
    const result = taskTitle.safeParse(input);
    expect(result.success).toBe(false);
    expect(textProblem(result.error!)).toBe(problem);
  });
});

describe("dueDate (data-model.md Task.due_date, research R16)", () => {
  it.each(["2026-12-11", "2028-02-29", "2026-01-31"])("accepts %s", (value) => {
    expect(dueDate.safeParse(value).success).toBe(true);
  });

  it.each(["2026-02-30", "2027-02-29", "2026-13-01", "2026-1-1", "2026-12-11T00:00", ""])(
    "refuses %j",
    (value) => {
      expect(isCalendarDate(value)).toBe(false);
      expect(dueDate.safeParse(value).success).toBe(false);
    },
  );
});

describe("taskSort, sortKey and uuid", () => {
  it("accepts the four sort orders, and nothing else", () => {
    for (const value of ["manual", "alphabetical", "due_date", "important"]) {
      expect(taskSort.safeParse(value).success).toBe(true);
    }
    expect(taskSort.safeParse("random").success).toBe(false);
  });

  it("accepts fractional keys of 1–64 characters", () => {
    expect(sortKey.safeParse("a0").success).toBe(true);
    expect(sortKey.safeParse("Zz9").success).toBe(true);
    expect(sortKey.safeParse("a".repeat(64)).success).toBe(true);
    expect(sortKey.safeParse("a".repeat(65)).success).toBe(false);
    expect(sortKey.safeParse("").success).toBe(false);
    expect(sortKey.safeParse("a-0").success).toBe(false);
  });

  it("accepts UUIDs made with crypto.randomUUID", () => {
    expect(uuid.safeParse(crypto.randomUUID()).success).toBe(true);
    expect(uuid.safeParse("list-1").success).toBe(false);
  });
});
