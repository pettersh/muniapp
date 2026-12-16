import { translations, type InstallationHealth, type UsageStats } from "@muni/shared";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations, json, kari, mockApi, renderApp } from "./support";

// The health section of the Usage and health page (feature 8 US6, contracts/screens.md).

const en = translations.en;
const nb = translations.nb;
const minute = 60_000;
const hour = 60 * minute;

const stats: UsageStats = {
  users: { total: 2, active: 2, blocked: 0 },
  activeUsers: { day: 1, week: 1, month: 2 },
  lists: 1,
  openTasks: 1,
  completedTasks: 1,
  completedPerDay: [9, 10, 11, 12, 13, 14, 15].map((d) => ({
    date: `2026-12-${String(d).padStart(2, "0")}`,
    count: 0,
  })),
  features: { sharing: 0, myDay: 0, reminders: 0 },
  devices: { ios: 0, android: 0, desktop: 1, other: 0 },
};

const healthy = (changes: Partial<InstallationHealth> = {}): InstallationHealth => ({
  release: "muniapp-2026-12-16_1200",
  startedAt: Date.now() - 5 * hour,
  databaseBytes: 3_400_000,
  backup: { state: "on", lastCopyAt: Date.now() - 2 * minute, lagSeconds: 0, lastErrorAt: null },
  reminders: { lastCheckAt: Date.now() - 30_000, late: 0, missed: 0 },
  errors: { server: 0, client: 0, pushFailed: 0, countedSince: null },
  liveConnections: 2,
  cost: {
    state: "ok",
    spent: 41,
    forecast: 78,
    budget: 100,
    currency: "NOK",
    readAt: Date.now() - 3 * hour,
  },
  assessment: { warnings: [] },
  ...changes,
});

async function show(health: InstallationHealth, languages: string[] = ["en"]) {
  mockApi({
    "GET /api/me": json({ ...kari, isAdmin: true }),
    "GET /api/admin/usage": json({ stats, health }),
  });
  await renderApp("/admin/usage", languages);
  const heading = await screen.findByRole("heading", {
    level: 2,
    name: translations[languages[0] as "en" | "nb"]["health.heading"],
  });
  return heading.closest("section")!;
}

const row = (section: HTMLElement, label: string) =>
  within(section).getByText(label, { selector: "dt" }).closest("div")!.textContent!;

describe("the health section", () => {
  it("says everything looks normal when there are no warnings", async () => {
    const section = await show(healthy());
    expect(within(section).getByText(en["health.summary.ok"])).toBeTruthy();
    expect(within(section).queryAllByRole("img")).toHaveLength(0);
  });

  it("shows every figure", async () => {
    const section = await show(
      healthy({
        errors: { server: 3, client: 2, pushFailed: 1, countedSince: Date.now() - hour },
        liveConnections: 12,
      }),
    );
    expect(row(section, en["health.release"])).toContain("muniapp-2026-12-16_1200");
    expect(row(section, en["health.started"])).toContain("5 hours ago");
    expect(row(section, en["health.live"])).toContain("12");
    expect(row(section, en["health.backup.lastCopy"])).toContain("2 minutes ago");
    expect(row(section, en["health.databaseSize"])).toContain("3.4 MB");
    expect(row(section, en["health.reminders.lastCheck"])).toContain("30 seconds ago");
    expect(row(section, en["health.reminders.late"])).toContain("0");
    expect(row(section, en["health.reminders.missed"])).toContain("0");
    expect(row(section, en["health.errors.server"])).toContain("3");
    expect(row(section, en["health.errors.client"])).toContain("2");
    expect(row(section, en["health.errors.push"])).toContain("1");
    expect(within(section).getByText(/^Counted since the server started at /)).toBeTruthy();
  });

  it("gives each relative time an exact time in its title, and for the screen reader", async () => {
    const section = await show(healthy());
    const time = section.querySelector("time")!;
    expect(time.getAttribute("title")).toBeTruthy();
    expect(time.querySelector(".visually-hidden")?.textContent).toContain(time.title);
  });

  it("counts the warnings and lists each as text, with an icon named by the warning", async () => {
    const section = await show(
      healthy({
        backup: {
          state: "on",
          lastCopyAt: Date.now() - hour,
          lagSeconds: 18 * 60,
          lastErrorAt: null,
        },
        errors: { server: 12, client: 0, pushFailed: 0, countedSince: null },
        assessment: { warnings: ["backup_behind", "server_errors"] },
      }),
    );
    expect(within(section).getByText("2 warnings")).toBeTruthy();
    const list = within(section).getByRole("list");
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([en["health.warning.backup_behind"], en["health.warning.server_errors"]]);
    expect(row(section, en["health.backup.waiting"])).toContain("18 minutes");
    const names = within(section)
      .getAllByRole("img")
      .map((icon) => icon.getAttribute("aria-label"));
    expect(names).toEqual([en["health.warning.backup_behind"], en["health.warning.server_errors"]]);
  });

  it("says 1 warning in the singular", async () => {
    const section = await show(
      healthy({
        reminders: { lastCheckAt: null, late: 1, missed: 0 },
        assessment: { warnings: ["reminders_late"] },
      }),
    );
    expect(within(section).getByText("1 warning")).toBeTruthy();
    expect(row(section, en["health.reminders.lastCheck"])).toContain(en["health.reminders.never"]);
  });

  it("says backups are turned off, and shows no waiting row", async () => {
    const section = await show(
      healthy({
        backup: { state: "off", lastCopyAt: null, lagSeconds: 0, lastErrorAt: null },
      }),
    );
    expect(within(section).getByText(en["health.backup.off"])).toBeTruthy();
    expect(within(section).queryByText(en["health.backup.lastCopy"])).toBeNull();
  });

  it("shows the cost in the currency from Azure, with its forecast and when it was read", async () => {
    const section = await show(healthy());
    const cost = row(section, en["health.cost"]);
    expect(cost).toContain("NOK");
    expect(cost).toContain("41");
    expect(cost).toContain("100");
    expect(cost).toContain("Forecast:");
    expect(cost).toContain("78");
    expect(cost).toContain("Read 3 hours ago");
  });

  it("uses another currency as given", async () => {
    const section = await show(
      healthy({
        cost: {
          state: "ok",
          spent: 5,
          forecast: null,
          budget: 20,
          currency: "EUR",
          readAt: Date.now(),
        },
      }),
    );
    expect(row(section, en["health.cost"])).toContain("€5");
  });

  it("says there is no forecast yet", async () => {
    const section = await show(
      healthy({
        cost: {
          state: "ok",
          spent: 5,
          forecast: null,
          budget: 100,
          currency: "NOK",
          readAt: Date.now(),
        },
      }),
    );
    expect(row(section, en["health.cost"])).toContain(en["health.cost.noForecast"]);
  });

  it("flags the cost when it is near the budget", async () => {
    const section = await show(
      healthy({
        cost: {
          state: "ok",
          spent: 85,
          forecast: null,
          budget: 100,
          currency: "NOK",
          readAt: Date.now(),
        },
        assessment: { warnings: ["cost_near_budget"] },
      }),
    );
    expect(
      within(section).getAllByRole("img", { name: en["health.warning.cost_near_budget"] }),
    ).toHaveLength(1);
  });

  it("says the cost is not available, with the last reading if there is one", async () => {
    const without = await show(healthy({ cost: { state: "unavailable", readAt: null } }));
    expect(row(without, en["health.cost"])).toContain(en["health.cost.unavailable"]);
    expect(row(without, en["health.cost"])).not.toContain("Last reading");
  });

  it("shows the time of the last reading when the cost is not available", async () => {
    const section = await show(
      healthy({ cost: { state: "unavailable", readAt: Date.now() - 7 * hour } }),
    );
    expect(row(section, en["health.cost"])).toContain("Last reading 7 hours ago");
  });

  it("says the cost is not read on this installation", async () => {
    const section = await show(healthy({ cost: { state: "not_configured" } }));
    expect(within(section).getByText(en["health.cost.notConfigured"])).toBeTruthy();
  });

  it("is in Norwegian when the app is", async () => {
    const section = await show(healthy(), ["nb"]);
    expect(within(section).getByText(nb["health.summary.ok"])).toBeTruthy();
    expect(within(section).getByText(nb["health.databaseSize"])).toBeTruthy();
  });

  it.each([["en"], ["nb"]])(
    "has no axe violations in %s, with and without warnings",
    async (language) => {
      await show(
        healthy({
          backup: { state: "on", lastCopyAt: null, lagSeconds: 1000, lastErrorAt: null },
          assessment: { warnings: ["backup_behind", "cost_over_budget"] },
        }),
        [language],
      );
      expect(await expectNoAxeViolations()).toEqual([]);
    },
  );
});
