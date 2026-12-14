import { translations, type TaskSort } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { db } from "../src/store/db";
import { addMember, listsApi, ola, seed } from "./lists-support";
import { current, expectNoAxeViolations, kari, renderApp } from "./support";

const en = translations.en;

const titles = () =>
  Array.from(document.querySelectorAll(".tasks .task-title")).map((el) => el.textContent);

const tasks = [
  { title: "Bread", sortKey: "a0", dueDate: "2026-12-20" },
  { title: "eggs", sortKey: "a1", important: true },
  { title: "Apples", sortKey: "a2", dueDate: "2026-12-12" },
  { title: "Øl", sortKey: "a3", important: true },
];

async function openList(taskSort: TaskSort = "manual", language = "en") {
  const api = listsApi(undefined, { ...kari, language: language as "en" | "nb" });
  const [{ list }] = await seed([{ name: "Groceries", taskSort, tasks }]);
  await renderApp(`/lists/${list.id}`, [language]);
  await waitFor(() => expect(titles()).toHaveLength(4));
  return { api, list };
}

/** Opens the list menu and chooses an item; the sort orders are radio items. */
async function chooseInMenu(item: string, role: "menuitem" | "menuitemradio" = "menuitem") {
  await userEvent.click(screen.getByRole("button", { name: en["icons.listMenu"] }));
  await userEvent.click(await screen.findByRole(role, { name: item }));
}

/** Sets `navigator.share` and `navigator.clipboard` for one test. */
function setNavigator(values: { share?: unknown; clipboard?: unknown }) {
  for (const [key, value] of Object.entries(values)) {
    const before = Object.getOwnPropertyDescriptor(navigator, key);
    Object.defineProperty(navigator, key, { value, configurable: true, writable: true });
    onTestFinished(() => {
      if (before) Object.defineProperty(navigator, key, before);
      else delete (navigator as unknown as Record<string, unknown>)[key];
    });
  }
}

describe("the list menu (US6)", () => {
  it.each([
    ["alphabetical", ["Apples", "Bread", "eggs", "Øl"]],
    ["due_date", ["Apples", "Bread", "eggs", "Øl"]],
    ["important", ["eggs", "Øl", "Bread", "Apples"]],
    ["manual", ["Bread", "eggs", "Apples", "Øl"]],
  ] as const)("sorts by %s", async (sort, expected) => {
    const { api, list } = await openList(sort === "manual" ? "alphabetical" : "manual");
    await chooseInMenu(en[`list.sort.${sort}`], "menuitemradio");
    await waitFor(() => expect(titles()).toEqual(expected));
    expect((await db.memberships.get([list.id, kari.id]))!.taskSort).toBe(sort);
    await waitFor(() =>
      expect(api.pushed().find((c) => c.type === "list.setTaskSort")).toMatchObject({
        taskSort: sort,
      }),
    );
  });

  it("sorts alphabetically in Norwegian order in Bokmål", async () => {
    await openList("alphabetical", "nb");
    expect(titles()).toEqual(["Apples", "Bread", "eggs", "Øl"]);
  });

  it("marks the chosen order in the menu", async () => {
    await openList("due_date");
    await userEvent.click(screen.getByRole("button", { name: en["icons.listMenu"] }));
    const item = await screen.findByRole("menuitemradio", { name: en["list.sort.due_date"] });
    expect(item.getAttribute("aria-checked")).toBe("true");
  });

  it("offers no dragging when not sorted manually, and says how to move tasks", async () => {
    await openList("important");
    expect(screen.getByText(en["list.sort.hint"])).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Move “/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Options for “eggs”" }));
    expect(await screen.findByRole("menuitem", { name: en["task.open"] })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: en["task.moveUp"] })).toBeNull();
  });

  it("toggles the star, says whether the task is important, and announces it", async () => {
    const { api } = await openList();
    const star = screen.getByRole("button", { name: "Bread, important" });
    expect(star.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(star);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Bread, important" }).getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("“Bread” marked as important"),
    );
    await waitFor(() =>
      expect(api.pushed().find((c) => c.type === "task.update")).toMatchObject({
        important: true,
      }),
    );
  });

  it("renames the list, with the name rule", async () => {
    const { list } = await openList();
    await chooseInMenu(en["list.rename"]);
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByRole("textbox", { name: en["newList.name"] });
    expect((field as HTMLInputElement).value).toBe("Groceries");
    await waitFor(() => expect(document.activeElement).toBe(field));
    await userEvent.clear(field);
    await userEvent.click(within(dialog).getByRole("button", { name: en["common.save"] }));
    expect(within(dialog).getByRole("alert").textContent).toBe(en["validation.listName.empty"]);
    await userEvent.type(field, "Food{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Food" })).toBeTruthy();
    expect((await db.lists.get(list.id))!.name).toBe("Food");
  });

  it("always asks before deleting a list, even with 'Confirm before deleting' off", async () => {
    const { api, list } = await openList();
    await db.meta.put({ key: "settings", value: { confirmDelete: false } });
    await chooseInMenu(en["list.delete"]);
    const dialog = await screen.findByRole("alertdialog", { name: "Delete “Groceries”?" });
    await userEvent.click(within(dialog).getByRole("button", { name: en["common.cancel"] }));
    expect((await db.lists.get(list.id))!.deletedAt).toBeNull();

    await chooseInMenu(en["list.delete"]);
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: en["list.delete.confirm"],
      }),
    );
    await waitFor(() => expect(current.location).toBe("/"));
    // Deleted here: no "was deleted" message.
    expect(screen.queryByText(/was deleted/)).toBeNull();
    await waitFor(() => expect(api.pushed().some((c) => c.type === "list.delete")).toBe(true));
  });

  it("says a list is deleted on the user's devices, and a shared one for all members (FR-019)", async () => {
    const { list } = await openList();
    await chooseInMenu(en["list.delete"]);
    let dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(en["list.delete.confirmBody"])).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: en["common.cancel"] }));

    await addMember(list.id, ola);
    await chooseInMenu(en["list.delete"]);
    dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(en["list.delete.confirmBodyShared"])).toBeTruthy();
  });

  it("shares the list as text with the device's share menu", async () => {
    await openList("alphabetical");
    const share = vi.fn(async () => {});
    setNavigator({ share });
    await chooseInMenu(en["list.share"]);
    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({ text: "Groceries\n\nApples\nBread\neggs\nØl" }),
    );
  });

  it("copies the text and says so where there is no share menu", async () => {
    await openList();
    const writeText = vi.fn(async () => {});
    setNavigator({ share: undefined, clipboard: { writeText } });
    await chooseInMenu(en["list.share"]);
    expect(await screen.findByText(en["list.copied"])).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("Groceries\n\nBread\neggs\nApples\nØl");
  });

  it("has no axe violations with the menu open", async () => {
    await openList();
    await userEvent.click(screen.getByRole("button", { name: en["icons.listMenu"] }));
    await screen.findByRole("menu");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
