import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayIso } from "../src/lists/dates";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { inMyDay } from "./my-day-support";
import { renderApp } from "./support";

/**
 * The bell and time on task rows (feature 6 FR-011, contracts/screens.md "Task row"), and the
 * "Remind me" chip in the new-task field (FR-009).
 */

const en = translations.en;
/** Tuesday 15 December 2026, 10:20, in the machine's time zone. */
const now = new Date(2026, 11, 15, 10, 20).getTime();
const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.useRealTimers();
});

async function remind(taskId: string, remindAt: number, extra: Record<string, unknown> = {}) {
  await db.reminders.put({
    taskId,
    remindAt,
    outcome: null,
    outcomeAt: null,
    updatedAt: 1,
    deletedAt: null,
    ...extra,
  });
}

const row = (taskId: string) => document.querySelector<HTMLElement>(`[data-task-id="${taskId}"]`)!;

describe("the bell on task rows (FR-011)", () => {
  it("shows the time on the list page: today, this week, and later as a date", async () => {
    listsApi();
    const [{ list, tasks }] = await seed([
      {
        name: "Groceries",
        tasks: [{ title: "Milk" }, { title: "Bread" }, { title: "Eggs" }, { title: "Tea" }],
      },
    ]);
    await remind(tasks[0]!.id, local(15, 13));
    await remind(tasks[1]!.id, local(16, 9));
    await remind(tasks[2]!.id, local(28, 9));
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("link", { name: "Milk" });
    await waitFor(() => expect(row(tasks[0]!.id).textContent).toContain("13:00"));
    expect(within(row(tasks[0]!.id)).getByText("Reminder 13:00")).toBeTruthy();
    expect(within(row(tasks[1]!.id)).getByText("Reminder Wed 09:00")).toBeTruthy();
    expect(within(row(tasks[2]!.id)).getByText("Reminder 28 Dec")).toBeTruthy();
    expect(row(tasks[3]!.id).querySelector(".reminder-mark")).toBeNull();
  });

  it("shows no bell for a settled, removed or passed reminder", async () => {
    listsApi();
    const [{ list, tasks }] = await seed([
      { name: "Groceries", tasks: [{ title: "Milk" }, { title: "Bread" }, { title: "Eggs" }] },
    ]);
    await remind(tasks[0]!.id, local(15, 13), { outcome: "sent", outcomeAt: 5 });
    await remind(tasks[1]!.id, local(15, 13), { deletedAt: 5 });
    await remind(tasks[2]!.id, local(15, 9));
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("link", { name: "Milk" });
    for (const task of tasks) expect(row(task.id).querySelector(".reminder-mark")).toBeNull();
  });

  it("shows it on My Day, Important and Planned too", async () => {
    listsApi();
    const [{ tasks }] = await seed([
      {
        name: "Groceries",
        tasks: [{ title: "Milk", important: true, dueDate: todayIso() }],
      },
    ]);
    const taskId = tasks[0]!.id;
    await inMyDay([{ taskId }]);
    await remind(taskId, local(15, 13));
    for (const page of ["/my-day", "/important", "/planned"]) {
      const view = await renderApp(page);
      await screen.findByRole("link", { name: "Milk" });
      await waitFor(() => expect(within(row(taskId)).getByText("Reminder 13:00")).toBeTruthy());
      view.unmount();
    }
  });
});

describe("the Remind me chip (FR-009)", () => {
  it("adds a new task with its reminder, the task first, and clears the chip", async () => {
    const api = listsApi();
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    const field = await screen.findByRole("textbox", { name: en["taskInput.label"] });
    await userEvent.type(field, "Call the bank");
    await userEvent.click(screen.getByRole("button", { name: en["reminder.remindMe"] }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Tomorrow, Wed 09:00" }));
    const chip = await screen.findByRole("button", {
      name: "Reminder: Wednesday 16 December at 09:00",
    });
    expect(chip.textContent).toContain("Wed 09:00");
    await userEvent.type(field, "{Enter}");
    await waitFor(() =>
      expect(api.pushed().map((change) => change.type)).toEqual(["task.create", "reminder.set"]),
    );
    expect(api.pushed()[1]).toMatchObject({ remindAt: local(16, 9) });
    expect(await screen.findByRole("button", { name: en["reminder.remindMe"] })).toBeTruthy();
  });
});
