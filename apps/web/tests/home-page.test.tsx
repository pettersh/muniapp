import { translations, type ListRow } from "@muni/shared";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installHiddenMs, installStorageKey } from "../src/install/use-install-prompt";
import {
  agents,
  fakeAppleDevice,
  fakeDisplayMode,
  offerInstall,
  resetInstallTest,
} from "./install-support";
import { todayIso } from "../src/lists/dates";
import { db } from "../src/store/db";
import { addMember, listsApi, ola, seed } from "./lists-support";
import { inMyDay } from "./my-day-support";
import { current, expectNoAxeViolations, kari, renderApp } from "./support";

const en = translations.en;

async function openNewList() {
  await userEvent.click(await screen.findByRole("button", { name: en["home.newList"] }));
  return screen.findByRole("dialog");
}

const picture = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";

describe("the home page (US1, L-03, feature 3b US1)", () => {
  it("shows one line per list, oldest first, with the count only above 0", async () => {
    listsApi();
    await seed([
      {
        name: "Groceries",
        color: "green",
        createdAt: 10,
        tasks: [{ title: "Milk" }, { title: "Eggs" }],
      },
      {
        name: "Work",
        color: "purple",
        createdAt: 20,
        tasks: [{ title: "Report", completedAt: Date.now(), completedBy: "x" }],
      },
      { name: "Pharmacy", createdAt: 25, tasks: [{ title: "Plasters" }] },
      { name: "Hidden", createdAt: 30, tasks: [] },
    ]);
    await db.lists.filter((list) => list.name === "Hidden").modify({ deletedAt: 5 });
    await renderApp("/");

    const groceries = await screen.findByRole("link", { name: "Groceries, 2 open tasks" });
    // A completed task is not counted, and no number is shown at 0 (FR-005).
    const work = screen.getByRole("link", { name: "Work, no open tasks" });
    const pharmacy = screen.getByRole("link", { name: "Pharmacy, 1 open task" });
    const rows = Array.from(
      document.querySelectorAll(".list-rows:not(.smart-list-rows) .list-row"),
    );
    expect(rows).toEqual([groceries, work, pharmacy]);
    expect(groceries.querySelector(".list-row-count")?.textContent).toBe("2");
    expect(work.querySelector(".list-row-count")).toBeNull();
    expect(work.textContent).toBe("Work");
    expect(groceries.getAttribute("style")).toContain("--list-color: var(--color-list-green)");
    expect(work.getAttribute("style")).toContain("--list-color: var(--color-list-purple)");
    // The visible text is hidden, so the screen reader hears the name once, from the link's name.
    for (const part of groceries.querySelectorAll("span")) {
      if (part.parentElement === groceries) expect(part.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("shows the profile header with initials, name and email, and no greeting (FR-001, FR-002)", async () => {
    listsApi();
    await seed([]);
    await renderApp("/");
    const header = await screen.findByRole("button", { name: "Account menu, Kari Nordmann" });
    expect(header.querySelector(".initials")?.textContent).toBe("KN");
    expect(header.querySelector("img")).toBeNull();
    expect(header.querySelector(".profile-name")?.textContent).toBe("Kari Nordmann");
    expect(header.querySelector(".profile-email")?.textContent).toBe("kari@example.com");
    expect(screen.queryByText(/Hi, /)).toBeNull();
    // The h1 is there for screen readers only.
    const heading = screen.getByRole("heading", { level: 1, name: "Muni" });
    expect(heading.className).toContain("visually-hidden");
  });

  it("shows the picture, with an empty alt, when there is one (FR-001)", async () => {
    listsApi(undefined, { ...kari, picture });
    await seed([], { ...kari, picture });
    await renderApp("/");
    const header = await screen.findByRole("button", { name: "Account menu, Kari Nordmann" });
    await waitFor(() => expect(header.querySelector("img")?.getAttribute("src")).toBe(picture));
    expect(header.querySelector("img")?.getAttribute("alt")).toBe("");
    expect(header.querySelector(".initials")).toBeNull();
  });

  it("shows initials when the picture cannot be shown (FR-002)", async () => {
    listsApi(undefined, { ...kari, picture });
    await seed([], { ...kari, picture });
    await renderApp("/");
    const header = await screen.findByRole("button", { name: "Account menu, Kari Nordmann" });
    const img = await waitFor(() => header.querySelector("img")!);
    fireEvent.error(img);
    await waitFor(() => expect(header.querySelector(".initials")?.textContent).toBe("KN"));
  });

  it("puts 'New list' last, and links settings only from the profile menu (FR-003, FR-007)", async () => {
    listsApi();
    await seed([{ name: "Groceries" }]);
    await renderApp("/");
    await screen.findByRole("link", { name: /^Groceries/ });
    const main = screen.getByRole("main");
    const controls = Array.from(main.querySelectorAll("a, button"));
    expect(controls.at(-1)?.textContent).toBe(en["home.newList"]);
    expect(controls.at(0)?.className).toContain("profile-header");
    expect(within(main).queryByRole("link", { name: en["settings.title"] })).toBeNull();
  });

  it("says so when there are no lists", async () => {
    listsApi();
    await seed([]);
    await renderApp("/");
    expect(await screen.findByText(en["home.empty"])).toBeTruthy();
  });

  it("opens 'New list' with the focus in the name field, so it can be typed at once", async () => {
    listsApi();
    await seed([]);
    await renderApp("/");
    const dialog = await openNewList();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole("textbox", { name: en["newList.name"] }),
      ),
    );
  });

  it("refuses an empty name with a message", async () => {
    listsApi();
    await seed([]);
    await renderApp("/");
    const dialog = await openNewList();
    await userEvent.type(within(dialog).getByRole("textbox", { name: en["newList.name"] }), "   ");
    await userEvent.click(within(dialog).getByRole("button", { name: en["newList.create"] }));
    expect(within(dialog).getByRole("alert").textContent).toBe(en["validation.listName.empty"]);
    expect(await db.lists.count()).toBe(0);
  });

  it("refuses a name of 101 code points, and accepts one of 100", async () => {
    listsApi();
    await seed([]);
    await renderApp("/");
    const dialog = await openNewList();
    const field = within(dialog).getByRole("textbox", { name: en["newList.name"] });
    // Emoji are two UTF-16 units each, but one code point.
    await userEvent.click(field);
    await userEvent.paste("😀".repeat(101));
    await userEvent.click(within(dialog).getByRole("button", { name: en["newList.create"] }));
    expect(within(dialog).getByRole("alert").textContent).toBe(en["validation.listName.tooLong"]);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(await db.lists.count()).toBe(0);

    await userEvent.clear(field);
    await userEvent.paste("😀".repeat(100));
    await userEvent.click(within(dialog).getByRole("button", { name: en["newList.create"] }));
    await waitFor(() => expect(current.location).toMatch(/^\/lists\//));
  });

  it("creating a list opens it, and sends it to the server", async () => {
    const api = listsApi();
    await seed([]);
    await renderApp("/");
    const dialog = await openNewList();
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: en["newList.name"] }),
      "Holiday{Enter}",
    );
    const heading = await screen.findByRole("heading", { level: 1, name: "Holiday" });
    const [list] = (await db.lists.toArray()) as [ListRow];
    expect(current.location).toBe(`/lists/${list.id}`);
    expect(list.color).toBe("blue");
    await waitFor(() => expect(document.activeElement).toBe(heading));
    await waitFor(() => expect(api.pushed().map((change) => change.type)).toContain("list.create"));
  });

  it("offers the list colors as a row of circles, with the next color chosen (L-06)", async () => {
    listsApi();
    await seed([]);
    await renderApp("/");
    const dialog = await openNewList();
    const colors = within(dialog).getByRole("radiogroup", { name: en["newList.color"] });
    const radios = within(colors).getAllByRole("radio");
    expect(radios).toHaveLength(8);
    await waitFor(() =>
      expect(
        (within(colors).getByRole("radio", { name: en["color.blue"] }) as HTMLInputElement).checked,
      ).toBe(true),
    );
    await userEvent.click(within(colors).getByRole("radio", { name: en["color.purple"] }));
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: en["newList.name"] }),
      "Books{Enter}",
    );
    await screen.findByRole("heading", { level: 1, name: "Books" });
    const [list] = (await db.lists.toArray()) as [ListRow];
    expect(list.color).toBe("purple");
  });

  it("ends the dialog with cancel first, then create, as in Microsoft To Do", async () => {
    listsApi();
    await seed([]);
    await renderApp("/");
    const dialog = await openNewList();
    const buttons = [...dialog.querySelectorAll(".actions button")].map((b) => b.textContent);
    expect(buttons).toEqual([en["common.cancel"], en["newList.create"]]);
  });

  // Colors are checked for contrast in both themes in contrast.test.ts: jsdom has no layout, so
  // axe cannot measure them here.
  it.each([["nb"], ["en"]])(
    "has no axe violations in %s, also with the dialog open",
    async (language) => {
      listsApi();
      await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
      await renderApp("/", [language]);
      await screen.findByRole("link", { name: /^Groceries/ });
      expect(await expectNoAxeViolations()).toEqual([]);
      const t = translations[language as "nb" | "en"];
      await userEvent.click(screen.getByRole("button", { name: t["home.newList"] }));
      await screen.findByRole("dialog");
      expect(await expectNoAxeViolations()).toEqual([]);
    },
  );
});

describe("shared lists on the home page (L-04, feature 4 FR-021)", () => {
  it("marks only lists with more than one member as shared", async () => {
    listsApi();
    const [shared] = await seed([
      { name: "Groceries", createdAt: 10 },
      { name: "Work", createdAt: 20 },
    ]);
    await addMember(shared.list.id, ola);
    await renderApp("/");
    expect(
      await screen.findByRole("link", {
        name: `${en["home.listRowNone"].replace("{{name}}", "Groceries")}, ${en["home.shared"]}`,
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: en["home.listRowNone"].replace("{{name}}", "Work") }),
    ).toBeTruthy();
    expect(document.querySelectorAll(".list-row-shared")).toHaveLength(1);
  });
});

describe("My Day, Important and Planned on the home page (feature 5 FR-006, FR-031)", () => {
  it("shows the three rows above the lists, with their counts, none at 0", async () => {
    listsApi();
    const today = todayIso();
    const [{ tasks }] = await seed([
      {
        name: "Groceries",
        tasks: [
          { title: "Coffee", important: true, dueDate: today },
          { title: "Milk" },
          { title: "Done", important: true, completedAt: Date.now(), completedBy: "x" },
        ],
      },
    ]);
    await inMyDay([{ taskId: tasks[0]!.id }, { taskId: tasks[1]!.id }]);
    await renderApp("/");
    const myDay = await screen.findByRole("link", { name: "My Day, 2 open tasks" });
    const important = await screen.findByRole("link", { name: "Important, 1 open task" });
    const planned = await screen.findByRole("link", { name: "Planned, 1 open task" });
    const groceries = screen.getByRole("link", { name: "Groceries, 2 open tasks" });
    expect(myDay.getAttribute("href")).toBe("/my-day");
    expect(important.getAttribute("href")).toBe("/important");
    expect(planned.getAttribute("href")).toBe("/planned");
    const order = Array.from(document.querySelectorAll(".list-row"));
    expect(order.indexOf(myDay)).toBeLessThan(order.indexOf(important));
    expect(order.indexOf(important)).toBeLessThan(order.indexOf(planned));
    expect(order.indexOf(planned)).toBeLessThan(order.indexOf(groceries));
    expect(within(myDay).getByText("2")).toBeTruthy();
  });

  it("shows no number at 0", async () => {
    listsApi();
    await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp("/");
    const myDay = await screen.findByRole("link", { name: "My Day, no open tasks" });
    expect(myDay.querySelector(".list-row-count")).toBeNull();
    expect(screen.getByRole("link", { name: "Important, no open tasks" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Planned, no open tasks" })).toBeTruthy();
  });

  it("reads the rows in Norwegian", async () => {
    listsApi();
    await seed([]);
    await renderApp("/", ["nb"]);
    expect(await screen.findByRole("link", { name: "Min dag, ingen åpne oppgaver" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Viktig, ingen åpne oppgaver" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Planlagt, ingen åpne oppgaver" })).toBeTruthy();
  });
});

describe("installing from the home page (feature 8 US2, US3, US4)", () => {
  beforeEach(() => resetInstallTest());
  afterEach(() => resetInstallTest());

  it("shows the install card under the profile menu and above the smart lists", async () => {
    listsApi();
    offerInstall();
    await renderApp("/");
    const card = await screen.findByRole("region", { name: en["install.card.heading"] });
    const menu = screen.getByRole("button", { name: /^Account menu, / });
    const smart = screen.getByRole("list", { name: en["smart.lists"] });
    expect(menu.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(smart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not show the card for 14 days after it was closed, and shows it again after", async () => {
    listsApi();
    offerInstall();
    localStorage.setItem(
      installStorageKey,
      JSON.stringify({ cardClosedAt: Date.now() - installHiddenMs + 60_000 }),
    );
    await renderApp("/");
    await screen.findByRole("button", { name: /^Account menu, / });
    expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull();
    cleanup();
    localStorage.setItem(
      installStorageKey,
      JSON.stringify({ cardClosedAt: Date.now() - installHiddenMs }),
    );
    await renderApp("/");
    expect(await screen.findByRole("region", { name: en["install.card.heading"] })).toBeTruthy();
  });

  it("opens the guide once on an iPhone, and not the card", async () => {
    listsApi();
    fakeAppleDevice(agents.safari26);
    await renderApp("/");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull();
  });

  it("opens the guide on an iPad that asks for desktop pages", async () => {
    listsApi();
    fakeAppleDevice(agents.ipadDesktop, 5);
    await renderApp("/");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("shows no card and no guide in the installed app", async () => {
    listsApi();
    fakeDisplayMode("standalone");
    offerInstall();
    fakeAppleDevice(agents.safari26);
    await renderApp("/");
    await screen.findByRole("button", { name: /^Account menu, / });
    expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows nothing on other pages than the home page and Settings", async () => {
    listsApi();
    offerInstall();
    await renderApp("/important");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull();
  });
});
