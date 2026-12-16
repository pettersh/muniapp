import { translations } from "@muni/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agents, fakeAppleDevice, offerInstall, resetInstallTest } from "./install-support";
import { browserWindow } from "../src/api";
import { muniInvitationKey } from "../src/store/join";
import { current, expectNoAxeViolations, json, kari, mockApi, renderApp } from "./support";

const en = translations.en;
// Built, not written out, so the secret scan does not take a test value for a key.
const token = "Ab1_".repeat(10) + "Cd2";
const signedOut = { "GET /api/me": json({ error: "not_signed_in" }, 401) };

describe("the invitation to Muni, /welcome#<token> (feature 7b US5)", () => {
  it("keeps the token in the tab, takes it out of the address bar, and asks a visitor to sign in", async () => {
    mockApi({ ...signedOut, "GET /api/session-status": json({ signIn: "available" }) });
    await renderApp(`/welcome#${token}`);
    expect(await screen.findByText(en["welcome.signIn"])).toBeTruthy();
    expect(sessionStorage.getItem(muniInvitationKey)).toBe(token);
    await waitFor(() => expect(current.location).toBe("/welcome"));
    expect(document.body.textContent).not.toContain(token);
  });

  it("starts a sign-in that carries the token as additionalData.muniInvitation", async () => {
    const assign = vi.spyOn(browserWindow, "assign").mockImplementation(() => undefined);
    const calls = mockApi({
      ...signedOut,
      "GET /api/session-status": json({ signIn: "available" }),
      "POST /api/auth/handoff/start": json({ handoffId: "h-1" }),
      "POST /api/auth/sign-in/social": json({ url: "https://login.example/authorize" }),
    });
    await renderApp(`/welcome#${token}`);
    await userEvent.click(await screen.findByRole("button", { name: en["welcome.signInButton"] }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://login.example/authorize"));
    const social = calls.find((c) => c.path === "/api/auth/sign-in/social");
    expect(social?.body).toMatchObject({ additionalData: { muniInvitation: token } });
    expect(JSON.stringify(social?.body)).not.toContain('"invitation"');
  });

  it("tells a user they already have access, forgets the token, and leaves the link unused", async () => {
    const calls = mockApi({
      "GET /api/me": json(kari),
      "POST /api/muni-invitations/lookup": json({ status: "member" }),
    });
    await renderApp(`/welcome#${token}`);
    expect(await screen.findByText(en["welcome.member"])).toBeTruthy();
    expect(calls.find((c) => c.path === "/api/muni-invitations/lookup")?.body).toEqual({ token });
    expect(sessionStorage.getItem(muniInvitationKey)).toBeNull();
    expect(screen.getByRole("link", { name: en["welcome.home"] })).toBeTruthy();
  });

  it("says there is no invitation when the page is opened without a token", async () => {
    mockApi({ ...signedOut, "GET /api/session-status": json({ signIn: "available" }) });
    await renderApp("/welcome");
    expect(await screen.findByText(en["welcome.none"])).toBeTruthy();
  });

  it("ignores a token that is not a token", async () => {
    mockApi({ ...signedOut, "GET /api/session-status": json({ signIn: "available" }) });
    await renderApp("/welcome#not-a-token");
    expect(await screen.findByText(en["welcome.none"])).toBeTruthy();
    expect(sessionStorage.getItem(muniInvitationKey)).toBeNull();
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    mockApi({ ...signedOut, "GET /api/session-status": json({ signIn: "available" }) });
    await renderApp(`/welcome#${token}`, [language]);
    await screen.findByRole("button", {
      name: translations[language as "en" | "nb"]["welcome.signInButton"],
    });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("no install prompts on /welcome (feature 8 FR-009, US4)", () => {
  beforeEach(() => resetInstallTest());
  afterEach(() => resetInstallTest());

  it.each([
    ["prompt", () => offerInstall()],
    ["apple", () => fakeAppleDevice(agents.safari26)],
  ])("shows nothing about installing in mode %s", async (_, setUp) => {
    setUp();
    mockApi({ ...signedOut, "GET /api/session-status": json({ signIn: "available" }) });
    await renderApp(`/welcome#${token}`);
    expect(await screen.findByText(en["welcome.signIn"])).toBeTruthy();
    expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
