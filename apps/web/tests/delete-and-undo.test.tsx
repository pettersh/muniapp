import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { undoMs } from "../src/components/undo-toast";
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

describe("deleting a task, and undo (US5, TA-04)", () => {
  it("asks first when 'Confirm before deleting' is on, and Cancel keeps the task", async () => {
    await openList();
    await deleteFromMenu("Eggs");
    const dialog = await screen.findByRole("alertdialog", { name: "Delete “Eggs”?" });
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
  });

  it("deletes at once when the setting is off", async () => {
    await openList({ confirmDelete: false });
    await deleteFromMenu("Eggs");
    await waitFor(() => expect(titles()).toEqual(["Milk", "Bread"]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByTestId("undo-toast").textContent).toContain(en["task.deleted"]);
  });

  it("'Undo' before the delete was sent puts the task back in its place, and sends nothing", async () => {
    const { api } = await openList({ confirmDelete: false, offline: true });
    await deleteFromMenu("Eggs");
    await waitFor(() => expect(titles()).toEqual(["Milk", "Bread"]));
    expect(await db.outbox.count()).toBe(1);
    await userEvent.click(
      within(screen.getByTestId("undo-toast")).getByRole("button", { name: en["task.undo"] }),
    );
    await waitFor(() => expect(titles()).toEqual(["Milk", "Eggs", "Bread"]));
    expect(screen.queryByTestId("undo-toast")).toBeNull();
    expect(await db.outbox.count()).toBe(0);
    expect(api.pushed()).toEqual([]);
    await waitFor(() => expect(screen.getByTestId("announcer").textContent).toBe("“Eggs” is back"));
  });

  it("'Undo' after the delete was sent restores it on the server too", async () => {
    const { api, tasks } = await openList({ confirmDelete: false });
    await deleteFromMenu("Eggs");
    await waitFor(() => expect(api.pushed().map((c) => c.type)).toEqual(["task.delete"]));
    await waitFor(async () => expect(await db.outbox.count()).toBe(0));
    await userEvent.click(
      within(screen.getByTestId("undo-toast")).getByRole("button", { name: en["task.undo"] }),
    );
    await waitFor(() => expect(titles()).toEqual(["Milk", "Eggs", "Bread"]));
    await waitFor(() =>
      expect(api.pushed().map((c) => c.type)).toEqual(["task.delete", "task.restore"]),
    );
    expect(api.pushed()[1]).toMatchObject({ taskId: tasks[1]!.id });
  });

  it(
    "offers 'Undo' for 5 seconds",
    async () => {
      await openList({ confirmDelete: false });
      await deleteFromMenu("Eggs");
      expect(await screen.findByTestId("undo-toast")).toBeTruthy();
      await waitFor(() => expect(screen.queryByTestId("undo-toast")).toBeNull(), {
        timeout: undoMs + 1000,
      });
      expect(titles()).toEqual(["Milk", "Bread"]);
    },
    undoMs + 5000,
  );
});
