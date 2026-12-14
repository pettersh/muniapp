import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { addDays, todayIso } from "../src/lists/dates";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { expectNoAxeViolations, renderApp } from "./support";

const en = translations.en;

async function openList(name = "Groceries", color: "green" | "blue" = "green") {
  listsApi();
  const [{ list }] = await seed([{ name, color }]);
  await renderApp(`/lists/${list.id}`);
  await screen.findByRole("heading", { level: 1, name });
  return list;
}

const field = () => screen.getByRole("textbox", { name: en["taskInput.label"] });
const titles = () =>
  Array.from(document.querySelectorAll(".tasks .task-title")).map((el) => el.textContent);

describe("the list page (US1)", () => {
  it("adds a task on Enter, empties the field and keeps the focus there", async () => {
    await openList();
    await userEvent.click(field());
    await userEvent.keyboard("Milk{Enter}");
    await waitFor(() => expect(titles()).toEqual(["Milk"]));
    expect((field() as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(field());

    // Tasks with nothing but Enter between them (SC-002), each at the top (feature 3b FR-014).
    await userEvent.keyboard("A{Enter}B{Enter}C{Enter}");
    await waitFor(() => expect(titles()).toEqual(["C", "B", "A", "Milk"]));
    expect(document.activeElement).toBe(field());
  });

  it("puts a new task at the top, and scrolls it into view (feature 3b FR-014, FR-015)", async () => {
    listsApi();
    const [{ list }] = await seed([
      { name: "Groceries", tasks: [{ title: "Eggs" }, { title: "Jam" }, { title: "Tea" }] },
    ]);
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.textContent ?? "");
    };
    await renderApp(`/lists/${list.id}`);
    await waitFor(() => expect(titles()).toEqual(["Eggs", "Jam", "Tea"]));
    await userEvent.click(field());
    await userEvent.keyboard("Milk{Enter}");
    await userEvent.keyboard("Bread{Enter}");
    await waitFor(() => expect(titles()).toEqual(["Bread", "Milk", "Eggs", "Jam", "Tea"]));
    expect((field() as HTMLInputElement).value).toBe("");
    expect(document.activeElement).toBe(field());
    await waitFor(() => expect(scrolled.some((text) => text.includes("Bread"))).toBe(true));
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("puts a new task in its place by the sort, when the list is not sorted manually", async () => {
    listsApi();
    const [{ list }] = await seed([
      {
        name: "Groceries",
        taskSort: "alphabetical",
        tasks: [{ title: "Apples" }, { title: "Tea" }],
      },
    ]);
    await renderApp(`/lists/${list.id}`);
    await waitFor(() => expect(titles()).toEqual(["Apples", "Tea"]));
    await userEvent.click(field());
    await userEvent.keyboard("Milk{Enter}");
    await waitFor(() => expect(titles()).toEqual(["Apples", "Milk", "Tea"]));
  });

  it("adds nothing for an empty or spaces-only title, and says nothing", async () => {
    await openList();
    await userEvent.click(field());
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("   {Enter}");
    expect(await db.tasks.count()).toBe(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses a title of 256 code points with a message", async () => {
    await openList();
    await userEvent.click(field());
    await userEvent.paste("😀".repeat(256));
    await userEvent.keyboard("{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe(en["validation.taskTitle.tooLong"]);
    expect(await db.tasks.count()).toBe(0);
  });

  it("sets a due date on the new task with the shortcut", async () => {
    await openList();
    // A chip below the field, as in Microsoft To Do; its name is its text.
    const chip = screen.getByRole("button", { name: en["taskInput.setDueDate"] });
    expect(chip.textContent).toBe(en["taskInput.setDueDate"]);
    await userEvent.click(chip);
    await userEvent.click(await screen.findByRole("button", { name: en["dueShortcut.tomorrow"] }));
    // The chip now says the date, and the focus is back in the field.
    await waitFor(() => expect(document.activeElement).toBe(field()));
    const dated = screen.getByRole("button", { name: new RegExp(`^${en["icons.dueDate"]}: `) });
    expect(dated.getAttribute("aria-label")).toContain(dated.textContent);
    await userEvent.keyboard("Bread{Enter}");
    await waitFor(async () =>
      expect((await db.tasks.toArray()).map((task) => task.dueDate)).toEqual([
        addDays(todayIso(), 1),
      ]),
    );
    // The date is for that one task.
    expect(screen.getByRole("button", { name: en["taskInput.setDueDate"] })).toBeTruthy();
  });

  it("shows due dates in text, and overdue in words and a symbol", async () => {
    listsApi();
    const [{ list }] = await seed([
      {
        name: "Groceries",
        tasks: [
          { title: "Late", dueDate: addDays(todayIso(), -2) },
          { title: "Now", dueDate: todayIso() },
        ],
      },
    ]);
    await renderApp(`/lists/${list.id}`);
    const late = (await screen.findByText("Late")).closest(".task") as HTMLElement;
    expect(within(late).getByText(/^Overdue: /)).toBeTruthy();
    expect(late.querySelector(".due-symbol")?.getAttribute("aria-hidden")).toBe("true");
    const now = screen.getByText("Now").closest(".task") as HTMLElement;
    expect(within(now).getByText(en["task.dueToday"])).toBeTruthy();
  });

  it("puts the list's color on the page, for the title and its icons", async () => {
    await openList("Work", "green");
    const page = screen.getByRole("heading", { level: 1 }).closest(".page-list") as HTMLElement;
    expect(page.getAttribute("style")).toContain("--list-color: var(--color-list-green)");
    expect(screen.getByRole("button", { name: en["icons.addTask"] }).className).toContain(
      "task-input-submit",
    );
  });

  it("shows the title in the bar, between the arrow and the menu, as in Microsoft To Do", async () => {
    await openList("Work");
    const bar = screen.getByRole("heading", { level: 1, name: "Work" }).parentElement!;
    expect(bar.className).toBe("page-bar");
    const order = [...bar.children].map(
      (child) => child.getAttribute("aria-label") ?? child.tagName.toLowerCase(),
    );
    expect(order).toEqual([en["common.back"], "h1", "div"]);
    expect(within(bar).getByRole("button", { name: en["icons.listMenu"] })).toBeTruthy();
  });

  it("shows 'not found' for a list that is not on the device", async () => {
    listsApi();
    await seed([]);
    await renderApp("/lists/00000000-0000-4000-8000-00000000ffff");
    expect(
      await screen.findByRole("heading", { level: 1, name: en["list.notFound.title"] }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: en["common.back"] }).getAttribute("href")).toBe("/");
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s", async (language) => {
    listsApi();
    const [{ list }] = await seed([
      {
        name: "Groceries",
        tasks: [{ title: "Milk", dueDate: todayIso(), important: true }, { title: "Eggs" }],
      },
    ]);
    await renderApp(`/lists/${list.id}`, [language]);
    await screen.findByText("Milk");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
