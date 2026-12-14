import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { db, setMeta } from "../src/store/db";
import { emptyPage, listsApi, seed } from "./lists-support";
import { renderApp } from "./support";

const en = translations.en;

const titles = () =>
  Array.from(document.querySelectorAll(".tasks .task-title")).map((el) => el.textContent);

async function openList(options: { confirmDelete?: boolean; offline?: boolean } = {}) {
  const api = listsApi({
    "GET /api/sync/pull": () =>
      options.offline
        ? "offline"
        : Response.json(emptyPage({ settings: { confirmDelete: options.confirmDelete ?? true } })),
    ...(options.offline ? { "POST /api/sync/push": () => "offline" as const } : {}),
  });
  const [{ list, tasks }] = await seed([
    { name: "Groceries", tasks: [{ title: "Milk" }, { title: "Eggs" }, { title: "Bread" }] },
  ]);
  // As after an earlier pull, so the setting holds offline too.
  await setMeta("settings", { confirmDelete: options.confirmDelete ?? true });
  await renderApp(`/lists/${list.id}`);
  await waitFor(() => expect(titles()).toEqual(["Milk", "Eggs", "Bread"]));
  return { api, list, tasks };
}

async function deleteFromMenu(title: string) {
  await userEvent.click(screen.getByRole("button", { name: `Options for “${title}”` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: en["task.delete"] }));
}

describe("deleting a task, without undo (TA-04, feature 3b US4)", () => {
  it("asks first when 'Confirm before deleting' is on, and Cancel keeps the task", async () => {
    await openList();
    await deleteFromMenu("Eggs");
    const dialog = await screen.findByRole("alertdialog", { name: "Delete “Eggs”?" });
    // The dialog no longer promises an undo.
    expect(dialog.textContent).toContain(en["task.delete.confirmBody"]);
    expect(dialog.textContent).not.toMatch(/undo/i);
    await userEvent.click(within(dialog).getByRole("button", { name: en["common.cancel"] }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(titles()).toEqual(["Milk", "Eggs", "Bread"]);

    await deleteFromMenu("Eggs");
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: en["task.delete.confirm"],
      }),
    );
    await waitFor(() => expect(titles()).toEqual(["Milk", "Bread"]));
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["task.deleted"]),
    );
    expect(screen.queryByRole("button", { name: /^undo$/i })).toBeNull();
  });

  it("deletes at once when the setting is off, says so, and offers no undo (FR-016, SC-008)", async () => {
    const { api, tasks } = await openList({ confirmDelete: false });
    await deleteFromMenu("Eggs");
    await waitFor(() => expect(titles()).toEqual(["Milk", "Bread"]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["task.deleted"]),
    );
    expect(screen.queryByRole("button", { name: /^undo$/i })).toBeNull();
    expect(screen.queryByTestId("undo-toast")).toBeNull();
    await waitFor(() =>
      expect(api.pushed()).toEqual([
        expect.objectContaining({ type: "task.delete", taskId: tasks[1]!.id }),
      ]),
    );
  });

  it("keeps a delete made offline waiting in the outbox, with no undo", async () => {
    await openList({ confirmDelete: false, offline: true });
    await deleteFromMenu("Eggs");
    await waitFor(() => expect(titles()).toEqual(["Milk", "Bread"]));
    expect((await db.outbox.toArray()).map((entry) => entry.change.type)).toEqual(["task.delete"]);
    expect(screen.queryByRole("button", { name: /^undo$/i })).toBeNull();
  });
});
