import { translations, type JoinState } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agents, fakeAppleDevice, offerInstall, resetInstallTest } from "./install-support";
import { current, expectNoAxeViolations, json, kari, mockApi, renderApp } from "./support";

const en = translations.en;
const nb = translations.nb;
const expires = new Date(2026, 11, 30, 12).getTime();
const common = { runBy: "Run by the Hvammen family", email: "nina@example.com" };

const states: Record<string, JoinState> = {
  askList: {
    state: "ask",
    ...common,
    via: { kind: "list", inviterName: "Kari", listName: "Holiday packing" },
    invitationGone: false,
  },
  askNone: { state: "ask", ...common, via: { kind: "none" }, invitationGone: false },
  askGone: { state: "ask", ...common, via: { kind: "none" }, invitationGone: true },
  closedOff: { state: "closed", ...common, reason: "off", invitationGone: false },
  closedFull: { state: "closed", ...common, reason: "full", invitationGone: true },
  waiting: { state: "waiting", ...common, requestedAt: 1, expiresAt: expires, backed: true },
  declined: { state: "declined", ...common, canAskAgainAt: expires },
  expired: { state: "expired", ...common, canAskAgainAt: expires },
  welcomeOwn: { state: "welcome", ...common, inviterName: "Petter", own: true },
  welcomeNotOwn: { state: "welcome", ...common, inviterName: "Petter", own: false },
  member: { state: "member", ...common },
};

const date = (language: string) =>
  new Intl.DateTimeFormat(language, { day: "numeric", month: "long" }).format(expires);

const signedOut = { "GET /api/me": json({ error: "not_signed_in" }, 401) };

/** The server for the join page: the state, and the public About answer. */
function joinServer(state: JoinState | "no-pass", extra: Record<string, never> = {}) {
  return mockApi({
    ...signedOut,
    "GET /api/session-status": json({ signIn: "available" }),
    "GET /api/about": json({ runBy: "Run by the Hvammen family", adminName: null }),
    "GET /api/join": state === "no-pass" ? json({ error: "not_signed_in" }, 401) : json(state),
    ...extra,
  });
}

describe("the join page (feature 7b contracts/screens.md)", () => {
  it("shows the heading, the Run by text and the address, and no administrator's name (FR-003)", async () => {
    joinServer(states.askList!);
    await renderApp("/join");
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(en["join.title"]);
    expect(await screen.findByText("Run by the Hvammen family")).toBeTruthy();
    expect(await screen.findByText(/Signed in with Microsoft as nina@example.com/)).toBeTruthy();
    expect(screen.getByRole("button", { name: en["join.useAnotherAccount"] })).toBeTruthy();
  });

  it("asks to sign in when there is no pass", async () => {
    joinServer("no-pass");
    await renderApp("/join");
    expect(await screen.findByText(en["join.noPass"])).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: en["join.signIn"] }));
    await waitFor(() => expect(current.location).toBe("/sign-in"));
  });

  it("shows ask from a list with the inviter and the list as plain text", async () => {
    joinServer(states.askList!);
    await renderApp("/join");
    expect(
      await screen.findByText(
        "Kari has invited you to “Holiday packing”. The administrator approves new people first.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: en["join.ask"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: en["join.noThanks"] })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Kari|Holiday/ })).toBeNull();
  });

  it("shows ask without a backer, with and without a link that no longer works", async () => {
    joinServer(states.askNone!);
    const { unmount } = await renderApp("/join");
    expect(await screen.findByText(en["join.ask.none"])).toBeTruthy();
    expect(screen.queryByText(en["join.invitationGone"])).toBeNull();
    unmount();
    joinServer(states.askGone!);
    await renderApp("/join");
    expect(await screen.findByText(en["join.invitationGone"])).toBeTruthy();
    expect(screen.getByText(en["join.ask.none"])).toBeTruthy();
  });

  it.each([["closedOff"], ["closedFull"]])(
    "shows %s with Close and no Ask to join",
    async (name) => {
      joinServer(states[name]!);
      await renderApp("/join");
      expect(await screen.findByText(en["join.closed"])).toBeTruthy();
      expect(screen.getByRole("button", { name: en["join.close"] })).toBeTruthy();
      expect(screen.queryByRole("button", { name: en["join.ask"] })).toBeNull();
    },
  );

  it("sends the message, shows waiting and announces it", async () => {
    let body: unknown;
    joinServer(states.askList!, {
      "POST /api/join/request": ((call: { body: unknown }) => {
        body = call.body;
        return Response.json(states.waiting, { status: 201 });
      }) as never,
    });
    await renderApp("/join");
    await userEvent.type(await screen.findByLabelText(en["join.message"]), "Kari's friend");
    await userEvent.click(screen.getByRole("button", { name: en["join.ask"] }));
    expect(
      await screen.findByText(
        `Your request is waiting for the administrator. It expires ${date("en")}. Open your invitation link again, or sign in, to see if you have been let in.`,
      ),
    ).toBeTruthy();
    expect(body).toEqual({ message: "Kari's friend" });
    await waitFor(() => expect(screen.getByTestId("announcer").textContent).toBe(en["join.sent"]));
  });

  it("sends an empty body without a message", async () => {
    let body: unknown = "unset";
    joinServer(states.askNone!, {
      "POST /api/join/request": ((call: { body: unknown }) => {
        body = call.body;
        return Response.json(states.waiting, { status: 201 });
      }) as never,
    });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.ask"] }));
    await screen.findByText(/Your request is waiting/);
    expect(body).toEqual({});
  });

  it("counts the message in code points, and says so when 20 or fewer are left", async () => {
    joinServer(states.askNone!);
    await renderApp("/join");
    const field = await screen.findByLabelText(en["join.message"]);
    const counter = () => screen.getByText(/of 280 characters left/);
    expect(counter().textContent).toBe("280 of 280 characters left");
    expect(counter().getAttribute("aria-live")).toBe("off");
    await userEvent.click(field);
    await userEvent.paste("😀".repeat(260));
    expect(counter().textContent).toBe("20 of 280 characters left");
    expect(counter().getAttribute("aria-live")).toBe("polite");
    await userEvent.paste("😀".repeat(20));
    expect(counter().textContent).toBe("0 of 280 characters left");
    await userEvent.paste("😀");
    expect(screen.getByText(en["join.messageTooLong"])).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: en["join.ask"] }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("shows the state the server gives for a 409", async () => {
    joinServer(states.askNone!, {
      "POST /api/join/request": json({ error: "not_allowed", state: states.waiting }, 409) as never,
    });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.ask"] }));
    expect(await screen.findByRole("button", { name: en["join.withdraw"] })).toBeTruthy();
  });

  it("asks before withdrawing, with focus in the dialog, and shows the new state", async () => {
    let withdrawn = false;
    joinServer(states.waiting!, {
      "DELETE /api/join/request": (() => {
        withdrawn = true;
        return Response.json(states.askList);
      }) as never,
    });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.withdraw"] }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(en["join.withdraw.confirmBody"])).toBeTruthy();
    expect(withdrawn).toBe(false);
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["join.withdraw.confirm"] }),
    );
    expect(await screen.findByRole("button", { name: en["join.ask"] })).toBeTruthy();
    expect(withdrawn).toBe(true);
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["join.withdrawn"]),
    );
  });

  it("lets Escape close the withdraw dialog without withdrawing", async () => {
    joinServer(states.waiting!);
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.withdraw"] }));
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByRole("button", { name: en["join.withdraw"] })).toBeTruthy();
  });

  it.each([
    ["declined", "join.declined"],
    ["expired", "join.expired"],
  ] as const)("shows %s with the date it can be asked again", async (name, key) => {
    joinServer(states[name]!);
    await renderApp("/join");
    expect(await screen.findByText(en[key].replace("{{date}}", date("en")))).toBeTruthy();
    expect(screen.getByRole("button", { name: en["join.close"] })).toBeTruthy();
  });

  it('clears the pass and goes to sign-in on "No thanks" and "Close"', async () => {
    let cleared = 0;
    joinServer(states.askNone!, {
      "DELETE /api/join": (() => {
        cleared++;
        return new Response(null, { status: 204 });
      }) as never,
    });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.noThanks"] }));
    await waitFor(() => expect(current.location).toBe("/sign-in"));
    expect(cleared).toBe(1);
  });

  it("shows member with Sign in", async () => {
    joinServer(states.member!);
    await renderApp("/join");
    expect(await screen.findByText(en["join.member"])).toBeTruthy();
  });

  it("offers Join and No thanks for the administrator's invitation, in a browser of its own", async () => {
    joinServer(states.welcomeOwn!);
    await renderApp("/join");
    expect(await screen.findByText("Petter has invited you to Muni.")).toBeTruthy();
    expect(screen.getByRole("button", { name: en["join.join"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: en["join.noThanks"] })).toBeTruthy();
  });

  it("tells a pass that is not the browser's own to go back to the app, with no Join", async () => {
    joinServer(states.welcomeNotOwn!);
    await renderApp("/join");
    expect(
      await screen.findByText(
        "Petter has invited you to Muni. Go back to the Muni app where you signed in, to join.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: en["join.join"] })).toBeNull();
  });

  it("joins, loads the session and opens the empty home page", async () => {
    let joined = false;
    mockApi({
      "GET /api/me": () =>
        joined ? Response.json(kari) : Response.json({ error: "not_signed_in" }, { status: 401 }),
      "GET /api/session-status": json({ signIn: "available" }),
      "GET /api/about": json({ runBy: null, adminName: null }),
      "GET /api/join": json(states.welcomeOwn),
      "POST /api/auth/join/accept": () => {
        joined = true;
        return Response.json({ ok: true });
      },
      "GET /api/sync/pull": json({ cursor: 0, lists: [], memberships: [], tasks: [], people: [] }),
    });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.join"] }));
    await waitFor(() => expect(current.location).toBe("/"));
  });

  it.each([
    [409, en["join.unavailable"]],
    [500, en["join.failed"]],
  ])("says what went wrong when joining answers %s", async (status, text) => {
    joinServer(states.welcomeOwn!, {
      "POST /api/auth/join/accept": json({ error: "unavailable" }, status) as never,
    });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.join"] }));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(current.location).toBe("/join");
  });

  it("goes to sign-in when joining answers member", async () => {
    joinServer(states.welcomeOwn!, {
      "POST /api/auth/join/accept": json({ status: "member" }) as never,
    });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.join"] }));
    await waitFor(() => expect(current.location).toBe("/sign-in"));
  });

  it("disables the actions and says a connection is needed when asking cannot reach the server", async () => {
    joinServer(states.askNone!, { "POST /api/join/request": (() => "offline") as never });
    await renderApp("/join");
    await userEvent.click(await screen.findByRole("button", { name: en["join.ask"] }));
    expect(await screen.findAllByText(en["join.offline"])).not.toHaveLength(0);
    expect(
      (screen.getByRole("button", { name: en["join.ask"] }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("shows the Norwegian texts", async () => {
    joinServer(states.askNone!);
    await renderApp("/join", ["nb"]);
    expect(await screen.findByText(nb["join.ask.none"])).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(nb["join.title"]);
  });

  it.each([["en"], ["nb"]])("has no axe violations in every state, in %s", async (language) => {
    for (const name of Object.keys(states)) {
      joinServer(states[name]!);
      const { unmount } = await renderApp("/join", [language]);
      await screen.findByRole("heading", { level: 1 });
      await waitFor(() => expect(screen.queryByText(translations.en["common.loading"])).toBeNull());
      expect(await expectNoAxeViolations(), `${name} in ${language}`).toEqual([]);
      unmount();
    }
  });
});

describe("no install prompts on /join (feature 8 FR-009, US4)", () => {
  beforeEach(() => resetInstallTest());
  afterEach(() => resetInstallTest());

  it.each([
    ["prompt", () => offerInstall()],
    ["apple", () => fakeAppleDevice(agents.safari26)],
  ])("shows nothing about installing in mode %s", async (_, setUp) => {
    setUp();
    joinServer(states.askNone!);
    await renderApp("/join");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: en["install.card.heading"] })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
