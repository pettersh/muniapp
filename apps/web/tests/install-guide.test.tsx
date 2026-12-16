import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installHiddenMs, installStorageKey } from "../src/install/use-install-prompt";
import { agents, fakeAppleDevice, resetInstallTest } from "./install-support";
import { listsApi } from "./lists-support";
import { expectNoAxeViolations, renderApp } from "./support";

const en = translations.en;
const nb = translations.nb;

beforeEach(() => resetInstallTest());
afterEach(() => resetInstallTest());

async function openGuide(userAgent: string, language: "en" | "nb" = "en") {
  listsApi();
  fakeAppleDevice(userAgent);
  await renderApp("/", [language]);
  return screen.findByRole("dialog");
}

const stepTexts = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("listitem")
    .map((item) => item.textContent);

describe("the iPhone guide (feature 8 US3, research R3)", () => {
  it("shows the Safari 26 steps with their pictures, and says reminders need the home screen", async () => {
    const dialog = await openGuide(agents.safari26);
    expect(within(dialog).getByRole("heading", { name: en["install.guide.heading"] })).toBeTruthy();
    expect(within(dialog).getByText(en["install.guide.intro"])).toBeTruthy();
    expect(en["install.guide.intro"]).toContain("reminders");
    expect(stepTexts(dialog)).toEqual([
      en["install.guide.step.safari.1"],
      en["install.guide.step.safari.2"],
      en["install.guide.step.safari.3"],
    ]);
    // The pictures repeat the text of their step, so they have no name.
    const pictures = dialog.querySelectorAll("img");
    expect(pictures).toHaveLength(3);
    for (const picture of pictures) expect(picture.getAttribute("alt")).toBe("");
  });

  it("shows the steps as an ordered list", async () => {
    const dialog = await openGuide(agents.safari26);
    const list = within(dialog).getByRole("list");
    expect(list.tagName).toBe("OL");
  });

  it("shows the older Safari steps without pictures", async () => {
    const dialog = await openGuide(agents.safari18);
    expect(stepTexts(dialog)).toEqual([
      en["install.guide.step.safari18.1"],
      en["install.guide.step.safari18.2"],
      en["install.guide.step.safari18.3"],
    ]);
    expect(dialog.querySelectorAll("img")).toHaveLength(0);
  });

  it.each([
    ["Chrome", agents.chromeIos],
    ["Edge", agents.edgeIos],
  ])("shows the share-button steps for %s on iPhone, without pictures", async (_, agent) => {
    const dialog = await openGuide(agent);
    expect(stepTexts(dialog)).toEqual([
      en["install.guide.step.chrome.1"],
      en["install.guide.step.chrome.2"],
      en["install.guide.step.chrome.3"],
    ]);
    expect(dialog.querySelectorAll("img")).toHaveLength(0);
  });

  it("tells Firefox on iPhone to use the share menu, or Safari", async () => {
    const dialog = await openGuide(agents.firefoxIos);
    expect(stepTexts(dialog)).toEqual([
      en["install.guide.step.other.1"],
      en["install.guide.step.other.2"],
    ]);
  });

  it("names the iOS buttons in Norwegian as iOS does", async () => {
    const dialog = await openGuide(agents.safari26, "nb");
    const text = within(dialog).getByRole("list").textContent;
    expect(text).toContain("Del");
    expect(text).toContain("Legg til på Hjem-skjerm");
    expect(text).toContain("Åpne som webapp");
  });

  it("moves focus into the dialog", async () => {
    const dialog = await openGuide(agents.safari26);
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it.each([
    [
      "Got it",
      async () => userEvent.click(screen.getByRole("button", { name: en["install.guide.gotIt"] })),
    ],
    [
      "the close button",
      async () => userEvent.click(screen.getByRole("button", { name: en["install.guide.close"] })),
    ],
    ["Escape", async () => userEvent.keyboard("{Escape}")],
  ])("closes with %s, and stays closed for 14 days", async (_, close) => {
    await openGuide(agents.safari26);
    await close();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const stored = JSON.parse(localStorage.getItem(installStorageKey)!);
    expect(stored.guideClosedAt).toBeTypeOf("number");
  });

  it("does not open within 14 days of being closed, and opens again after", async () => {
    listsApi();
    fakeAppleDevice(agents.safari26);
    localStorage.setItem(
      installStorageKey,
      JSON.stringify({ guideClosedAt: Date.now() - installHiddenMs + 60_000 }),
    );
    await renderApp("/");
    await screen.findByRole("button", { name: /^Account menu, / });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens again 14 days after it was closed", async () => {
    listsApi();
    fakeAppleDevice(agents.safari26);
    localStorage.setItem(
      installStorageKey,
      JSON.stringify({ guideClosedAt: Date.now() - installHiddenMs }),
    );
    await renderApp("/");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it.each([
    ["en", en],
    ["nb", nb],
  ] as const)("has no axe violations in %s", async (language, texts) => {
    const dialog = await openGuide(agents.safari26, language);
    expect(
      within(dialog).getByRole("heading", { name: texts["install.guide.heading"] }),
    ).toBeTruthy();
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
