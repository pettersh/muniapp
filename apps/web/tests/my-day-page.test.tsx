import { translations } from "@muni/shared";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, todayIso } from "../src/lists/dates";
import { formatMyDayDate } from "../src/pages/my-day-page";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { inMyDay } from "./my-day-support";
import { current, expectNoAxeViolations, renderApp } from "./support";

const en = translations.en;

async function twoLists() {
  const [groceries, home] = await seed([
    { name: "Groceries", tasks: [{ title: "Buy coffee" }, { title: "Milk" }] },
    { name: "Home", tasks: [{ title: "Call the plumber" }] },
  ]);
  return { groceries, home: home! };
}

const titles = (root: HTMLElement = document.body) =>
  Array.from(root.querySelectorAll(".task-title")).map((el) => el.textContent);

afterEach(() => vi.useRealTimers());

describe("the My Day page (feature 5 US1, contracts/screens.md)", () => {
  it.each([
    ["en", "My Day"],
    ["nb", "Min dag"],
  ] as const)(
    "shows the title below the bar and today's date in %s (FR-007)",
    async (lang, name) => {
      listsApi();
      await seed([]);
      await renderApp("/my-day", [lang]);
      const heading = await screen.findByRole("heading", { level: 1, name });
      expect(heading.className).toContain("page-title-below");
      expect(screen.getByText(formatMyDayDate(todayIso(), lang))).toBeTruthy();
      expect(formatMyDayDate("2026-12-14", "en")).toBe("Monday 14 December");
      expect(formatMyDayDate("2026-12-14", "nb")).toBe("mandag 14. desember");
    },
  );

  it("shows the newest added first, each with its list's name (FR-008)", async () => {
    listsApi();
    const { groceries, home } = await twoLists();
    await inMyDay([
      { taskId: groceries.tasks[0]!.id, addedAt: 1 },
      { taskId: home.tasks[0]!.id, addedAt: 2 },
    ]);
    await renderApp("/my-day");
    await waitFor(() => expect(titles()).toEqual(["Call the plumber", "Buy coffee"]));
    const rows = document.querySelectorAll(".task");
    expect(rows[0]!.querySelector(".task-list-name")?.textContent).toContain("Home");
    expect(rows[1]!.querySelector(".task-list-name")?.textContent).toContain("Groceries");
    // The full name for screen readers.
    expect(within(rows[0] as HTMLElement).getByText("List: Home")).toBeTruthy();
    // No sun mark on My Day itself.
    expect(screen.queryByRole("img", { name: en["task.inMyDay"] })).toBeNull();
  });

  it("leaves out entries of other days, removed ones, and deleted tasks", async () => {
    listsApi();
    const { groceries, home } = await twoLists();
    await inMyDay([
      { taskId: groceries.tasks[0]!.id, date: addDays(todayIso(), -1) },
      { taskId: groceries.tasks[1]!.id, deletedAt: 5 },
      { taskId: home.tasks[0]!.id },
    ]);
    await db.tasks.update(home.tasks[0]!.id, { deletedAt: 9 });
    await renderApp("/my-day");
    expect(await screen.findByText(en["myDay.empty"])).toBeTruthy();
    expect(titles()).toEqual([]);
  });

  it("opens a task with ?from=my-day, and back returns to My Day (FR-010)", async () => {
    listsApi();
    const { groceries } = await twoLists();
    const task = groceries.tasks[0]!;
    await inMyDay([{ taskId: task.id }]);
    await renderApp("/my-day");
    await userEvent.click(await screen.findByRole("link", { name: "Buy coffee" }));
    expect(current.location).toBe(`/lists/${groceries.list.id}/tasks/${task.id}?from=my-day`);
    await screen.findByRole("heading", { level: 1, name: "Buy coffee" });
    await userEvent.click(screen.getByRole("link", { name: en["common.back"] }));
    expect(current.location).toBe("/my-day");
  });

  it("shows the empty text and no input field (FR-011, FR-040)", async () => {
    listsApi();
    await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp("/my-day");
    expect(await screen.findByText(en["myDay.empty"])).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: en["suggestions.button"] })).toBeTruthy();
  });

  it("removes a task with its menu, and the task stays in its list (FR-003)", async () => {
    const api = listsApi();
    const { groceries } = await twoLists();
    const task = groceries.tasks[0]!;
    await inMyDay([{ taskId: task.id }]);
    await renderApp("/my-day");
    await userEvent.click(
      await screen.findByRole("button", {
        name: en["task.menu"].replace("{{title}}", "Buy coffee"),
      }),
    );
    await userEvent.click(
      await screen.findByRole("menuitem", { name: en["task.removeFromMyDay"] }),
    );
    expect(await screen.findByText(en["myDay.empty"])).toBeTruthy();
    expect(screen.getByTestId("announcer").textContent).toBe("“Buy coffee” removed from My Day");
    expect(await db.tasks.get(task.id)).toMatchObject({ deletedAt: null });
    await waitFor(() =>
      expect(api.pushed()).toEqual([
        expect.objectContaining({ type: "myDay.remove", taskId: task.id }),
      ]),
    );
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    listsApi();
    const { groceries, home } = await twoLists();
    await inMyDay([{ taskId: groceries.tasks[0]!.id }, { taskId: home.tasks[0]!.id }]);
    await db.tasks.update(home.tasks[0]!.id, { completedAt: Date.now(), completedBy: "x" });
    await renderApp("/my-day", [language]);
    await waitFor(() => expect(titles()).toHaveLength(1));
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("completing in My Day (feature 5 US2, FR-009, FR-013)", () => {
  it("moves a completed task to a collapsed Completed section, and back again", async () => {
    const api = listsApi();
    const { groceries } = await twoLists();
    const task = groceries.tasks[0]!;
    await inMyDay([{ taskId: task.id }]);
    await renderApp("/my-day");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Buy coffee, completed" }));
    const disclosure = await screen.findByRole("button", { name: /Completed/ });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    expect(titles()).toEqual([]);
    // It is completed in its list too.
    expect((await db.tasks.get(task.id))?.completedAt).not.toBeNull();
    await userEvent.click(disclosure);
    await waitFor(() => expect(titles()).toEqual(["Buy coffee"]));
    await userEvent.click(screen.getByRole("checkbox", { name: "Buy coffee, completed" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Completed/ })).toBeNull());
    expect(titles()).toEqual(["Buy coffee"]);
    await waitFor(() =>
      expect(api.pushed().map((c) => c.type)).toEqual(["task.setCompleted", "task.setCompleted"]),
    );
  });

  it("shows the newest completed first, and a completed task added to My Day", async () => {
    listsApi();
    const now = Date.now();
    const [{ tasks }] = await seed([
      {
        name: "Groceries",
        tasks: [
          { title: "Older", completedAt: now - 1000, completedBy: "x" },
          { title: "Newer", completedAt: now, completedBy: "x" },
        ],
      },
    ]);
    await inMyDay(tasks.map((t) => ({ taskId: t.id })));
    await renderApp("/my-day");
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    await waitFor(() => expect(titles()).toEqual(["Newer", "Older"]));
  });
});

describe("a new day (feature 5 US3, FR-015 to FR-017)", () => {
  it("shows the new date and no tasks when the day changes, and the task can be added again", async () => {
    listsApi();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14, 23, 59, 0));
    const { groceries } = await twoLists();
    const task = groceries.tasks[0]!;
    await inMyDay([{ taskId: task.id }]);
    await renderApp("/my-day");
    await waitFor(() => expect(titles()).toEqual(["Buy coffee"]));
    expect(screen.getByText("Monday 14 December")).toBeTruthy();

    vi.setSystemTime(new Date(2026, 11, 15, 0, 0, 30));
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findByText("Tuesday 15 December")).toBeTruthy();
    await waitFor(() => expect(titles()).toEqual([]));
    // The task did not change (FR-017).
    expect(await db.tasks.get(task.id)).toMatchObject({ completedAt: null, deletedAt: null });

    await userEvent.click(screen.getByRole("link", { name: en["common.back"] }));
    expect(await screen.findByRole("link", { name: "My Day, no open tasks" })).toBeTruthy();
    await userEvent.click(await screen.findByRole("link", { name: /^Groceries/ }));
    await userEvent.click(
      await screen.findByRole("button", {
        name: en["task.menu"].replace("{{title}}", "Buy coffee"),
      }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: en["task.addToMyDay"] }));
    await waitFor(async () => expect((await db.myDay.get(task.id))?.date).toBe("2026-12-15"));
  });
});
