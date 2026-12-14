import { translations } from "@muni/shared";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { renderApp } from "./support";

const en = translations.en;

const titles = () =>
  Array.from(document.querySelectorAll(".tasks .task-title")).map((el) => el.textContent);

async function openList() {
  const api = listsApi();
  const [{ list, tasks }] = await seed([
    {
      name: "Groceries",
      tasks: [
        { title: "Milk", sortKey: "a0" },
        { title: "Eggs", sortKey: "a1" },
        { title: "Bread", sortKey: "a2" },
        { title: "Butter", sortKey: "a3" },
      ],
    },
  ]);
  await renderApp(`/lists/${list.id}`);
  await waitFor(() => expect(titles()).toEqual(["Milk", "Eggs", "Bread", "Butter"]));
  return { api, tasks };
}

async function sortKeys() {
  return Object.fromEntries((await db.tasks.toArray()).map((task) => [task.title, task.sortKey]));
}

/** jsdom has no layout: give each row a place, 48 px apart, so dnd-kit can measure. */
function fakeLayout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const row = this.closest(".tasks > li");
    const index = row ? Array.from(row.parentElement!.children).indexOf(row) : 0;
    const top = index * 48;
    return {
      x: 0,
      y: top,
      top,
      left: 0,
      right: 300,
      bottom: top + 48,
      width: 300,
      height: 48,
      toJSON: () => ({}),
    } as DOMRect;
  });
}

async function menuMove(title: string, item: string) {
  await userEvent.click(screen.getByRole("button", { name: `Options for “${title}”` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
}

describe("moving tasks (US5, TA-05, FR-017)", () => {
  it("'Move up' and 'Move down' change the order and say the new place", async () => {
    const { api } = await openList();
    await menuMove("Bread", en["task.moveUp"]);
    await waitFor(() => expect(titles()).toEqual(["Milk", "Bread", "Eggs", "Butter"]));
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("Moved to place 2 of 4"),
    );

    await menuMove("Milk", en["task.moveDown"]);
    await waitFor(() => expect(titles()).toEqual(["Bread", "Milk", "Eggs", "Butter"]));

    // Each move changes one task's key, and nothing else.
    const keys = await sortKeys();
    expect(keys.Eggs).toBe("a1");
    expect(keys.Butter).toBe("a3");
    await waitFor(() => {
      const updates = api.pushed().filter((c) => c.type === "task.update");
      expect(updates).toHaveLength(2);
      for (const update of updates)
        expect(Object.keys(update).sort()).toEqual(["id", "sortKey", "taskId", "type"]);
    });
  });

  it("disables 'Move up' on the first task and 'Move down' on the last", async () => {
    await openList();
    await userEvent.click(screen.getByRole("button", { name: "Options for “Milk”" }));
    expect(
      (await screen.findByRole("menuitem", { name: en["task.moveUp"] })).getAttribute(
        "aria-disabled",
      ),
    ).toBe("true");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Options for “Butter”" }));
    expect(
      (await screen.findByRole("menuitem", { name: en["task.moveDown"] })).getAttribute(
        "aria-disabled",
      ),
    ).toBe("true");
  });

  it("moves a task by keyboard with the drag handle", async () => {
    fakeLayout();
    await openList();
    const handle = screen.getByRole("button", { name: "Move “Milk”" });
    expect(handle.getAttribute("aria-roledescription")).toBe("sortable");
    handle.focus();
    // Space picks up, the arrow key moves, Space drops (dnd-kit's keyboard sensor).
    await act(async () => {
      fireEvent.keyDown(handle, { code: "Space", key: " " });
    });
    await waitFor(() => expect(handle.getAttribute("aria-pressed")).toBe("true"));
    // dnd-kit says each step in its own live region, in the app's language.
    const live = () =>
      Array.from(document.querySelectorAll("[aria-live]")).map((e) => e.textContent);
    expect(live()).toContain("“Milk” is over place 1 of 4.");
    // One step: the fake layout does not follow the moving row, so a second step goes nowhere.
    await act(async () => {
      fireEvent.keyDown(handle, { code: "ArrowDown", key: "ArrowDown" });
    });
    await act(async () => {
      fireEvent.keyDown(handle, { code: "Space", key: " " });
    });
    await waitFor(() => expect(titles()).toEqual(["Eggs", "Milk", "Bread", "Butter"]));
    expect(live()).toContain("Dropped “Milk” at place 2 of 4.");
    const keys = await sortKeys();
    expect([keys.Eggs, keys.Bread, keys.Butter]).toEqual(["a1", "a2", "a3"]);
    expect(keys.Eggs! < keys.Milk! && keys.Milk! < keys.Bread!).toBe(true);
  });

  it("keeps the order while dragging, and applies a pulled reorder on drop (FR-028)", async () => {
    fakeLayout();
    const { tasks } = await openList();
    const handle = screen.getByRole("button", { name: "Move “Milk”" });
    handle.focus();
    await act(async () => {
      fireEvent.keyDown(handle, { code: "Space", key: " " });
    });
    await waitFor(() => expect(handle.getAttribute("aria-pressed")).toBe("true"));
    // Another member moves "Butter" first, and a pull stores it.
    await act(async () => {
      await db.tasks.update(tasks[3]!.id, { sortKey: "a" });
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(titles()).toEqual(["Milk", "Eggs", "Bread", "Butter"]);
    await act(async () => {
      fireEvent.keyDown(handle, { code: "ArrowDown", key: "ArrowDown" });
    });
    await act(async () => {
      fireEvent.keyDown(handle, { code: "Space", key: " " });
    });
    // Dropped after "Eggs" in the newest order.
    await waitFor(() => expect(titles()).toEqual(["Butter", "Eggs", "Milk", "Bread"]));
  });
});
