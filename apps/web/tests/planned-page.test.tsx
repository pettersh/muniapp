import { translations } from "@muni/shared";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { current, expectNoAxeViolations, renderApp } from "./support";

const en = translations.en;

const groups = () =>
  Array.from(document.querySelectorAll(".planned-group")).map((section) => ({
    heading: section.querySelector("h2")?.textContent,
    titles: Array.from(section.querySelectorAll(".task-title")).map((el) => el.textContent),
  }));

afterEach(() => vi.useRealTimers());

async function planned() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 14, 12, 0, 0));
  return seed([
    {
      name: "Home",
      tasks: [
        { title: "Pay the electricity bill", dueDate: "2026-12-11" },
        { title: "Call the plumber", dueDate: "2026-12-14" },
        { title: "Renew insurance", dueDate: "2027-01-14" },
        { title: "No date" },
      ],
    },
    {
      name: "Groceries",
      tasks: [
        { title: "Pick up parcel", dueDate: "2026-12-15" },
        { title: "Bake", dueDate: "2026-12-19" },
        { title: "Apples", dueDate: "2026-12-19" },
        { title: "Done", dueDate: "2026-12-14", completedAt: 1, completedBy: "x" },
      ],
    },
  ]);
}

describe("the Planned page (feature 5 US6, FR-033)", () => {
  it("shows the groups in order with h2 headings, leaving out empty ones", async () => {
    listsApi();
    await planned();
    await renderApp("/planned");
    const heading = await screen.findByRole("heading", { level: 1, name: "Planned" });
    expect(heading.className).toContain("page-title-below");
    expect(document.querySelector("main")?.getAttribute("style")).toContain("--color-list-teal");
    await waitFor(() =>
      expect(groups()).toEqual([
        { heading: "Earlier", titles: ["Pay the electricity bill"] },
        { heading: "Today", titles: ["Call the plumber"] },
        { heading: "Tomorrow", titles: ["Pick up parcel"] },
        { heading: "This week", titles: ["Apples", "Bake"] },
        { heading: "Later", titles: ["Renew insurance"] },
      ]),
    );
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Earlier",
      "Today",
      "Tomorrow",
      "This week",
      "Later",
    ]);
    // Overdue is said in text (NF-16).
    const earlier = document.querySelector(".planned-group") as HTMLElement;
    expect(within(earlier).getByText(/Overdue/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("moves a task when its due date changes, and drops it when the date goes", async () => {
    listsApi();
    const [, groceries] = await planned();
    await renderApp("/planned");
    await waitFor(() => expect(groups()).toHaveLength(5));
    const parcel = groceries!.tasks[0]!.id;
    await db.tasks.update(parcel, { dueDate: "2026-12-30" });
    await waitFor(() =>
      expect(groups().find((g) => g.heading === "Later")?.titles).toEqual([
        "Pick up parcel",
        "Renew insurance",
      ]),
    );
    await db.tasks.update(parcel, { dueDate: null });
    await waitFor(() => expect(groups().some((g) => g.heading === "Tomorrow")).toBe(false));
  });

  it("moves the groups at midnight", async () => {
    listsApi();
    await planned();
    await renderApp("/planned");
    await waitFor(() => expect(groups()).toHaveLength(5));
    vi.setSystemTime(new Date(2026, 11, 15, 0, 0, 30));
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() =>
      expect(groups().slice(0, 2)).toEqual([
        { heading: "Earlier", titles: ["Pay the electricity bill", "Call the plumber"] },
        { heading: "Today", titles: ["Pick up parcel"] },
      ]),
    );
  });

  it("opens a task with ?from=planned", async () => {
    listsApi();
    await planned();
    await renderApp("/planned");
    await userEvent.click(await screen.findByRole("link", { name: "Bake" }));
    expect(current.location).toMatch(/\?from=planned$/);
  });

  it("shows the empty text", async () => {
    listsApi();
    await seed([{ name: "Home", tasks: [{ title: "Paint" }] }]);
    await renderApp("/planned");
    expect(await screen.findByText(en["planned.empty"])).toBeTruthy();
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    listsApi();
    await planned();
    await renderApp("/planned", [language]);
    await waitFor(() => expect(groups()).toHaveLength(5));
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
