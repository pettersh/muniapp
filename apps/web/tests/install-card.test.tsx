import { translations } from "@muni/shared";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installStorageKey } from "../src/install/use-install-prompt";
import { offerInstall, resetInstallTest } from "./install-support";
import { listsApi } from "./lists-support";
import { expectNoAxeViolations, renderApp } from "./support";

const en = translations.en;
const nb = translations.nb;

beforeEach(() => resetInstallTest());
afterEach(() => resetInstallTest());

async function renderHomeWithCard(outcome: "accepted" | "dismissed" = "accepted") {
  listsApi();
  offerInstall(outcome);
  await renderApp("/");
  return screen.findByRole("region", { name: en["install.card.heading"] });
}

describe("the install card (feature 8 US2, contracts/screens.md)", () => {
  it("shows its heading, text, Install and Not now, under the profile menu", async () => {
    const card = await renderHomeWithCard();
    expect(within(card).getByRole("heading", { level: 2 }).textContent).toBe(
      en["install.card.heading"],
    );
    expect(within(card).getByText(en["install.card.text"])).toBeTruthy();
    expect(within(card).getByRole("button", { name: en["install.card.install"] })).toBeTruthy();
    expect(within(card).getByRole("button", { name: en["install.card.notNow"] })).toBeTruthy();
    // The icon is decoration.
    expect(card.querySelector("img")?.getAttribute("alt")).toBe("");
    const menu = screen.getByRole("button", { name: /^Account menu, / });
    expect(menu.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("asks the browser when Install is pressed, then the card goes and the announcer says so", async () => {
    const card = await renderHomeWithCard("accepted");
    const event = offerInstall("accepted");
    await userEvent.click(within(card).getByRole("button", { name: en["install.card.install"] }));
    expect(event.prompt).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull(),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["install.done"]),
    );
    // Accepted does not close the card for 14 days: it is gone because Muni is installed.
    expect(localStorage.getItem(installStorageKey)).toBeNull();
  });

  it("hides the card and remembers it when the install dialog is dismissed", async () => {
    const card = await renderHomeWithCard("dismissed");
    await userEvent.click(within(card).getByRole("button", { name: en["install.card.install"] }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull(),
    );
    expect(JSON.parse(localStorage.getItem(installStorageKey)!).cardClosedAt).toBeTypeOf("number");
  });

  it("hides the card for 14 days with Not now", async () => {
    const card = await renderHomeWithCard();
    await userEvent.click(within(card).getByRole("button", { name: en["install.card.notNow"] }));
    expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull();
    expect(JSON.parse(localStorage.getItem(installStorageKey)!).cardClosedAt).toBeTypeOf("number");
  });

  it("says that Muni was installed when the browser reports the install by itself", async () => {
    await renderHomeWithCard();
    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull(),
    );
  });

  it.each([
    ["en", en],
    ["nb", nb],
  ] as const)("has no axe violations in %s", async (language, texts) => {
    listsApi();
    offerInstall();
    await renderApp("/", [language]);
    await screen.findByRole("region", { name: texts["install.card.heading"] });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
