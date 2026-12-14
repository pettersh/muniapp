import { translations } from "@muni/shared";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { addDays, todayIso } from "../src/lists/dates";
import { db } from "../src/store/db";
import { addMember, listsApi, ola, pullWithPeople, seed } from "./lists-support";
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
    expect(screen.getByRole("link", { name: en["common.back"] }).getAttribute("href")).toBe(
      `/lists/${list.id}`,
    );
  });

  it("has no Save button: the title saves by itself (feature 3b FR-026)", async () => {
    await openTask();
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
  });

  it("saves the title when the field loses focus", async () => {
    const { taskId, api } = await openTask();
    await userEvent.clear(titleField());
    await userEvent.type(titleField(), "Oat milk");
    await userEvent.tab();
    await waitFor(async () => expect((await db.tasks.get(taskId))!.title).toBe("Oat milk"));
    await waitFor(() =>
      expect(api.pushed()).toEqual([
        expect.objectContaining({ type: "task.update", taskId, title: "Oat milk" }),
      ]),
    );
  });

  it("saves the title on Enter, and keeps the focus in the field", async () => {
    const { taskId } = await openTask();
    await userEvent.clear(titleField());
    await userEvent.type(titleField(), "Oat milk{Enter}");
    await waitFor(async () => expect((await db.tasks.get(taskId))!.title).toBe("Oat milk"));
    expect(document.activeElement).toBe(titleField());
  });

  it("saves the title when going back with the arrow", async () => {
    const { taskId, list, api } = await openTask();
    await userEvent.clear(titleField());
    await userEvent.type(titleField(), "Oat milk");
    await userEvent.click(screen.getByRole("link", { name: en["common.back"] }));
    await waitFor(() => expect(current.location).toBe(`/lists/${list.id}`));
    await waitFor(async () => expect((await db.tasks.get(taskId))!.title).toBe("Oat milk"));
    expect(await screen.findByRole("link", { name: "Oat milk" })).toBeTruthy();
    // The field lost focus and the page closed: the title is sent once, not twice.
    await waitFor(() => expect(api.pushed().length).toBeGreaterThan(0));
    expect(api.pushed().filter((c) => c.type === "task.update")).toHaveLength(1);
    expect(await db.outbox.count()).toBe(0);
  });

  it("saves the title when the page closes another way, such as the device's back button", async () => {
    const { taskId } = await openTask();
    await userEvent.clear(titleField());
    await userEvent.type(titleField(), "Oat milk");
    cleanup();
    await waitFor(async () => expect((await db.tasks.get(taskId))!.title).toBe("Oat milk"));
  });

  it("sends nothing when the title did not change", async () => {
    const { api } = await openTask();
    await userEvent.click(titleField());
    await userEvent.type(titleField(), " {Backspace}");
    await userEvent.tab();
    await userEvent.click(titleField());
    await userEvent.keyboard("{Enter}");
    // Wait for the first pull, then check that nothing was queued.
    await waitFor(() =>
      expect(api.calls.some((c) => c.path.startsWith("/api/sync/pull"))).toBe(true),
    );
    expect(await db.outbox.count()).toBe(0);
    expect(api.pushed()).toEqual([]);
  });

  it("does not save an empty title: the old one comes back, and the reader says why", async () => {
    const { taskId } = await openTask();
    await userEvent.clear(titleField());
    await userEvent.type(titleField(), "   ");
    await userEvent.tab();
    await waitFor(() => expect((titleField() as HTMLInputElement).value).toBe("Milk"));
    expect((await db.tasks.get(taskId))!.title).toBe("Milk");
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["taskPage.titleEmpty"]),
    );
  });

  it("refuses a title of 256 code points with a message, and saves one of 255", async () => {
    const { taskId } = await openTask();
    await userEvent.clear(titleField());
    await userEvent.click(titleField());
    await userEvent.paste("😀".repeat(256));
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("alert").textContent).toBe(en["validation.taskTitle.tooLong"]);
    expect(titleField().getAttribute("aria-invalid")).toBe("true");
    expect((await db.tasks.get(taskId))!.title).toBe("Milk");

    await userEvent.clear(titleField());
    await userEvent.click(titleField());
    await userEvent.paste("😀".repeat(255));
    await userEvent.keyboard("{Enter}");
    await waitFor(async () => expect((await db.tasks.get(taskId))!.title).toBe("😀".repeat(255)));
    expect(screen.getByRole("alert").textContent).toBe("");
  });

  it("sets the due date with a shortcut, and removes it", async () => {
    const { taskId, api } = await openTask();
    await userEvent.click(screen.getByRole("button", { name: en["icons.dueDate"] }));
    await userEvent.click(await screen.findByRole("button", { name: en["dueShortcut.tomorrow"] }));
    await waitFor(async () =>
      expect((await db.tasks.get(taskId))!.dueDate).toBe(addDays(todayIso(), 1)),
    );
    await waitFor(() => expect(document.querySelector(".due")?.textContent).toMatch(/^Due /));
    // The control says the date too.
    expect(screen.getByRole("button", { name: /^Due date: Due / })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: en["taskPage.removeDate"] }));
    await waitFor(async () => expect((await db.tasks.get(taskId))!.dueDate).toBeNull());
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: en["taskPage.removeDate"] })).toBeNull(),
    );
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
    await userEvent.click(screen.getByRole("button", { name: en["icons.dueDate"] }));
    const grid = await screen.findByRole("grid");
    // The 15th of the month shown.
    const day = within(grid)
      .getAllByRole("button")
      .find((button) => button.textContent === "15" && !button.hasAttribute("aria-disabled"))!;
    await userEvent.click(day);
    await waitFor(async () => expect((await db.tasks.get(taskId))!.dueDate).toMatch(/-15$/));
  });

  it("marks the task important with the star, and announces it", async () => {
    const { taskId } = await openTask();
    const important = screen.getByRole("button", { name: en["taskPage.importantLabel"] });
    expect(important.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(important);
    await waitFor(async () => expect((await db.tasks.get(taskId))!.important).toBe(true));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: en["taskPage.importantLabel"] })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("“Milk” marked as important"),
    );
  });

  it("deletes the task after asking, and goes back to the list", async () => {
    const { taskId, list } = await openTask();
    await userEvent.click(screen.getByRole("button", { name: en["icons.deleteTask"] }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete “Milk”?" });
    await userEvent.click(within(dialog).getByRole("button", { name: en["task.delete.confirm"] }));
    await waitFor(() => expect(current.location).toBe(`/lists/${list.id}`));
    expect((await db.tasks.get(taskId))!.deletedAt).not.toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["task.deleted"]),
    );
    expect(screen.queryByRole("button", { name: /^undo$/i })).toBeNull();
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

describe("the task page in a shared list (feature 4, US2)", () => {
  const people = [{ id: kari.id, name: kari.displayName }, ola];

  async function openShared(
    task: { title: string; createdBy?: string; completedAt?: number; completedBy?: string },
    others: Array<{ id: string; name: string; deleted?: boolean }> = [ola],
  ) {
    const api = listsApi({
      "GET /api/sync/pull": pullWithPeople([{ id: kari.id, name: kari.displayName }, ...others]),
    });
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [task] }]);
    await db.people.put({ id: kari.id, name: kari.displayName, deleted: false });
    for (const person of others) await addMember(list.id, person);
    const taskId = tasks[0]!.id;
    await renderApp(`/lists/${list.id}/tasks/${taskId}`);
    await screen.findByRole("heading", { level: 1, name: task.title });
    return { api, list, taskId };
  }

  it("says who added the task and who completed it, and when (FR-029, FR-031)", async () => {
    // Yesterday: the device keeps completed tasks for 30 days.
    const completedAt = Date.now() - 24 * 60 * 60 * 1000;
    const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(
      completedAt,
    );
    await openShared({ title: "Milk", createdBy: ola.id, completedAt, completedBy: kari.id });
    expect(await screen.findByText("Added by Ola Hansen")).toBeTruthy();
    expect(await screen.findByText(`Completed by ${kari.displayName} ${date}`)).toBeTruthy();
  });

  it("does not say who added the task in a list with only its owner", async () => {
    listsApi({ "GET /api/sync/pull": pullWithPeople(people) });
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await db.people.bulkPut(people.map((p) => ({ ...p, deleted: false })));
    await renderApp(`/lists/${list.id}/tasks/${tasks[0]!.id}`);
    await screen.findByRole("heading", { level: 1, name: "Milk" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/Added by/)).toBeNull();
  });

  it("says 'Deleted user' for a deleted account", async () => {
    const gone = { id: "6f1c0000-0000-4000-8000-000000000009", name: "", deleted: true };
    await openShared({ title: "Milk", createdBy: gone.id }, [ola, gone]);
    expect(await screen.findByText(`Added by ${en["people.deletedUser"]}`)).toBeTruthy();
  });

  it("holds a pulled title while the user edits it, and saves the user's own (FR-028)", async () => {
    const { taskId, api } = await openShared({ title: "Milk" });
    await userEvent.clear(titleField());
    await userEvent.type(titleField(), "Oat milk");
    await act(async () => {
      await db.tasks.update(taskId, { title: "Bread" });
    });
    expect((titleField() as HTMLInputElement).value).toBe("Oat milk");
    await userEvent.tab();
    await waitFor(async () => expect((await db.tasks.get(taskId))!.title).toBe("Oat milk"));
    await waitFor(() =>
      expect(api.pushed()).toEqual([
        expect.objectContaining({ type: "task.update", taskId, title: "Oat milk" }),
      ]),
    );
  });

  it("shows a pulled title at once while the field still holds the old one, and sends nothing", async () => {
    const { taskId, api } = await openShared({ title: "Milk" });
    await userEvent.click(titleField());
    await userEvent.type(titleField(), "x{Backspace}");
    await act(async () => {
      await db.tasks.update(taskId, { title: "Bread" });
    });
    await waitFor(() => expect((titleField() as HTMLInputElement).value).toBe("Bread"));
    // The pulled change is not announced (research R10).
    expect(screen.getByTestId("announcer").textContent).toBe("");
    await userEvent.tab();
    await waitFor(() =>
      expect(api.calls.some((c) => c.path.startsWith("/api/sync/pull"))).toBe(true),
    );
    expect((await db.tasks.get(taskId))!.title).toBe("Bread");
    expect(await db.outbox.count()).toBe(0);
    expect(api.pushed()).toEqual([]);
  });
});

describe("My Day on the task page (feature 5 FR-002, FR-010)", () => {
  it("adds to and removes from My Day with the toggle, and announces it", async () => {
    const { api, taskId } = await openTask();
    const toggle = screen.getByRole("button", { name: en["task.addToMyDay"] });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(toggle);
    const added = await screen.findByRole("button", { name: en["task.addedToMyDay"] });
    expect(added.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("announcer").textContent).toBe("“Milk” added to My Day");
    expect(await db.myDay.get(taskId)).toMatchObject({ date: todayIso(), deletedAt: null });
    await userEvent.click(added);
    expect(await screen.findByRole("button", { name: en["task.addToMyDay"] })).toBeTruthy();
    expect(screen.getByTestId("announcer").textContent).toBe("“Milk” removed from My Day");
    await waitFor(() =>
      expect(api.pushed().map((change) => change.type)).toEqual(["myDay.add", "myDay.remove"]),
    );
  });

  it("puts the toggle above the due date, as in Microsoft To Do", async () => {
    await openTask();
    const toggle = screen.getByRole("button", { name: en["task.addToMyDay"] });
    const due = screen.getByRole("button", { name: en["icons.dueDate"] });
    expect(toggle.compareDocumentPosition(due) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["my-day", "/my-day"],
    ["important", "/important"],
    ["planned", "/planned"],
  ])("goes back to the page named by ?from=%s", async (from, target) => {
    listsApi();
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp(`/lists/${list.id}/tasks/${tasks[0]!.id}?from=${from}`);
    await screen.findByRole("heading", { level: 1, name: "Milk" });
    expect(screen.getByRole("link", { name: en["common.back"] }).getAttribute("href")).toBe(target);
  });

  it("goes back to the list when ?from= is unknown", async () => {
    listsApi();
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp(`/lists/${list.id}/tasks/${tasks[0]!.id}?from=elsewhere`);
    await screen.findByRole("heading", { level: 1, name: "Milk" });
    expect(screen.getByRole("link", { name: en["common.back"] }).getAttribute("href")).toBe(
      `/lists/${list.id}`,
    );
  });
});
