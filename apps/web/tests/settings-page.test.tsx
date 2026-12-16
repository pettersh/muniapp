import { translations, type MeResponse } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installStorageKey } from "../src/install/use-install-prompt";
import {
  agents,
  fakeAppleDevice,
  fakeDisplayMode,
  offerInstall,
  resetInstallTest,
} from "./install-support";
import {
  current,
  expectNoAxeViolations,
  json,
  kari,
  mockApi,
  renderApp,
  type Call,
} from "./support";

const en = translations.en;

function settingsApi(me: MeResponse = kari) {
  let state = { ...me };
  return mockApi({
    "GET /api/me": () => Response.json(state),
    "PATCH /api/me": (call: Call) => {
      const body = call.body as { displayName?: string; language?: "nb" | "en" };
      state = {
        ...state,
        ...(body.displayName ? { displayName: body.displayName, initials: "KN" } : {}),
        ...(body.language ? { language: body.language } : {}),
      };
      return Response.json(state);
    },
    "POST /api/auth/sign-out": json({ success: true }),
    "POST /api/auth/revoke-sessions": json({ status: true }),
  });
}

async function nameField() {
  return screen.findByRole("textbox", { name: en["settings.displayName"] });
}

describe("the settings page (US4)", () => {
  it("shows a validation message in an alert for an empty name, and sends nothing", async () => {
    const calls = settingsApi();
    await renderApp("/settings");
    const field = await nameField();
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole("button", { name: en["settings.displayName.save"] }));
    const alert = await screen.findByText(en["validation.displayName.empty"]);
    expect(alert.getAttribute("role")).toBe("alert");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("refuses a name of 51 characters", async () => {
    settingsApi();
    await renderApp("/settings");
    const field = await nameField();
    await userEvent.clear(field);
    await userEvent.type(field, "a".repeat(51));
    await userEvent.click(screen.getByRole("button", { name: en["settings.displayName.save"] }));
    expect(
      (await screen.findByText(en["validation.displayName.tooLong"])).getAttribute("role"),
    ).toBe("alert");
  });

  it("saves a valid name and says so in a status", async () => {
    const calls = settingsApi();
    await renderApp("/settings");
    const field = await nameField();
    await userEvent.clear(field);
    await userEvent.type(field, "Kari N");
    await userEvent.click(screen.getByRole("button", { name: en["settings.displayName.save"] }));
    expect((await screen.findByText(en["settings.displayName.saved"])).getAttribute("role")).toBe(
      "status",
    );
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ displayName: "Kari N" });
  });

  it("switches i18next and <html lang> at once when a language is chosen", async () => {
    const calls = settingsApi();
    await renderApp("/settings", ["nb-NO"]);
    expect(
      await screen.findByRole("heading", { level: 1, name: translations.nb["settings.title"] }),
    ).toBeTruthy();
    expect(document.documentElement.lang).toBe("nb");
    await userEvent.click(screen.getByRole("radio", { name: "English" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: en["settings.title"] }),
    ).toBeTruthy();
    expect(document.documentElement.lang).toBe("en");
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ language: "en" });
    expect(localStorage.getItem("muni.language")).toBe("en");
  });

  it("asks for confirmation before signing out on all devices", async () => {
    const calls = settingsApi();
    await renderApp("/settings");
    await userEvent.click(
      await screen.findByRole("button", { name: en["settings.signOutEverywhere"] }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("heading").textContent).toBe(
      en["settings.signOutEverywhere.confirmTitle"],
    );
    expect(calls.some((c) => c.path === "/api/auth/revoke-sessions")).toBe(false);
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["settings.signOutEverywhere.confirm"] }),
    );
    await waitFor(() => expect(current.location).toBe("/sign-in"));
    expect(calls.some((c) => c.path === "/api/auth/revoke-sessions" && c.method === "POST")).toBe(
      true,
    );
  });

  it("can cancel signing out on all devices", async () => {
    const calls = settingsApi();
    await renderApp("/settings");
    await userEvent.click(
      await screen.findByRole("button", { name: en["settings.signOutEverywhere"] }),
    );
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: en["settings.cancel"],
      }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(calls.some((c) => c.path === "/api/auth/revoke-sessions")).toBe(false);
  });

  it("goes to /sign-in after signing out", async () => {
    const calls = settingsApi();
    await renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: en["settings.signOut"] }));
    await waitFor(() => expect(current.location).toBe("/sign-in"));
    expect(calls.some((c) => c.path === "/api/auth/sign-out")).toBe(true);
  });

  it("works by keyboard: name, language and sign-out", async () => {
    const calls = settingsApi();
    const user = userEvent.setup();
    await renderApp("/settings");
    const field = await nameField();

    // Tab order: back, name, save, language, confirm before deleting, sign out, sign out
    // everywhere.
    const order: string[] = [];
    for (let i = 0; i < 7; i++) {
      await user.tab();
      const el = document.activeElement as HTMLElement;
      order.push(
        el.getAttribute("type") === "radio"
          ? "radio"
          : el.getAttribute("role") === "switch"
            ? "switch"
            : (el.getAttribute("aria-label") ?? el.textContent ?? el.tagName),
      );
    }
    expect(order).toEqual([
      en["common.back"],
      "",
      en["settings.displayName.save"],
      "radio",
      "switch",
      en["settings.signOut"],
      en["settings.signOutEverywhere"],
    ]);

    await user.click(document.body);
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(field);
    await user.clear(field);
    await user.type(field, "Kari K{Enter}");
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ displayName: "Kari K" }),
    );

    await user.tab();
    await user.tab();
    // The device language is English, so English is selected; the arrow key moves to Bokmål.
    expect((document.activeElement as HTMLInputElement).value).toBe("en");
    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.method === "PATCH" && (c.body as { language?: string }).language === "nb",
        ),
      ).toBe(true),
    );

    await user.tab();
    expect(document.activeElement?.getAttribute("role")).toBe("switch");
    await user.tab();
    // The page is now in Bokmål.
    expect(document.activeElement?.textContent).toBe(translations.nb["settings.signOut"]);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(current.location).toBe("/sign-in"));
  });

  it("links neither admin nor home in the page: the menu and the back arrow do (feature 3b)", async () => {
    settingsApi({ ...kari, isAdmin: true });
    await renderApp("/settings");
    await nameField();
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/",
      // "Delete account" (feature 4 US5).
      "/settings/delete-account",
    ]);
    expect(links[0]!.getAttribute("aria-label")).toBe(en["common.back"]);
  });

  it("shows the picture or initials, the name and the email address in the profile section", async () => {
    settingsApi();
    await renderApp("/settings");
    const section = (await screen.findByRole("heading", { name: en["settings.profile"] }))
      .parentElement as HTMLElement;
    expect(section.querySelector(".initials")?.textContent).toBe("KN");
    expect(within(section).getByText("kari@example.com")).toBeTruthy();
  });

  it.each([["nb"], ["en"]])(
    "has no axe violations in %s, also with the dialog open",
    async (language) => {
      settingsApi({ ...kari, isAdmin: true });
      await renderApp("/settings", [language]);
      await nameField().catch(() => screen.findByRole("textbox"));
      expect(await expectNoAxeViolations()).toEqual([]);
      const t = translations[language as "nb" | "en"];
      await userEvent.click(screen.getByRole("button", { name: t["settings.signOutEverywhere"] }));
      await screen.findByRole("alertdialog");
      expect(await expectNoAxeViolations()).toEqual([]);
    },
  );
});

describe("About this Muni (feature 7b US1, FR-002)", () => {
  it("says that Muni is by invitation only, who the administrator is, and the Run by text", async () => {
    mockApi({
      "GET /api/me": json(kari),
      "GET /api/about": json({ runBy: "Run by the Hvammen family", adminName: "Petter" }),
    });
    await renderApp("/settings");
    const card = (
      await screen.findByRole("heading", { name: en["settings.about.heading"] })
    ).closest("section")!;
    expect(
      await within(card).findByText(
        "Muni is by invitation only. Petter is the administrator, and approves new people.",
      ),
    ).toBeTruthy();
    expect(within(card).getByText("Run by the Hvammen family")).toBeTruthy();
  });

  it("leaves the name out when there is none, and shows the last answer offline", async () => {
    localStorage.setItem("muni.about", JSON.stringify({ runBy: "Kept text", adminName: "Petter" }));
    mockApi({ "GET /api/me": json(kari), "GET /api/about": () => "offline" });
    await renderApp("/settings");
    expect(
      await screen.findByText(
        "Muni is by invitation only. Petter is the administrator, and approves new people.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Kept text")).toBeTruthy();
  });

  it("says it without a name when nothing is known", async () => {
    mockApi({
      "GET /api/me": json(kari),
      "GET /api/about": json({ runBy: null, adminName: null }),
    });
    await renderApp("/settings");
    expect(
      await screen.findByText("Muni is by invitation only. The administrator approves new people."),
    ).toBeTruthy();
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    mockApi({
      "GET /api/me": json(kari),
      "GET /api/about": json({ runBy: "Run by the Hvammen family", adminName: "Petter" }),
    });
    await renderApp("/settings", [language]);
    await screen.findByText("Run by the Hvammen family");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("the install card in Settings (feature 8 US2, US3, US4)", () => {
  const heading = en["install.settings.heading"];

  beforeEach(() => resetInstallTest());
  afterEach(() => resetInstallTest());

  it("offers Install app after the notifications card when the browser offers it", async () => {
    settingsApi();
    const event = offerInstall();
    await renderApp("/settings");
    const card = await screen.findByRole("region", { name: heading });
    const notifications = screen.getByRole("region", { name: en["notifications.heading"] });
    expect(
      notifications.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(card).getByText(en["install.settings.promptText"])).toBeTruthy();
    await userEvent.click(
      within(card).getByRole("button", { name: en["install.settings.promptButton"] }),
    );
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it("shows it even when the home page's card was closed", async () => {
    settingsApi();
    offerInstall();
    localStorage.setItem(installStorageKey, JSON.stringify({ cardClosedAt: Date.now() }));
    await renderApp("/settings");
    expect(await screen.findByRole("region", { name: heading })).toBeTruthy();
  });

  it("shows nothing when there is nothing to install with", async () => {
    settingsApi();
    await renderApp("/settings");
    await nameField();
    expect(screen.queryByRole("region", { name: heading })).toBeNull();
  });

  it("offers Install on home screen on an iPhone, which opens the guide even within the 14 days", async () => {
    settingsApi();
    fakeAppleDevice(agents.safari26);
    localStorage.setItem(installStorageKey, JSON.stringify({ guideClosedAt: Date.now() }));
    await renderApp("/settings");
    const card = await screen.findByRole("region", { name: heading });
    expect(within(card).getByText(en["install.settings.appleText"])).toBeTruthy();
    // Closed a moment ago, so the guide is not open by itself.
    expect(screen.queryByRole("dialog")).toBeNull();
    const button = within(card).getByRole("button", { name: en["install.settings.appleButton"] });
    await userEvent.click(button);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(en["install.guide.intro"])).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: en["install.guide.gotIt"] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Focus returns to the button that opened it, a moment after the dialog has gone.
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("shows no entry in the installed app", async () => {
    settingsApi();
    fakeDisplayMode("standalone");
    offerInstall();
    fakeAppleDevice(agents.safari26);
    await renderApp("/settings");
    await nameField();
    expect(screen.queryByRole("region", { name: heading })).toBeNull();
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    settingsApi();
    offerInstall();
    await renderApp("/settings", [language]);
    await screen.findByRole("region", {
      name: translations[language as "en" | "nb"]["install.settings.heading"],
    });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
