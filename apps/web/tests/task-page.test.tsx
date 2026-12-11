import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { addDays, todayIso } from "../src/lists/dates";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { current, expectNoAxeViolations, kari, renderApp } from "./support";

const en = translations.en;

async function openTask(task: { title: string; dueDate?: string | null } = { title: "Milk" }) {
  const api = listsApi();
  const [{ list, tasks }] = await seed([{ name: "Groceries", color: "teal", tasks: [task] }]);
  const taskId = tasks[0]!.id;
  await renderApp(`/lists/${list.id}/tasks/${taskId}`);
  await screen.findByRole("heading", { level: 1, name: task.title });
  return { api, list, taskId };
}

const titleField = () => screen.getByRole("textbox", { name: en["taskPage.titleLabel"] });

describe("the task page (US5)", () => {
  it("opens from the task's title in the list", async () => {
    listsApi();
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp(`/lists/${list.id}`);
    await userEvent.click(await screen.findByRole("link", { name: "Milk" }));
    expect(current.location).toBe(`/lists/${list.id}/tasks/${tasks[0]!.id}`);
    const heading = await screen.findByRole("heading", { level: 1, name: "Milk" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole("link", { name: "Back to Groceries" })).toBeTruthy();
  });

  it("saves a title of 255 code points, and refuses 256 and an empty one", async () => {
    const { taskId } = await openTask();
    const save = () =>
      userEvent.click(screen.getByRole("button", { name: en["taskPage.saveTitle"] }));

    await userEvent.clear(titleField());
    await userEvent.click(titleField());
    await userEvent.paste("😀".repeat(256));
    await save();
    expect(screen.getByRole("alert").textContent).toBe(en["validation.taskTitle.tooLong"]);
    expect(titleField().getAttribute("aria-invalid")).toBe("true");

    await userEvent.clear(titleField());
    await save();
    expect(screen.getByRole("alert").textContent).toBe(en["validation.taskTitle.empty"]);
    expect((await db.tasks.get(taskId))!.title).toBe("Milk");

    await userEvent.click(titleField());
    await userEvent.paste("😀".repeat(255));
    await userEvent.keyboard("{Enter}");
    await waitFor(async () => expect((await db.tasks.get(taskId))!.title).toBe("😀".repeat(255)));
    expect(screen.getByRole("alert").textContent).toBe("");
    expect(await screen.findByText(en["taskPage.saved"])).toBeTruthy();
  });

  it("sets the due date with a shortcut, and removes it", async () => {
    const { taskId, api } = await openTask();
    expect(screen.getByText(en["dueShortcut.none"])).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: en["dueShortcut.pick"] }));
    await userEvent.click(await screen.findByRole("button", { name: en["dueShortcut.tomorrow"] }));
    await waitFor(async () =>
      expect((await db.tasks.get(taskId))!.dueDate).toBe(addDays(todayIso(), 1)),
    );
    await waitFor(() => expect(document.querySelector(".due")?.textContent).toMatch(/^Due /));

    await userEvent.click(screen.getByRole("button", { name: en["taskPage.removeDate"] }));
    await waitFor(async () => expect((await db.tasks.get(taskId))!.dueDate).toBeNull());
    expect(screen.queryByRole("button", { name: en["taskPage.removeDate"] })).toBeNull();
    await waitFor(() =>
      expect(
        api
          .pushed()
          .filter((c) => c.type === "task.update")
          .map((c) => (c as { dueDate?: string | null }).dueDate),
      ).toEqual([addDays(todayIso(), 1), null]),
    );
  });

  it("picks a date in the calendar", async () => {
    const { taskId } = await openTask();
    await userEvent.click(screen.getByRole("button", { name: en["dueShortcut.pick"] }));
    const grid = await screen.findByRole("grid");
    // The 15th of the month shown.
    const day = within(grid)
      .getAllByRole("button")
      .find((button) => button.textContent === "15" && !button.hasAttribute("aria-disabled"))!;
    await userEvent.click(day);
    await waitFor(async () => expect((await db.tasks.get(taskId))!.dueDate).toMatch(/-15$/));
  });

  it("marks the task important with the switch, and announces it", async () => {
    const { taskId } = await openTask();
    const important = screen.getByRole("switch", { name: en["taskPage.importantLabel"] });
    await userEvent.click(important);
    await waitFor(async () => expect((await db.tasks.get(taskId))!.important).toBe(true));
    await waitFor(() =>
      expect(
        (screen.getByRole("switch", { name: en["taskPage.importantLabel"] }) as HTMLInputElement)
          .checked,
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("“Milk” marked as important"),
    );
  });

  it("deletes the task after asking, and goes back to the list", async () => {
    const { taskId, list } = await openTask();
    await userEvent.click(screen.getByRole("button", { name: en["taskPage.delete"] }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete “Milk”?" });
    await userEvent.click(within(dialog).getByRole("button", { name: en["task.delete.confirm"] }));
    await waitFor(() => expect(current.location).toBe(`/lists/${list.id}`));
    expect((await db.tasks.get(taskId))!.deletedAt).not.toBeNull();
    expect(screen.getByTestId("undo-toast").textContent).toContain(en["task.deleted"]);
  });

  it("shows 'not found' for a task that is not on the device", async () => {
    listsApi();
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}/tasks/00000000-0000-4000-8000-00000000ffff`);
    expect(
      await screen.findByRole("heading", { level: 1, name: en["taskPage.notFound.title"] }),
    ).toBeTruthy();
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s", async (language) => {
    listsApi(undefined, { ...kari, language: language as "nb" | "en" });
    const [{ list, tasks }] = await seed([
      { name: "Groceries", tasks: [{ title: "Milk", dueDate: todayIso() }] },
    ]);
    await renderApp(`/lists/${list.id}/tasks/${tasks[0]!.id}`, [language]);
    await screen.findByRole("heading", { level: 1, name: "Milk" });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
