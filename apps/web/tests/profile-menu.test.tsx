import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { listsApi, seed } from "./lists-support";
import { current, expectNoAxeViolations, json, kari, renderApp } from "./support";

const en = translations.en;

async function openMenu(me = kari) {
  listsApi({ "GET /api/admin": json({ users: [] }) }, me);
  await seed([], me);
  await renderApp("/");
  const header = await screen.findByRole("button", { name: `Account menu, ${me.displayName}` });
  await userEvent.click(header);
  const dialog = await screen.findByRole("dialog");
  return { header, dialog };
}

describe("the profile menu (feature 3b US1, FR-003, FR-004)", () => {
  it("opens from the header, with the name, email address and Settings, but no Admin", async () => {
    const { dialog } = await openMenu();
    expect(within(dialog).getByRole("heading").textContent).toBe("Kari Nordmann");
    expect(within(dialog).getByText("kari@example.com")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: en["menu.settings"] })).toBeTruthy();
    expect(within(dialog).queryByRole("link", { name: en["menu.admin"] })).toBeNull();
  });

  it("shows Admin to the administrator, and it opens the admin page", async () => {
    const { dialog } = await openMenu({ ...kari, isAdmin: true });
    await userEvent.click(within(dialog).getByRole("link", { name: en["menu.admin"] }));
    await waitFor(() => expect(current.location).toBe("/admin"));
    expect(await screen.findByRole("heading", { level: 1, name: en["admin.title"] })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows Usage and health right below Admin, for the administrator only (feature 7)", async () => {
    const { dialog } = await openMenu({ ...kari, isAdmin: true });
    const links = within(dialog)
      .getAllByRole("link")
      .map((link) => link.textContent);
    expect(links).toEqual([en["menu.settings"], en["menu.admin"], en["menu.usage"]]);
    expect(within(dialog).getByRole("link", { name: en["menu.usage"] }).getAttribute("href")).toBe(
      "/admin/usage",
    );
  });

  it("has no Usage and health for an ordinary user", async () => {
    const { dialog } = await openMenu();
    expect(within(dialog).queryByRole("link", { name: en["menu.usage"] })).toBeNull();
  });

  it("goes to settings when Settings is chosen", async () => {
    const { dialog } = await openMenu();
    await userEvent.click(within(dialog).getByRole("link", { name: en["menu.settings"] }));
    await waitFor(() => expect(current.location).toBe("/settings"));
    expect(
      await screen.findByRole("heading", { level: 1, name: en["settings.title"] }),
    ).toBeTruthy();
  });

  it("closes with Escape, and focus returns to the header", async () => {
    const { header } = await openMenu();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(header));
  });

  it("closes with the close icon, and focus returns to the header", async () => {
    const { header, dialog } = await openMenu();
    await userEvent.click(within(dialog).getByRole("button", { name: en["icons.close"] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(header));
  });

  it("closes with the device's back button", async () => {
    await openMenu();
    window.dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(current.location).toBe("/");
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s with the menu open", async (language) => {
    listsApi(undefined, { ...kari, isAdmin: true });
    await seed([], { ...kari, isAdmin: true });
    await renderApp("/", [language]);
    const t = translations[language as "nb" | "en"];
    await userEvent.click(
      await screen.findByRole("button", {
        name: t["home.accountMenu"].replace("{{name}}", "Kari Nordmann"),
      }),
    );
    await screen.findByRole("dialog");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("the badge on the Admin link (feature 7b FR-010)", () => {
  it("shows the number of open requests, with the count in the link's name", async () => {
    const { dialog } = await openMenu({ ...kari, isAdmin: true, openJoinRequests: 3 });
    const link = within(dialog).getByRole("link", { name: "Admin, 3 requests to join" });
    expect(link.querySelector(".badge")?.textContent).toBe("3");
    expect(link.querySelector(".badge")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("says one request in the singular", async () => {
    const { dialog } = await openMenu({ ...kari, isAdmin: true, openJoinRequests: 1 });
    expect(within(dialog).getByRole("link", { name: "Admin, 1 request to join" })).toBeTruthy();
  });

  it("shows no badge without open requests", async () => {
    const { dialog } = await openMenu({ ...kari, isAdmin: true, openJoinRequests: 0 });
    const link = within(dialog).getByRole("link", { name: en["menu.admin"] });
    expect(link.querySelector(".badge")).toBeNull();
  });
});
