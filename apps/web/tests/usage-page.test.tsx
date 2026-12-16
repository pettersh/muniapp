import { translations, type InstallationHealth, type UsageStats } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations, json, kari, mockApi, renderApp } from "./support";

const en = translations.en;

const stats: UsageStats = {
  users: { total: 12, active: 11, blocked: 1 },
  activeUsers: { day: 3, week: 8, month: 10 },
  lists: 20,
  openTasks: 40,
  completedTasks: 1234,
  completedPerDay: [9, 10, 11, 12, 13, 14, 15].map((d, i) => ({
    date: `2026-12-${String(d).padStart(2, "0")}`,
    count: i,
  })),
  features: { sharing: 5, myDay: 6, reminders: 0 },
  devices: { ios: 4, android: 3, desktop: 2, other: 1 },
};

const health: InstallationHealth = {
  release: "muniapp-2026-12-16_1200",
  startedAt: Date.now() - 3 * 60 * 60 * 1000,
  databaseBytes: 3_400_000,
  backup: { state: "on", lastCopyAt: Date.now() - 120_000, lagSeconds: 0, lastErrorAt: null },
  reminders: { lastCheckAt: Date.now() - 30_000, late: 0, missed: 0 },
  errors: { server: 0, client: 0, pushFailed: 0, countedSince: null },
  liveConnections: 2,
  cost: { state: "not_configured" },
  assessment: { warnings: [] },
};

const admin = { ...kari, isAdmin: true };
const server = (answer: () => Response | "offline" = json({ stats, health })) =>
  mockApi({ "GET /api/me": json(admin), "GET /api/admin/usage": answer });

describe("the Usage and health page (feature 7 US5, FR-025 to FR-031)", () => {
  it("sends the device's time zone and shows every figure", async () => {
    const calls = server();
    await renderApp("/admin/usage");
    expect(await screen.findByRole("figure", { name: en["usage.users"] })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(en["usage.title"]);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(calls.find((c) => c.path.startsWith("/api/admin/usage"))?.path).toBe(
      `/api/admin/usage?timeZone=${encodeURIComponent(zone)}`,
    );

    const users = screen.getByRole("figure", { name: en["usage.users"] });
    expect(
      within(users)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([
      "Users12",
      "Active in the last 30 days10 of 12",
      "Active in the last 7 days8 of 12",
      "Active in the last 24 hours3 of 12",
    ]);
    expect(screen.getByText("11 active, 1 blocked")).toBeTruthy();

    const lists = screen.getByRole("heading", { level: 2, name: en["usage.listsAndTasks"] });
    const numbers = lists.parentElement!.querySelector("dl")!;
    expect(numbers.textContent).toBe("Lists20Open tasks40Completed tasks1,234");

    const days = screen.getByRole("figure", { name: en["usage.completedPerDay"] });
    const rows = within(days).getAllByRole("listitem");
    expect(rows).toHaveLength(7);
    expect(rows[6]!.textContent).toContain(en["usage.today"]);
    expect(rows[6]!.textContent).toContain("6");
    expect(rows[5]!.textContent).not.toContain(en["usage.today"]);

    const features = screen.getByRole("figure", { name: en["usage.features"] });
    expect(
      within(features)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([
      "Share a list5 of 12",
      "Used My Day this week6 of 12",
      "Set a reminder this month0 of 12",
    ]);

    const devices = screen.getByRole("figure", { name: "Signed-in devices (10)" });
    expect(
      within(devices)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual(["iPhone or iPad4", "Android3", "Desktop2", "Other1"]);
    expect(screen.queryAllByRole("link", { name: /list/i })).toHaveLength(0);
  });

  it("shows the health section below the usage figures", async () => {
    server();
    await renderApp("/admin/usage");
    const devices = await screen.findByRole("figure", { name: "Signed-in devices (10)" });
    const heading = screen.getByRole("heading", { level: 2, name: en["health.heading"] });
    expect(
      devices.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText(en["health.summary.ok"])).toBeTruthy();
  });

  it("still shows the figures when a newer server adds fields", async () => {
    server(json({ stats: { ...stats, added: 1 }, health: { ...health, added: {} }, added: [] }));
    await renderApp("/admin/usage");
    expect(await screen.findByRole("figure", { name: en["usage.users"] })).toBeTruthy();
    expect(screen.getByText(en["health.summary.ok"])).toBeTruthy();
  });

  it("shows 1 user and empty bars for an installation with only the administrator", async () => {
    const empty: UsageStats = {
      users: { total: 1, active: 1, blocked: 0 },
      activeUsers: { day: 0, week: 0, month: 0 },
      lists: 0,
      openTasks: 0,
      completedTasks: 0,
      completedPerDay: stats.completedPerDay.map((d) => ({ ...d, count: 0 })),
      features: { sharing: 0, myDay: 0, reminders: 0 },
      devices: { ios: 0, android: 0, desktop: 0, other: 0 },
    };
    server(json({ stats: empty, health }));
    const { container } = await renderApp("/admin/usage");
    await screen.findByRole("figure", { name: en["usage.users"] });
    expect(screen.getByText("1 active, 0 blocked")).toBeTruthy();
    const widths = [...container.querySelectorAll<HTMLElement>(".chart-bar")].map((bar) =>
      bar.style.getPropertyValue("--share"),
    );
    // The users chart's first bar is the whole; every other bar is empty.
    expect(widths[0]).toBe("1");
    expect(widths.slice(1).every((share) => share === "0")).toBe(true);
  });

  it("shows loading, then the offline notice, and loads again with Try again", async () => {
    server(() => "offline");
    await renderApp("/admin/usage");
    expect(await screen.findByText(en["usage.offline"])).toBeTruthy();
    server();
    await userEvent.click(screen.getByRole("button", { name: en["admin.retry"] }));
    expect(await screen.findByRole("figure", { name: en["usage.users"] })).toBeTruthy();
  });

  it("says it failed, with Try again", async () => {
    server(() => Response.json({ error: "internal" }, { status: 500 }));
    await renderApp("/admin/usage");
    expect(await screen.findByText(en["usage.loadFailed"])).toBeTruthy();
    expect(screen.getByRole("button", { name: en["admin.retry"] })).toBeTruthy();
  });

  it("says not available on 403", async () => {
    mockApi({
      "GET /api/me": json(kari),
      "GET /api/admin/usage": json({ error: "forbidden" }, 403),
    });
    await renderApp("/admin/usage");
    expect(await screen.findByText(en["admin.notAvailable"])).toBeTruthy();
    expect(screen.queryByRole("figure")).toBeNull();
  });

  it("is reached from the profile menu", async () => {
    server();
    await renderApp("/");
    await userEvent.click(await screen.findByRole("button", { name: /^Account menu, / }));
    await userEvent.click(await screen.findByRole("link", { name: en["menu.usage"] }));
    expect(await screen.findByRole("heading", { level: 1, name: en["usage.title"] })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s", async (language) => {
    server();
    await renderApp("/admin/usage", [language]);
    await screen.findAllByRole("figure");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
