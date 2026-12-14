import { translations } from "@muni/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { current, expectNoAxeViolations, renderApp } from "./support";

const en = translations.en;
const titles = () =>
  Array.from(document.querySelectorAll(".task-title")).map((el) => el.textContent);

async function starred() {
  return seed([
    {
      name: "Home",
      createdAt: 10,
      tasks: [
        { title: "Renew passport", important: true, sortKey: "a2" },
        { title: "Paint", important: true, sortKey: "a1" },
        { title: "Not starred" },
        { title: "Done", important: true, completedAt: Date.now(), completedBy: "x" },
      ],
    },
    {
      name: "Family",
      createdAt: 5,
      tasks: [{ title: "Buy a birthday gift", important: true }],
    },
  ]);
}

describe("the Important page (feature 5 US5, FR-032)", () => {
  it("shows the open starred tasks in home page order, then each list's order", async () => {
    listsApi();
    await starred();
    await renderApp("/important");
    const heading = await screen.findByRole("heading", { level: 1, name: "Important" });
    expect(heading.className).toContain("page-title-below");
    expect(document.querySelector("main")?.getAttribute("style")).toContain("--color-list-red");
    await waitFor(() =>
      expect(titles()).toEqual(["Buy a birthday gift", "Paint", "Renew passport"]),
    );
    expect(document.querySelector(".task-list-name")?.textContent).toContain("Family");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("takes a task off when it is completed or unstarred there", async () => {
    const api = listsApi();
    await starred();
    await renderApp("/important");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Paint, completed" }));
    await waitFor(() => expect(titles()).toEqual(["Buy a birthday gift", "Renew passport"]));
    await userEvent.click(screen.getByRole("button", { name: "Renew passport, important" }));
    await waitFor(() => expect(titles()).toEqual(["Buy a birthday gift"]));
    await waitFor(() =>
      expect(api.pushed().map((c) => c.type)).toEqual(["task.setCompleted", "task.update"]),
    );
  });

  it("opens a task with ?from=important", async () => {
    listsApi();
    await starred();
    await renderApp("/important");
    await userEvent.click(await screen.findByRole("link", { name: "Paint" }));
    expect(current.location).toMatch(/\?from=important$/);
  });

  it("shows the empty text", async () => {
    listsApi();
    await seed([{ name: "Home", tasks: [{ title: "Paint" }] }]);
    await renderApp("/important");
    expect(await screen.findByText(en["important.empty"])).toBeTruthy();
  });

  it("leaves out tasks of a deleted list", async () => {
    listsApi();
    const [home] = await starred();
    await db.lists.update(home.list.id, { deletedAt: 5 });
    await renderApp("/important");
    await waitFor(() => expect(titles()).toEqual(["Buy a birthday gift"]));
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    listsApi();
    await starred();
    await renderApp("/important", [language]);
    await waitFor(() => expect(titles()).toHaveLength(3));
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
