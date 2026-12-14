import { translations } from "@muni/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { invitationKey } from "../src/store/sharing";
import { emptyPage, listsApi, testId } from "./lists-support";
import { current, expectNoAxeViolations, json, mockApi, renderApp } from "./support";

const en = translations.en;
const nb = translations.nb;
// 43 characters, as a real token. Built, not written out, so the secret scan does not take it for a key.
const token = "Ab1_".repeat(10) + "Cd2";
const valid = json({ status: "valid", listName: "Groceries", inviterName: "Anna" });

describe("the invitation page (US1, feature 4 research R11)", () => {
  it("keeps the token from the fragment, takes it out of the address bar, and shows the invitation", async () => {
    const { calls } = { calls: listsApi({ "POST /api/invitations/lookup": valid }).calls };
    await renderApp(`/invite#${token}`);
    expect(
      await screen.findByText(
        en["invite.valid"].replace("{{inviter}}", "Anna").replace("{{list}}", "Groceries"),
      ),
    ).toBeTruthy();
    expect(sessionStorage.getItem(invitationKey)).toBe(token);
    expect(current.location).toBe("/invite");
    expect(calls.find((c) => c.path === "/api/invitations/lookup")?.body).toEqual({ token });
  });

  it("sends a person without a session to sign in, keeping the token", async () => {
    mockApi({
      "GET /api/me": json({ error: "not_signed_in" }, 401),
      "GET /api/session-status": json({ signIn: "available" }),
    });
    await renderApp(`/invite#${token}`);
    await waitFor(() =>
      expect(current.location).toBe(`/sign-in?next=${encodeURIComponent("/invite")}`),
    );
    expect(sessionStorage.getItem(invitationKey)).toBe(token);
  });

  it("opens the list for someone who is already a member", async () => {
    const listId = testId();
    listsApi({ "POST /api/invitations/lookup": json({ status: "member", listId }) });
    await renderApp(`/invite#${token}`);
    await waitFor(() => expect(current.location).toBe(`/lists/${listId}`));
    expect(await screen.findByText(en["invite.member"])).toBeTruthy();
    expect(sessionStorage.getItem(invitationKey)).toBeNull();
  });

  it("says a link that no longer works needs a new one, and forgets it", async () => {
    listsApi({ "POST /api/invitations/lookup": json({ status: "unavailable" }) });
    await renderApp(`/invite#${token}`);
    expect(await screen.findByText(en["invite.unavailable"])).toBeTruthy();
    expect(sessionStorage.getItem(invitationKey)).toBeNull();
  });

  it("says joining needs a connection when offline", async () => {
    listsApi({ "POST /api/invitations/lookup": () => "offline" });
    await renderApp(`/invite#${token}`);
    expect(await screen.findByText(en["invite.offline"])).toBeTruthy();
    expect(sessionStorage.getItem(invitationKey)).toBe(token);
  });

  it("joins, syncs, announces it and opens the list", async () => {
    const listId = testId();
    const list = {
      id: listId,
      name: "Groceries",
      color: "blue",
      createdAt: 1,
      updatedAt: 1,
      deletedAt: null,
    };
    let joined = false;
    listsApi({
      "POST /api/invitations/lookup": valid,
      "POST /api/invitations/accept": () => {
        joined = true;
        return Response.json({ listId });
      },
      "GET /api/sync/pull": () =>
        Response.json(emptyPage(joined ? { lists: [list], version: 5 } : {})),
    });
    await renderApp(`/invite#${token}`);
    await userEvent.click(await screen.findByRole("button", { name: en["invite.join"] }));
    await waitFor(() => expect(current.location).toBe(`/lists/${listId}`));
    expect(await screen.findByRole("heading", { level: 1, name: "Groceries" })).toBeTruthy();
    expect(screen.getByTestId("announcer").textContent).toBe(
      en["invite.joined"].replace("{{list}}", "Groceries"),
    );
    expect(sessionStorage.getItem(invitationKey)).toBeNull();
  });

  it("'No thanks' leaves for the home page when the person had an account", async () => {
    const { calls } = listsApi({
      "POST /api/invitations/lookup": valid,
      "POST /api/invitations/decline": json({ accountDeleted: false }),
    });
    await renderApp(`/invite#${token}`);
    await userEvent.click(await screen.findByRole("button", { name: en["invite.decline"] }));
    await waitFor(() => expect(current.location).toBe("/"));
    expect(calls.some((c) => c.path === "/api/invitations/accept")).toBe(false);
    expect(sessionStorage.getItem(invitationKey)).toBeNull();
  });

  it("'No thanks' from a new account goes to the sign-in page with a message", async () => {
    listsApi({
      "POST /api/invitations/lookup": valid,
      "POST /api/invitations/decline": json({ accountDeleted: true }),
      "GET /api/session-status": json({ signIn: "available" }),
    });
    await renderApp(`/invite#${token}`);
    await userEvent.click(await screen.findByRole("button", { name: en["invite.decline"] }));
    await waitFor(() => expect(current.location).toBe("/sign-in?info=declined"));
    expect(await screen.findByText(en["signIn.info.declined"])).toBeTruthy();
  });

  it.each([
    ["en", en],
    ["nb", nb],
  ] as const)("has no axe violations in %s", async (language, texts) => {
    listsApi({ "POST /api/invitations/lookup": valid });
    await renderApp(`/invite#${token}`, [language]);
    await screen.findByRole("button", { name: texts["invite.join"] });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
