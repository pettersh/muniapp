import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { todayIso } from "../src/lists/dates";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { inMyDay } from "./my-day-support";
import { expectNoAxeViolations, renderApp } from "./support";

const en = translations.en;

async function openSheet() {
  const api = listsApi();
  const [{ tasks }] = await seed([
    {
      name: "Groceries",
      tasks: [
        { title: "Pay the bill", dueDate: todayIso(), createdAt: 1 },
        { title: "Rye flour", createdAt: Date.now() },
        { title: "Wheat flour", createdAt: Date.now() - 1000 },
      ],
    },
  ]);
  await renderApp("/my-day");
  const button = await screen.findByRole("button", { name: en["suggestions.button"] });
  await userEvent.click(button);
  const dialog = await screen.findByRole("dialog", { name: en["suggestions.heading"] });
  return { api, tasks, button, dialog };
}

const plus = (title: string) =>
  screen.getByRole("button", { name: en["suggestions.add"].replace("{{title}}", title) });

describe("the suggestions sheet (feature 5 US7, FR-042 to FR-047)", () => {
  it("is on My Day, empty or not (FR-042)", async () => {
    listsApi();
    const [{ tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await inMyDay([{ taskId: tasks[0]!.id }]);
    await renderApp("/my-day");
    await screen.findByRole("link", { name: "Milk" });
    expect(screen.getByRole("button", { name: en["suggestions.button"] })).toBeTruthy();
  });

  it("shows the sections with h3 headings, and each row's controls (FR-043, FR-044)", async () => {
    const { dialog } = await openSheet();
    await waitFor(() =>
      expect(
        within(dialog)
          .getAllByRole("heading", { level: 3 })
          .map((h) => h.textContent),
      ).toEqual([en["suggestions.due"], en["suggestions.recent"]]),
    );
    expect(
      within(dialog).getByRole("heading", { level: 2, name: en["suggestions.heading"] }),
    ).toBeTruthy();
    expect(within(dialog).getByRole("checkbox", { name: "Rye flour, completed" })).toBeTruthy();
    expect(within(dialog).getAllByText("List: Groceries")).toHaveLength(3);
    expect(within(dialog).getByText(en["task.dueToday"])).toBeTruthy();
    expect(plus("Rye flour")).toBeTruthy();
    // No star and no menu.
    expect(within(dialog).queryByRole("button", { name: /important/ })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /^Options/ })).toBeNull();
  });

  it("adds with the plus, announces, stays open, and moves the focus to the next plus (FR-045)", async () => {
    const { api, tasks, dialog } = await openSheet();
    await waitFor(() => expect(plus("Rye flour")).toBeTruthy());
    await userEvent.click(plus("Rye flour"));
    await waitFor(() =>
      expect(within(dialog).queryByRole("button", { name: /Add “Rye flour”/ })).toBeNull(),
    );
    expect(screen.getByTestId("announcer").textContent).toBe("“Rye flour” added to My Day");
    await waitFor(() => expect(document.activeElement).toBe(plus("Wheat flour")));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((await db.myDay.get(tasks[1]!.id))?.date).toBe(todayIso());
    await waitFor(() =>
      expect(api.pushed()).toEqual([expect.objectContaining({ type: "myDay.add" })]),
    );
  });

  it("moves the focus to the close icon when the last one is added", async () => {
    listsApi();
    await seed([{ name: "Groceries", tasks: [{ title: "Rye flour", createdAt: Date.now() }] }]);
    await renderApp("/my-day");
    await userEvent.click(await screen.findByRole("button", { name: en["suggestions.button"] }));
    await waitFor(() => expect(plus("Rye flour")).toBeTruthy());
    await userEvent.click(plus("Rye flour"));
    expect(await screen.findByText(en["suggestions.empty"])).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: en["suggestions.close"] }),
      ),
    );
  });

  it("completes a task with its circle", async () => {
    const { tasks, dialog } = await openSheet();
    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: "Rye flour, completed" }),
    );
    await waitFor(() => expect(within(dialog).queryByText("Rye flour")).toBeNull());
    expect((await db.tasks.get(tasks[1]!.id))?.completedAt).not.toBeNull();
  });

  it("says when there is nothing to suggest (FR-046)", async () => {
    listsApi();
    await seed([{ name: "Groceries", tasks: [{ title: "Old", createdAt: 1 }] }]);
    await renderApp("/my-day");
    await userEvent.click(await screen.findByRole("button", { name: en["suggestions.button"] }));
    expect(await screen.findByText(en["suggestions.empty"])).toBeTruthy();
  });

  it.each([
    [
      "the close icon",
      async () => userEvent.click(screen.getByRole("button", { name: en["suggestions.close"] })),
    ],
    ["Escape", async () => userEvent.keyboard("{Escape}")],
  ])("closes with %s and returns the focus to the button (FR-047)", async (_, closeIt) => {
    const { button } = await openSheet();
    await closeIt();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    listsApi();
    await seed([{ name: "Groceries", tasks: [{ title: "Rye flour", createdAt: Date.now() }] }]);
    await renderApp("/my-day", [language]);
    const name = translations[language as "en" | "nb"]["suggestions.button"];
    await userEvent.click(await screen.findByRole("button", { name }));
    await screen.findByRole("dialog");
    await screen.findByText("Rye flour");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
