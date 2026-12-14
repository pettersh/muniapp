import { translations } from "@muni/shared";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations, json, kari, mockApi, renderApp } from "./support";

const en = translations.en;

describe("the admin page (US6)", () => {
  it("shows the page when /api/admin answers 200", async () => {
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ ok: true }),
    });
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.moreToCome"])).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(en["admin.title"]);
    // The arrow goes home (feature 3b research R7).
    expect(screen.getByRole("link", { name: en["common.back"] }).getAttribute("href")).toBe("/");
  });

  it("shows not available on 403", async () => {
    mockApi({ "GET /api/me": json(kari), "GET /api/admin": json({ error: "forbidden" }, 403) });
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.notAvailable"])).toBeTruthy();
    expect(screen.queryByText(en["admin.moreToCome"])).toBeNull();
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s", async (language) => {
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ ok: true }),
    });
    await renderApp("/admin", [language]);
    await screen.findByText(translations[language as "nb" | "en"]["admin.moreToCome"]);
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
