import { cleanup, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { createI18n, pickLanguage } from "../src/i18n";
import { PlaceholderPage } from "../src/placeholder-page";

async function renderPage(languages: string[]) {
  const i18n = await createI18n(languages);
  return render(
    <I18nextProvider i18n={i18n}>
      <PlaceholderPage />
    </I18nextProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ version: "muniapp-2026-12-09_1432" })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pickLanguage", () => {
  it.each([
    [["nb-NO"], "nb"],
    [["nn"], "nb"],
    [["no"], "nb"],
    [["en-GB", "nb"], "en"],
    [["sv-SE", "nb-NO"], "nb"],
    [["de-DE"], "en"],
    [[], "en"],
  ])("%j gives %s", (preferred, expected) => {
    expect(pickLanguage(preferred)).toBe(expected);
  });
});

describe("the placeholder page", () => {
  it("renders in Bokmål when the browser prefers Norwegian", async () => {
    await renderPage(["nb-NO", "en"]);
    expect(document.documentElement.lang).toBe("nb");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Muni");
    expect(screen.getByText(/kommer snart/)).toBeTruthy();
    expect(await screen.findByText("Versjon muniapp-2026-12-09_1432")).toBeTruthy();
  });

  it("renders in English otherwise", async () => {
    await renderPage(["de-DE"]);
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByText(/coming soon/)).toBeTruthy();
    expect(await screen.findByText("Version muniapp-2026-12-09_1432")).toBeTruthy();
  });

  it("shows a translated text while the version loads, and keeps it if the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 500 })),
    );
    await renderPage(["en"]);
    expect(screen.getByText("Loading version …")).toBeTruthy();
  });

  it("fetches the version from /api/version", async () => {
    await renderPage(["en"]);
    await screen.findByText(/^Version /);
    expect(fetch).toHaveBeenCalledWith("/api/version", expect.anything());
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s", async (language) => {
    await renderPage([language]);
    await screen.findByText(/muniapp-2026-12-09_1432/);
    const results = await axe(document.documentElement, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    expect(results.violations).toEqual([]);
  });
});
