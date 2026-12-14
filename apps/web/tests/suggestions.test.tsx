import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays } from "../src/lists/dates";
import { TodayProvider, useToday } from "../src/lists/today";
import { db } from "../src/store/db";
import { useSuggestions, type Suggestions } from "../src/store/queries";
import { seed } from "./lists-support";
import { inMyDay } from "./my-day-support";

const day = 24 * 60 * 60 * 1000;
const today = "2026-12-14";
const now = new Date(2026, 11, 14, 9, 0, 0).getTime();

let latest: Suggestions[] | undefined;
function Probe() {
  latest = useSuggestions(useToday(), "en");
  return null;
}

const shown = () =>
  latest?.map(({ section, tasks }) => ({ section, titles: tasks.map((t) => t.task.title) }));

afterEach(() => {
  cleanup();
  latest = undefined;
  vi.useRealTimers();
});

async function setup() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const [{ tasks }] = await seed([
    {
      name: "Groceries",
      tasks: [
        { title: "Call the plumber", createdAt: now - 30 * day },
        { title: "Pay the bill", dueDate: addDays(today, -3), createdAt: now - 30 * day },
        { title: "Bake", dueDate: today, createdAt: now - 30 * day },
        { title: "Rye flour", createdAt: now - 2 * day },
        { title: "Old", createdAt: now - 10 * day },
        { title: "Already", createdAt: now - day },
        { title: "Done", createdAt: now - day, completedAt: now, completedBy: "x" },
        { title: "Gone", createdAt: now - day, deletedAt: now },
        // From yesterday and due: shown once, in the first section.
        { title: "Both", dueDate: today, createdAt: now - day },
      ],
    },
  ]);
  const id = (title: string) => tasks.find((t) => t.title === title)!.id;
  await inMyDay([
    { taskId: id("Call the plumber"), date: addDays(today, -1), addedAt: 1 },
    { taskId: id("Both"), date: addDays(today, -1), addedAt: 2 },
    { taskId: id("Already"), date: today },
    { taskId: id("Done"), date: addDays(today, -1) },
  ]);
  return id;
}

describe("useSuggestions (feature 5 data-model.md Suggestions, FR-043)", () => {
  it("puts each task in the first section it fits, and leaves out the rest", async () => {
    await setup();
    render(
      <TodayProvider>
        <Probe />
      </TodayProvider>,
    );
    await waitFor(() =>
      expect(shown()).toEqual([
        { section: "fromYesterday", titles: ["Both", "Call the plumber"] },
        { section: "due", titles: ["Pay the bill", "Bake"] },
        { section: "recent", titles: ["Rye flour"] },
      ]),
    );
  });

  it("caps Recently added at 20, newest first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    await seed([
      {
        name: "Groceries",
        tasks: Array.from({ length: 25 }, (_, i) => ({
          title: `T${i}`,
          createdAt: now - i * 1000,
        })),
      },
    ]);
    render(
      <TodayProvider>
        <Probe />
      </TodayProvider>,
    );
    await waitFor(() => expect(shown()?.[0]?.titles).toHaveLength(20));
    expect(shown()?.[0]?.titles.slice(0, 2)).toEqual(["T0", "T1"]);
  });

  it("leaves out sections without tasks", async () => {
    await seed([{ name: "Groceries", tasks: [] }]);
    render(<Probe />);
    await waitFor(() => expect(shown()).toEqual([]));
  });

  it("works out a new day after midnight (FR-048, SC-014)", async () => {
    const id = await setup();
    render(
      <TodayProvider>
        <Probe />
      </TodayProvider>,
    );
    await waitFor(() => expect(shown()?.[0]?.section).toBe("fromYesterday"));
    // Today's entry becomes yesterday's.
    vi.setSystemTime(now + day);
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() =>
      expect(shown()?.[0]).toEqual({ section: "fromYesterday", titles: ["Already"] }),
    );
    expect(id("Already")).toBeDefined();
  });

  it("drops a task added to today's My Day", async () => {
    const id = await setup();
    render(
      <TodayProvider>
        <Probe />
      </TodayProvider>,
    );
    await waitFor(() => expect(shown()).toHaveLength(3));
    await db.myDay.put({
      taskId: id("Rye flour"),
      date: today,
      addedAt: 9,
      updatedAt: 9,
      deletedAt: null,
    });
    await waitFor(() => expect(shown()?.map((s) => s.section)).toEqual(["fromYesterday", "due"]));
  });
});
