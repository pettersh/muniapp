import { translations, type SyncChange } from "@muni/shared";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { current, goToSettings, renderApp } from "./support";

const en = translations.en;

const field = () => screen.getByRole("textbox", { name: en["taskInput.label"] });
const banner = () => document.querySelector(".sync-banner") as HTMLElement;

async function addTask(title: string) {
  await userEvent.click(field());
  await userEvent.keyboard(`${title}{Enter}`);
}

describe("working offline (US3)", () => {
  it("shows that the app is offline, and how many changes are waiting", async () => {
    listsApi({ "GET /api/sync/pull": () => "offline", "POST /api/sync/push": () => "offline" });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("heading", { level: 1, name: "Groceries" });
    await waitFor(() => expect(banner().textContent).toBe(en["offline.notice"]));
    expect(banner().dataset.kind).toBe("offline");

    await addTask("Milk");
    await addTask("Eggs");
    // The tasks show at once, without the server (FR-040).
    expect(await screen.findByText("Eggs")).toBeTruthy();
    await waitFor(() =>
      expect(banner().textContent).toBe(
        "You are offline. 2 changes are waiting and will be sent when you are connected.",
      ),
    );
    expect(await db.outbox.count()).toBe(2);
  });

  it("shows 'waiting' and then 'synced' in settings", async () => {
    let release = () => {};
    let mode: "hold" | "ok" = "hold";
    listsApi({
      "POST /api/sync/push": (call) => {
        const { changes } = call.body as { changes: SyncChange[] };
        const answer = () =>
          Response.json({ results: changes.map((c) => ({ id: c.id, outcome: "applied" })) });
        if (mode === "ok") return answer();
        return new Promise((resolve) => (release = () => resolve(answer())));
      },
    });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("heading", { level: 1, name: "Groceries" });
    await addTask("Milk");
    await goToSettings();
    const status = await screen.findByTestId("sync-status");

    // The push is held: one change is waiting.
    await waitFor(() => expect(status.textContent).toBe("1 change waiting"));
    expect(status.dataset.kind).toBe("pending");
    mode = "ok";
    await act(async () => release());
    await waitFor(() => expect(status.textContent).toBe(en["sync.synced"]));
    expect(status.dataset.kind).toBe("synced");
  });

  it("settings say offline, with the number of waiting changes", async () => {
    listsApi({ "GET /api/sync/pull": () => "offline", "POST /api/sync/push": () => "offline" });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("heading", { level: 1, name: "Groceries" });
    await addTask("Milk");
    await goToSettings();
    const status = await screen.findByTestId("sync-status");
    await waitFor(() => expect(status.dataset.kind).toBe("offline"));
    // The count of waiting changes is read from the device when the page opens.
    await waitFor(() => expect(status.textContent).toBe(`${en["sync.offline"]}. 1 change waiting`));
  });

  it("names the task and the reason when the server refuses a change", async () => {
    listsApi({
      "POST /api/sync/push": (call) => {
        const { changes } = call.body as { changes: SyncChange[] };
        return Response.json({
          results: changes.map((c) => ({ id: c.id, outcome: "rejected", reason: "forbidden" })),
        });
      },
    });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("heading", { level: 1, name: "Groceries" });
    await addTask("Milk");
    const messages = document.querySelector(".messages") as HTMLElement;
    expect(messages.getAttribute("role")).toBe("status");
    await waitFor(() =>
      expect(within(messages).getByText("“Milk” could not be saved: you no longer have access.")),
    );
    // The refused task is taken off the device, and nothing is left waiting.
    await waitFor(() => expect(screen.queryByRole("link", { name: "Milk" })).toBeNull());
    expect(await db.outbox.count()).toBe(0);
    await userEvent.click(within(messages).getByRole("button", { name: en["common.dismiss"] }));
    expect(messages.textContent).toBe("");
  });

  it("says 'not saved' when the device cannot keep a change, and keeps the text", async () => {
    listsApi();
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("heading", { level: 1, name: "Groceries" });
    vi.spyOn(db.outbox, "add").mockRejectedValueOnce(new Error("QuotaExceededError"));
    await addTask("Milk");
    expect(await screen.findByText(en["sync.notSaved"])).toBeTruthy();
    expect(await db.tasks.count()).toBe(0);
    expect((field() as HTMLInputElement).value).toBe("Milk");
  });

  it("asks before signing out while changes are waiting", async () => {
    const api = listsApi({
      "GET /api/sync/pull": () => "offline",
      "POST /api/sync/push": () => "offline",
      "POST /api/auth/sign-out": () => Response.json({ success: true }),
    });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("heading", { level: 1, name: "Groceries" });
    await addTask("Milk");
    await goToSettings();
    const status = await screen.findByTestId("sync-status");
    await waitFor(() => expect(status.textContent).toMatch(/1 change waiting/));
    await userEvent.click(screen.getByRole("button", { name: en["settings.signOut"] }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(en["settings.signOut.pendingTitle"])).toBeTruthy();
    expect(
      within(dialog).getByText("1 change is not synced yet. It will be lost if you sign out now."),
    ).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: en["settings.cancel"] }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.calls.some((c) => c.path === "/api/auth/sign-out")).toBe(false);
    expect(await db.outbox.count()).toBe(1);

    await userEvent.click(screen.getByRole("button", { name: en["settings.signOut"] }));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: en["settings.signOut.pendingConfirm"],
      }),
    );
    await waitFor(() => expect(current.location).toBe("/sign-in"));
    // Signing out removes the user's data from the device.
    expect(await db.tasks.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });
});

describe("reminders offline (feature 6 US4)", () => {
  it("sets, changes and removes a reminder at once, each counted among the changes waiting (FR-025, FR-029)", async () => {
    listsApi({ "GET /api/sync/pull": () => "offline", "POST /api/sync/push": () => "offline" });
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    const taskId = tasks[0]!.id;
    await renderApp(`/lists/${list.id}/tasks/${taskId}`);
    await screen.findByRole("heading", { level: 1, name: "Milk" });

    await userEvent.click(await screen.findByRole("button", { name: en["reminder.remindMe"] }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Tomorrow, / }));
    const change = await screen.findByRole("button", { name: /^Reminder: .*, change$/ });
    await userEvent.click(change);
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Next week, / }));
    await userEvent.click(await screen.findByRole("button", { name: en["reminder.remove"] }));
    expect(await screen.findByRole("button", { name: en["reminder.remindMe"] })).toBeTruthy();
    expect((await db.outbox.toArray()).map((entry) => entry.change.type)).toEqual([
      "reminder.set",
      "reminder.set",
      "reminder.remove",
    ]);
    await waitFor(() =>
      expect(banner().textContent).toBe(
        "You are offline. 3 changes are waiting and will be sent when you are connected.",
      ),
    );
  });

  it("says a reminder whose time passed while this device was offline was not sent (FR-028)", async () => {
    listsApi({ "GET /api/sync/pull": () => "offline", "POST /api/sync/push": () => "offline" });
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    const taskId = tasks[0]!.id;
    const remindAt = Date.now() - 60_000;
    await db.reminders.put({
      taskId,
      remindAt,
      outcome: null,
      outcomeAt: null,
      updatedAt: 1,
      deletedAt: null,
    });
    await db.outbox.add({
      change: { id: crypto.randomUUID(), type: "reminder.set", taskId, remindAt } as SyncChange,
      rowKey: `reminder:${taskId}`,
      createdAt: 1,
    });
    await renderApp(`/lists/${list.id}/tasks/${taskId}`);
    expect(await screen.findByText(en["reminder.notSent"])).toBeTruthy();
  });
});
