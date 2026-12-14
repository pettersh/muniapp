import { encodeCompletedCursor, translations, type TaskRow } from "@muni/shared";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { db, setMeta } from "../src/store/db";
import { addMember, listsApi, ola, pullWithPeople, seed, testId } from "./lists-support";
import { emptyPage, serverTask } from "./store-support";
import { expectNoAxeViolations, kari, renderApp } from "./support";

const en = translations.en;
const day = 24 * 60 * 60 * 1000;

/** `count` completed tasks, the newest first, completed a minute apart. */
function completed(count: number, start = Date.now() - 60_000) {
  return Array.from({ length: count }, (_, i) => ({
    title: `Done ${i + 1}`,
    completedAt: start - i * 60_000,
    completedBy: kari.id,
  }));
}

const section = () => screen.getByRole("region", { name: new RegExp(en["completed.heading"]) });
const toggle = () => within(section()).getByRole("button", { name: /Completed/ });
const shownTitles = () =>
  Array.from(section().querySelectorAll(".task-title")).map((el) => el.textContent);

describe("the completed section (US2)", () => {
  it("is collapsed with the number of completed tasks, and opens", async () => {
    listsApi();
    const [{ list }] = await seed([
      { name: "Groceries", tasks: [{ title: "Milk" }, ...completed(3)] },
    ]);
    await renderApp(`/lists/${list.id}`);
    await screen.findByText("Milk");
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(toggle().textContent).toContain("3"));
    expect(shownTitles()).toEqual([]);
    await userEvent.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(shownTitles()).toEqual(["Done 1", "Done 2", "Done 3"]));
  });

  it("shows 50 at a time, newest first, with 'Show more'", async () => {
    listsApi();
    const [{ list }] = await seed([{ name: "Groceries", tasks: completed(120) }]);
    await renderApp(`/lists/${list.id}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    await waitFor(() => expect(shownTitles()).toHaveLength(50));
    expect(shownTitles()[0]).toBe("Done 1");
    await userEvent.click(screen.getByRole("button", { name: en["completed.showMore"] }));
    await waitFor(() => expect(shownTitles()).toHaveLength(100));
    await userEvent.click(screen.getByRole("button", { name: en["completed.showMore"] }));
    await waitFor(() => expect(shownTitles()).toHaveLength(120));
    expect(screen.queryByRole("button", { name: en["completed.showMore"] })).toBeNull();
  }, 20_000);

  it("fetches older ones from the server in pages, starting after the device's oldest", async () => {
    const old: TaskRow[] = [];
    const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: completed(2) }]);
    const listId = list.id;
    for (let i = 0; i < 60; i++) {
      old.push(
        serverTask({
          id: testId(),
          listId,
          title: `Old ${i + 1}`,
          completedAt: Date.now() - 40 * day - i * 60_000,
          completedBy: kari.id,
        }),
      );
    }
    const pages: string[] = [];
    listsApi({
      // The server's count covers every completed task, also those not on the device.
      "GET /api/sync/pull": () => Response.json(emptyPage({ completedCounts: { [listId]: 62 } })),
      [`GET /api/lists/${listId}/completed`]: (call) => {
        const params = new URL(call.path, "http://x").searchParams;
        pages.push(params.get("before") ?? "");
        const cursor = encodeCompletedCursor(old[49]!.completedAt!, old[49]!.id);
        const second = params.get("before") === cursor;
        return Response.json({
          tasks: second ? old.slice(50) : old.slice(0, 50),
          ...(second ? {} : { next: cursor }),
        });
      },
    });
    await renderApp(`/lists/${listId}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    await waitFor(() => expect(toggle().textContent).toContain("62"));
    await waitFor(() => expect(shownTitles()).toEqual(["Done 1", "Done 2"]));

    await userEvent.click(screen.getByRole("button", { name: en["completed.showMore"] }));
    await waitFor(() => expect(shownTitles()).toHaveLength(52));
    const oldest = tasks[1]!;
    expect(pages[0]).toBe(encodeCompletedCursor(oldest.completedAt!, oldest.id));
    await userEvent.click(screen.getByRole("button", { name: en["completed.showMore"] }));
    await waitFor(() => expect(shownTitles()).toHaveLength(62));
    expect(shownTitles().at(-1)).toBe("Old 60");
    expect(screen.queryByRole("button", { name: en["completed.showMore"] })).toBeNull();
    // Tasks from the server's pages are not stored on the device.
    expect(await db.tasks.count()).toBe(2);
  });

  it("does not ask the server when it counts no more than the device has", async () => {
    // The end of the section is in view, as in a short list, so more are loaded when there may be more.
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private callback: IntersectionObserverCallback) {}
        observe() {
          this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as never);
        }
        disconnect() {}
      },
    );
    // A new list: the server does not know it yet, so it counts 0 there.
    const api = listsApi();
    const [{ list }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp(`/lists/${list.id}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Milk, completed" }));
    await waitFor(() => expect(shownTitles()).toEqual(["Milk"]));
    await userEvent.click(within(section()).getByRole("checkbox", { name: "Milk, completed" }));
    await waitFor(() => expect(shownTitles()).toEqual([]));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(api.calls.some((call) => call.path.includes("/completed"))).toBe(false);
    expect(screen.queryByText(en["completed.loadFailed"])).toBeNull();
    expect(screen.queryByRole("button", { name: en["completed.showMore"] })).toBeNull();
  });

  it("says that older tasks need a connection when offline", async () => {
    listsApi({ "GET /api/sync/pull": () => "offline" });
    const [{ list }] = await seed([{ name: "Groceries", tasks: completed(1) }]);
    await setMeta("completedCounts", { [list.id]: 30 });
    await renderApp(`/lists/${list.id}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    expect(await screen.findByText(en["completed.needsConnection"])).toBeTruthy();
    await waitFor(() => expect(shownTitles()).toEqual(["Done 1"]));
    expect(screen.queryByRole("button", { name: en["completed.showMore"] })).toBeNull();
  });

  it("makes a task incomplete with one tap on its circle, and announces it", async () => {
    const api = listsApi();
    const [{ list }] = await seed([{ name: "Groceries", tasks: completed(1) }]);
    await renderApp(`/lists/${list.id}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    const circle = await screen.findByRole("checkbox", { name: "Done 1, completed" });
    expect((circle as HTMLInputElement).checked).toBe(true);
    await userEvent.click(circle);
    await waitFor(() => expect(shownTitles()).toEqual([]));
    await waitFor(() =>
      expect(
        Array.from(document.querySelectorAll(".task-title"))
          .filter((el) => !section().contains(el))
          .map((el) => el.textContent),
      ).toEqual(["Done 1"]),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("“Done 1” is no longer completed"),
    );
    await waitFor(() =>
      expect(api.pushed().find((c) => c.type === "task.setCompleted")).toMatchObject({
        completed: false,
      }),
    );
  });

  it("completes a task with one tap, sending the device's time", async () => {
    const api = listsApi();
    const [{ list }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp(`/lists/${list.id}`);
    const before = Date.now();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Milk, completed" }));
    await waitFor(() => expect(toggle().textContent).toContain("1"));
    await waitFor(() => {
      const change = api.pushed().find((c) => c.type === "task.setCompleted");
      expect(change).toMatchObject({ completed: true });
      expect((change as { completedAt: number }).completedAt).toBeGreaterThanOrEqual(before);
    });
  });

  it("does not count completed tasks on the home page", async () => {
    listsApi();
    await seed([{ name: "Groceries", tasks: [{ title: "Milk" }, ...completed(5)] }]);
    await renderApp("/");
    expect(await screen.findByRole("link", { name: "Groceries, 1 open task" })).toBeTruthy();
  });

  it("has no axe violations when open", async () => {
    listsApi();
    const [{ list }] = await seed([{ name: "Groceries", tasks: completed(3) }]);
    await renderApp(`/lists/${list.id}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    await waitFor(() => expect(shownTitles()).toHaveLength(3));
    expect(await expectNoAxeViolations()).toEqual([]);
  });

  it("says who completed each task in a shared list, and not in a list of one (FR-030)", async () => {
    const people = [{ id: kari.id, name: kari.displayName }, ola];
    listsApi({ "GET /api/sync/pull": pullWithPeople(people) });
    const [shared, own] = await seed([
      { name: "Groceries", tasks: completed(1) },
      { name: "Mine", tasks: completed(1) },
    ]);
    await db.people.put({ id: kari.id, name: kari.displayName, deleted: false });
    await addMember(shared.list.id, ola);
    await renderApp(`/lists/${shared.list.id}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    expect(await within(section()).findByText(`Completed by ${kari.displayName}`)).toBeTruthy();

    cleanup();
    await renderApp(`/lists/${own!.list.id}`);
    await userEvent.click(await screen.findByRole("button", { name: /Completed/ }));
    await waitFor(() => expect(shownTitles()).toEqual(["Done 1"]));
    expect(within(section()).queryByText(/Completed by/)).toBeNull();
  });
});
