import { translations } from "@muni/shared";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { listsApi, seed } from "./lists-support";
import { json, kari, renderApp } from "./support";

const en = translations.en;

/** An icon control (feature 3b FR-009, FR-012): the icon-button class, a name, and no text. */
function expectIconControl(element: HTMLElement) {
  expect(element.className, element.outerHTML).toContain("icon-button");
  expect(element.textContent?.trim(), element.getAttribute("aria-label") ?? "").toBe("");
  expect(element.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
}

async function seeded() {
  listsApi({ "GET /api/admin": json({ ok: true }) }, { ...kari, isAdmin: true });
  return seed([{ name: "Groceries", tasks: [{ title: "Milk" }, { title: "Eggs" }] }], {
    ...kari,
    isAdmin: true,
  });
}

describe("icon controls and the back arrow (feature 3b US2, SC-004)", () => {
  it("on the list page: back, the list menu, add, due date, and each task's star and menu", async () => {
    const [{ list }] = await seeded();
    await renderApp(`/lists/${list.id}`);
    await screen.findByRole("link", { name: "Milk" });
    const back = screen.getByRole("link", { name: en["common.back"] });
    expect(back.getAttribute("href")).toBe("/");
    for (const control of [
      back,
      screen.getByRole("button", { name: en["icons.listMenu"] }),
      screen.getByRole("button", { name: en["icons.addTask"] }),
      screen.getByRole("button", { name: en["icons.dueDate"] }),
      screen.getByRole("button", { name: "Milk, important" }),
      screen.getByRole("button", { name: "Options for “Milk”" }),
      screen.getByRole("button", { name: "Move “Milk”" }),
    ]) {
      expectIconControl(control);
    }
  });

  it("on the task page: back to the list, delete and the star", async () => {
    const [{ list, tasks }] = await seeded();
    await renderApp(`/lists/${list.id}/tasks/${tasks[0]!.id}`);
    await screen.findByRole("heading", { level: 1, name: "Milk" });
    const back = screen.getByRole("link", { name: en["common.back"] });
    expect(back.getAttribute("href")).toBe(`/lists/${list.id}`);
    expectIconControl(back);
    expectIconControl(screen.getByRole("button", { name: en["icons.deleteTask"] }));
    expectIconControl(screen.getByRole("button", { name: en["taskPage.importantLabel"] }));
  });

  it.each([
    ["/settings", en["settings.title"]],
    ["/admin", en["admin.title"]],
  ])("on %s: the arrow back home", async (path, title) => {
    await seeded();
    await renderApp(path);
    await screen.findByRole("heading", { level: 1, name: title });
    const back = screen.getByRole("link", { name: en["common.back"] });
    expect(back.getAttribute("href")).toBe("/");
    expectIconControl(back);
  });

  it("names every icon control in Bokmål too (FR-025)", async () => {
    const [{ list }] = await seeded();
    await renderApp(`/lists/${list.id}`, ["nb"]);
    const nb = translations.nb;
    await screen.findByRole("link", { name: "Milk" });
    for (const name of [nb["common.back"], nb["icons.listMenu"], nb["icons.addTask"]]) {
      expect(
        screen.getByRole(name === nb["common.back"] ? "link" : "button", { name }),
      ).toBeTruthy();
    }
  });
});
