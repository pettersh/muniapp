import { signInErrorCodes, translations } from "@muni/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agents, fakeAppleDevice, offerInstall, resetInstallTest } from "./install-support";
import { browserWindow } from "../src/api";
import { signInProgressKey } from "../src/sign-in-flow";
import { current, expectNoAxeViolations, json, kari, mockApi, renderApp } from "./support";

const en = translations.en;
const signedOut = { "GET /api/me": json({ error: "not_signed_in" }, 401) };
const available = { "GET /api/session-status": json({ signIn: "available" }) };

describe("the sign-in page (US1)", () => {
  it("shows the Microsoft button", async () => {
    mockApi({ ...signedOut, ...available });
    await renderApp("/sign-in");
    const button = await screen.findByRole("button", { name: en["signIn.button"] });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Muni");
  });

  it("says sign-in is not set up yet instead of the button", async () => {
    mockApi({ ...signedOut, "GET /api/session-status": json({ signIn: "not_configured" }) });
    await renderApp("/sign-in");
    expect(await screen.findByText(en["signIn.notConfigured"])).toBeTruthy();
    expect(screen.queryByRole("button", { name: en["signIn.button"] })).toBeNull();
  });

  const messages: Record<string, string> = {
    not_invited: en["signIn.error.notInvited"],
    personal_accounts_only: en["signIn.error.personalAccountsOnly"],
    email_not_found: en["signIn.error.emailNotFound"],
    access_denied: en["signIn.error.cancelled"],
    state_not_found: en["signIn.error.interrupted"],
    state_mismatch: en["signIn.error.interrupted"],
    invalid_code: en["signIn.error.interrupted"],
    handoff_expired: en["signIn.error.interrupted"],
    invitation_used: en["signIn.error.invitationUsed"],
    account_blocked: en["signIn.error.blocked"],
    unable_to_create_user: en["signIn.error.generic"],
  };

  it.each(Object.entries(messages))("shows ?error=%s in an alert", async (code, text) => {
    mockApi({ ...signedOut, ...available });
    await renderApp(`/sign-in?error=${code}`);
    const alert = (await screen.findAllByRole("alert")).find((el) => el.textContent === text);
    expect(alert).toBeTruthy();
  });

  it("has a message for every sign-in error code", () => {
    for (const code of signInErrorCodes) {
      // `join_needed` has no message: the page goes on to /join (feature 7b).
      expect(
        code in messages ||
          code === "wrong_code" ||
          code === "unavailable" ||
          code === "join_needed",
        code,
      ).toBe(true);
    }
  });

  it("says sign-in needs a connection when offline", async () => {
    mockApi({ "GET /api/me": () => "offline", "GET /api/session-status": () => "offline" });
    await renderApp("/sign-in");
    await waitFor(() =>
      expect(
        screen.getAllByRole("alert").some((el) => el.textContent === en["signIn.offline"]),
      ).toBe(true),
    );
  });

  it("starts a handoff, then Microsoft sign-in, and leaves for Microsoft", async () => {
    const calls = mockApi({
      ...signedOut,
      ...available,
      "POST /api/auth/handoff/start": json({ handoffId: "h-1" }),
      "POST /api/auth/sign-in/social": json({
        url: "https://login.microsoftonline.com/consumers/x",
      }),
    });
    const assign = vi.spyOn(browserWindow, "assign").mockImplementation(() => undefined);
    await renderApp("/sign-in?next=%2Fsettings");
    const button = await screen.findByRole("button", { name: en["signIn.button"] });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    await userEvent.click(button);
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://login.microsoftonline.com/consumers/x"),
    );
    expect(calls.find((c) => c.path === "/api/auth/handoff/start")?.body).toEqual({
      returnTo: "/settings",
    });
    expect(calls.find((c) => c.path === "/api/auth/sign-in/social")?.body).toEqual({
      provider: "microsoft",
      callbackURL: "/api/auth/handoff/complete?h=h-1",
      errorCallbackURL: "/sign-in",
    });
    expect(sessionStorage.getItem(signInProgressKey)).toBe("/settings");
  });

  it("shows the code entry when the status is code_needed, and signs in with the code", async () => {
    sessionStorage.setItem(signInProgressKey, "/settings");
    let signedIn = false;
    const calls = mockApi({
      ...available,
      "GET /api/me": () =>
        signedIn ? Response.json(kari) : Response.json({ error: "not_signed_in" }, { status: 401 }),
      "GET /api/auth/handoff/status": json({ state: "code_needed" }),
      "POST /api/auth/handoff/redeem": () => {
        signedIn = true;
        return Response.json({ ok: true });
      },
    });
    await renderApp("/sign-in");
    const field = await screen.findByRole("textbox", { name: en["codeEntry.label"] });
    expect(field.getAttribute("inputmode")).toBe("numeric");
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    await userEvent.type(field, "482913");
    await userEvent.click(screen.getByRole("button", { name: en["codeEntry.submit"] }));
    await waitFor(() => expect(current.location).toBe("/settings"));
    expect(calls.find((c) => c.path === "/api/auth/handoff/redeem")?.body).toEqual({
      code: "482913",
    });
    expect(sessionStorage.getItem(signInProgressKey)).toBeNull();
  });

  it("shows a wrong code with the attempts left, and an expired one with Start again", async () => {
    sessionStorage.setItem(signInProgressKey, "/");
    let attempts = 0;
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/auth/handoff/status": json({ state: "code_needed" }),
      "POST /api/auth/handoff/redeem": () => {
        attempts++;
        return attempts === 1
          ? Response.json({ error: "wrong_code", attemptsLeft: 3 }, { status: 400 })
          : Response.json({ error: "handoff_expired" }, { status: 400 });
      },
    });
    await renderApp("/sign-in");
    const field = await screen.findByRole("textbox", { name: en["codeEntry.label"] });
    await userEvent.type(field, "000000");
    await userEvent.click(screen.getByRole("button", { name: en["codeEntry.submit"] }));
    expect(
      (await screen.findByText("Wrong code. You have 3 attempts left.")).getAttribute("role"),
    ).toBe("alert");
    await userEvent.click(screen.getByRole("button", { name: en["codeEntry.submit"] }));
    expect((await screen.findByText(en["codeEntry.expired"])).getAttribute("role")).toBe("alert");
    expect(screen.getByRole("button", { name: en["codeEntry.startAgain"] })).toBeTruthy();
  });

  it("shows the blocked message when the redeem answers account_blocked (feature 7 FR-010)", async () => {
    sessionStorage.setItem(signInProgressKey, "/");
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/auth/handoff/status": json({ state: "code_needed" }),
      "POST /api/auth/handoff/redeem": json({ error: "account_blocked" }, 403),
    });
    await renderApp("/sign-in");
    const field = await screen.findByRole("textbox", { name: en["codeEntry.label"] });
    await userEvent.type(field, "482913");
    await userEvent.click(screen.getByRole("button", { name: en["codeEntry.submit"] }));
    const alert = await screen.findByText(en["signIn.error.blocked"]);
    expect(alert.getAttribute("role")).toBe("alert");
  });

  it("refuses a code that is not 6 digits without sending it", async () => {
    sessionStorage.setItem(signInProgressKey, "/");
    const calls = mockApi({
      ...signedOut,
      ...available,
      "GET /api/auth/handoff/status": json({ state: "code_needed" }),
    });
    await renderApp("/sign-in");
    await userEvent.type(
      await screen.findByRole("textbox", { name: en["codeEntry.label"] }),
      "12a",
    );
    await userEvent.click(screen.getByRole("button", { name: en["codeEntry.submit"] }));
    expect((await screen.findByText(en["codeEntry.invalidFormat"])).getAttribute("role")).toBe(
      "alert",
    );
    expect(calls.some((c) => c.path === "/api/auth/handoff/redeem")).toBe(false);
  });

  it("sends a signed-out user from / to /sign-in?next=", async () => {
    mockApi({ ...signedOut, ...available });
    await renderApp("/settings");
    await waitFor(() => expect(current.location).toBe("/sign-in?next=%2Fsettings"));
  });

  it.each([["nb"], ["en"]])(
    "has no axe violations in %s, with the code entry",
    async (language) => {
      sessionStorage.setItem(signInProgressKey, "/");
      mockApi({
        ...signedOut,
        ...available,
        "GET /api/auth/handoff/status": json({ state: "code_needed" }),
      });
      await renderApp("/sign-in?error=not_invited", [language]);
      await screen.findByRole("textbox");
      expect(document.documentElement.lang).toBe(language);
      expect(await expectNoAxeViolations()).toEqual([]);
    },
  );
});

describe("invite only on the sign-in page (feature 7b US1, FR-002, FR-003)", () => {
  it("always says that Muni is by invitation only", async () => {
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/about": json({ runBy: null, adminName: null }),
    });
    await renderApp("/sign-in");
    expect(await screen.findByText(en["inviteOnly.line"])).toBeTruthy();
  });

  it("says it also when About cannot be reached", async () => {
    mockApi({ ...signedOut, ...available, "GET /api/about": () => "offline" });
    await renderApp("/sign-in");
    expect(await screen.findByText(en["inviteOnly.line"])).toBeTruthy();
  });

  it("shows the administrator's \"Run by\" text when it is set, and no administrator's name", async () => {
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/about": json({ runBy: "Run by the Hvammen family", adminName: null }),
    });
    await renderApp("/sign-in");
    expect(await screen.findByText("Run by the Hvammen family")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Petter");
  });

  it("goes on to /join, keeping nothing of the error, for join_needed", async () => {
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/about": json({ runBy: null, adminName: null }),
      "GET /api/join": json({ error: "not_signed_in" }, 401),
    });
    await renderApp("/sign-in?error=join_needed");
    await waitFor(() => expect(current.location).toBe("/join"));
    expect(current.location).not.toContain("error");
  });

  it("shows the changed text for an older not_invited link", async () => {
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/about": json({ runBy: null, adminName: null }),
    });
    await renderApp("/sign-in?error=not_invited");
    expect(
      (await screen.findAllByRole("alert")).some(
        (el) => el.textContent === "Muni is by invitation only. Sign in again to ask to join.",
      ),
    ).toBe(true);
  });

  it("opens /join when the handoff says join", async () => {
    sessionStorage.setItem(signInProgressKey, "/");
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/about": json({ runBy: null, adminName: null }),
      "GET /api/auth/handoff/status": json({ state: "join" }),
      "GET /api/join": json({ error: "not_signed_in" }, 401),
    });
    await renderApp("/sign-in");
    await waitFor(() => expect(current.location).toBe("/join"));
    expect(sessionStorage.getItem(signInProgressKey)).toBeNull();
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    mockApi({
      ...signedOut,
      ...available,
      "GET /api/about": json({ runBy: "Run by the Hvammen family", adminName: null }),
    });
    await renderApp("/sign-in", [language]);
    await screen.findByText("Run by the Hvammen family");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("no install prompts before sign-in (feature 8 FR-009, US4)", () => {
  beforeEach(() => resetInstallTest());
  afterEach(() => resetInstallTest());

  it.each([
    ["prompt", () => offerInstall()],
    ["apple", () => fakeAppleDevice(agents.safari26)],
  ])("shows nothing about installing in mode %s", async (_, setUp) => {
    setUp();
    mockApi({ ...signedOut, ...available });
    await renderApp("/sign-in");
    await screen.findByRole("button", { name: en["signIn.button"] });
    expect(
      screen.queryByRole("region", { name: translations.en["install.card.heading"] }),
    ).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
