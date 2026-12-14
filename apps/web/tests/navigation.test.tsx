import { translations } from "@muni/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { listsApi, seed } from "./lists-support";
import { current, expectNoAxeViolations, json, kari, mockApi, renderApp } from "./support";

const en = translations.en;

describe("navigation (research R15, FR-035)", () => {
  it("names the user in the profile header, with initials hidden from screen readers", async () => {
    mockApi({ "GET /api/me": json(kari) });
    await renderApp("/");
    const header = await screen.findByRole("button", { name: "Account menu, Kari Nordmann" });
    expect(header.querySelector(".initials")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Muni");
    await waitFor(() => expect(document.title).toBe(`${en["home.title"]} – Muni`));
  });

  it("moves focus to the h1 and changes the title on each route change", async () => {
    mockApi({ "GET /api/me": json(kari), "GET /api/admin": json({ error: "forbidden" }, 403) });
    await renderApp("/");
    // Settings is reached through the profile menu (feature 3b FR-003).
    await userEvent.click(await screen.findByRole("button", { name: /^Account menu/ }));
    await userEvent.click(await screen.findByRole("link", { name: en["menu.settings"] }));
    const settings = await screen.findByRole("heading", { level: 1, name: en["settings.title"] });
    await waitFor(() => expect(document.activeElement).toBe(settings));
    expect(document.title).toBe(`${en["settings.title"]} – Muni`);
    await userEvent.click(screen.getByRole("link", { name: en["common.back"] }));
    const home = await screen.findByRole("heading", { level: 1, name: "Muni" });
    await waitFor(() => expect(document.activeElement).toBe(home));
    expect(document.title).toBe(`${en["home.title"]} – Muni`);
  });

  it("shows the offline notice on a network error, and does not sign the user out", async () => {
    mockApi({ "GET /api/me": json(kari), "GET /api/admin": () => "offline" });
    await renderApp("/admin");
    await screen.findByText(en["offline.notice"]);
    // The change of state is told to screen readers through the polite live region.
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["sync.offline"]),
    );
    expect(current.location).toBe("/admin");
    expect(screen.getByRole("heading", { level: 1, name: en["admin.title"] })).toBeTruthy();
  });

  it("keeps a signed-in user when /api/me fails offline on a visit", async () => {
    let online = true;
    mockApi({ "GET /api/me": () => (online ? Response.json(kari) : "offline") });
    await renderApp("/settings");
    await screen.findByRole("heading", { level: 1, name: en["settings.title"] });
    online = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText(en["offline.notice"])).toBeTruthy();
    expect(current.location).toBe("/settings");
    expect(screen.getByRole("heading", { level: 1, name: en["settings.title"] })).toBeTruthy();
  });

  it("reloads the profile when the app becomes visible, so a change elsewhere shows (FR-021)", async () => {
    let me = kari;
    mockApi({ "GET /api/me": () => Response.json(me) });
    await renderApp("/");
    await screen.findByRole("button", { name: "Account menu, Kari Nordmann" });
    me = { ...kari, displayName: "Kari Changed", language: "nb" };
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByRole("button", { name: "Kontomeny, Kari Changed" })).toBeTruthy();
    expect(document.documentElement.lang).toBe("nb");
  });

  it.each([["nb"], ["en"]])("has no axe violations on the home page in %s", async (language) => {
    mockApi({ "GET /api/me": json(kari) });
    await renderApp("/", [language]);
    await screen.findByRole("heading", { level: 1 });
    expect(await expectNoAxeViolations()).toEqual([]);
  });

  it("moves focus to the h1 and changes the title on the list and task pages (T063)", async () => {
    listsApi();
    const [{ list }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp("/");
    await screen.findByRole("heading", { level: 1 });

    await userEvent.click(await screen.findByRole("link", { name: /^Groceries/ }));
    const listHeading = await screen.findByRole("heading", { level: 1, name: "Groceries" });
    await waitFor(() => expect(document.activeElement).toBe(listHeading));
    expect(document.title).toBe("Groceries – Muni");

    await userEvent.click(await screen.findByRole("link", { name: "Milk" }));
    const taskHeading = await screen.findByRole("heading", { level: 1, name: "Milk" });
    await waitFor(() => expect(document.activeElement).toBe(taskHeading));
    expect(document.title).toBe("Milk – Muni");

    await userEvent.click(screen.getByRole("link", { name: en["common.back"] }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 1, name: "Groceries" }),
      ),
    );
    expect(current.location).toBe(`/lists/${list.id}`);
  });
});
