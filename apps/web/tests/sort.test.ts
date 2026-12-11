import type { TaskRow } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { compareManual, sortTasks } from "../src/store/sort";
import { serverTask } from "./store-support";

const list = "00000000-0000-4000-8000-0000000000aa";
const task = (id: number, overrides: Partial<TaskRow>) =>
  serverTask({
    id: `00000000-0000-4000-8000-${id.toString().padStart(12, "0")}`,
    listId: list,
    ...overrides,
  });

const titles = (tasks: { title: string }[]) => tasks.map((t) => t.title);

describe("sorting tasks (FR-018, research R7 and R16)", () => {
  it("manual: by sort key as plain text, then by ID", () => {
    const tasks = [
      task(3, { title: "c", sortKey: "a1" }),
      task(2, { title: "b", sortKey: "a1" }),
      task(1, { title: "a", sortKey: "Zz" }),
      task(4, { title: "d", sortKey: "a0V" }),
    ];
    // "Z" < "a" in plain text, as fractional-indexing expects.
    expect(titles(sortTasks(tasks, "manual", "en"))).toEqual(["a", "d", "b", "c"]);
    expect(compareManual(tasks[0]!, tasks[0]!)).toBe(0);
  });

  it("alphabetical: in the language's order, ignoring case, with numbers in order", () => {
    const tasks = [
      task(1, { title: "Ål", sortKey: "a0" }),
      task(2, { title: "øl", sortKey: "a1" }),
      task(3, { title: "Æble", sortKey: "a2" }),
      task(4, { title: "zebra", sortKey: "a3" }),
      task(5, { title: "Item 10", sortKey: "a4" }),
      task(6, { title: "item 9", sortKey: "a5" }),
    ];
    expect(titles(sortTasks(tasks, "alphabetical", "nb"))).toEqual([
      "item 9",
      "Item 10",
      "zebra",
      "Æble",
      "øl",
      "Ål",
    ]);
    // English puts the Norwegian letters among the others.
    expect(titles(sortTasks(tasks, "alphabetical", "en")).at(-1)).toBe("zebra");
  });

  it("alphabetical: equal titles keep the manual order", () => {
    const tasks = [
      task(1, { title: "milk", sortKey: "a2" }),
      task(2, { title: "Milk", sortKey: "a1" }),
    ];
    expect(sortTasks(tasks, "alphabetical", "en").map((t) => t.sortKey)).toEqual(["a1", "a2"]);
  });

  it("due date: earliest first, tasks without a date last, ties in manual order", () => {
    const tasks = [
      task(1, { title: "none", sortKey: "a0", dueDate: null }),
      task(2, { title: "late", sortKey: "a1", dueDate: "2026-12-20" }),
      task(3, { title: "soon b", sortKey: "a3", dueDate: "2026-12-12" }),
      task(4, { title: "soon a", sortKey: "a2", dueDate: "2026-12-12" }),
      task(5, { title: "none 2", sortKey: "a4", dueDate: null }),
    ];
    expect(titles(sortTasks(tasks, "due_date", "en"))).toEqual([
      "soon a",
      "soon b",
      "late",
      "none",
      "none 2",
    ]);
  });

  it("important first, then manual order", () => {
    const tasks = [
      task(1, { title: "a", sortKey: "a0" }),
      task(2, { title: "b", sortKey: "a1", important: true }),
      task(3, { title: "c", sortKey: "a2" }),
      task(4, { title: "d", sortKey: "a3", important: true }),
    ];
    expect(titles(sortTasks(tasks, "important", "en"))).toEqual(["b", "d", "a", "c"]);
  });
});
