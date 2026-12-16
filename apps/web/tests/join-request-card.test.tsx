import { translations, type JoinRequestItem, type JoinSignals } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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
const nb = translations.nb;
const day = 24 * 60 * 60 * 1000;
const now = Date.now();

const signals = (changes: Partial<JoinSignals> = {}): JoinSignals => ({
  users: 12,
  limit: 20,
  ifAllApproved: 14,
  active: 9,
  backer: {
    since: new Date(2026, 2, 5).getTime(),
    broughtIn: 3,
    broughtInActive: 3,
    broughtInBlocked: 0,
    blocked: false,
  },
  listGone: false,
  ...changes,
});

function request(changes: Partial<JoinRequestItem> & { name: string }): JoinRequestItem {
  const s = changes.signals ?? signals();
  return {
    id: crypto.randomUUID(),
    email: `${changes.name.toLowerCase().replace(/\W/g, "")}@example.com`,
    message: null,
    requestedAt: now - 2 * 60 * 60 * 1000,
    expiresAt: now + 12 * day,
    via: { kind: "list", backerName: "Kari" },
    signals: s,
    assessment: { warnings: [], notes: [] },
    ...changes,
  };
}

/** A server with the open requests, like the real one for the requests routes. */
function requestsServer(
  initial: JoinRequestItem[],
  extra: Record<string, (call: Call) => Response | "offline" | Promise<Response | "offline">> = {},
) {
  let requests = [...initial];
  const calls = mockApi({
    "GET /api/me": json({ ...kari, isAdmin: true, openJoinRequests: requests.length }),
    "GET /api/admin": json({ users: [] }),
    "GET /api/admin/allowlist": json({ entries: [] }),
    "GET /api/admin/requests": () =>
      Response.json({
        requests,
        unbackedOpen: requests.filter((r) => r.via.kind === "none").length,
      }),
    "GET /api/admin/invitations": json({ invitations: [] }),
    "GET /api/admin/settings": json({
      userLimit: 20,
      unbackedRequests: true,
      runBy: null,
      users: 12,
    }),
    ...Object.fromEntries(
      initial.flatMap((r) => [
        [
          `POST /api/admin/requests/${r.id}/approve`,
          () => {
            requests = requests.filter((x) => x.id !== r.id);
            return Response.json({ outcome: "approved", joinedList: true });
          },
        ],
        [
          `POST /api/admin/requests/${r.id}/decline`,
          () => {
            requests = requests.filter((x) => x.id !== r.id);
            return new Response(null, { status: 204 });
          },
        ],
      ]),
    ),
    ...extra,
  });
  return { calls };
}

const heading = () => screen.findByRole("heading", { level: 2, name: /^Requests to join/ });
const card = async (name: string) =>
  (await screen.findByRole("heading", { level: 3, name })).closest("li") as HTMLElement;

describe("requests to join on the admin page (feature 7b US3, contracts/screens.md)", () => {
  it("says no requests are waiting", async () => {
    requestsServer([]);
    await renderApp("/admin");
    expect((await heading()).textContent).toBe("Requests to join (0)");
    expect(screen.getByText(en["admin.requests.none"])).toBeTruthy();
  });

  it("is the first section, with the count in the heading, and a card per person with an h3", async () => {
    requestsServer([request({ name: "Nina Newcomer" }), request({ name: "Nils Newcomer" })]);
    await renderApp("/admin");
    const first = await heading();
    expect(first.textContent).toBe("Requests to join (2)");
    const sections = Array.from(document.querySelectorAll("main > section h2")).map(
      (h) => h.textContent,
    );
    expect(sections[0]).toBe("Requests to join (2)");
    expect(sections.slice(0, 3)).toEqual([
      "Requests to join (2)",
      en["admin.muniInvitations.heading"],
      en["admin.settings.heading"],
    ]);
    expect(screen.getAllByRole("heading", { level: 3, name: /Newcomer$/ })).toHaveLength(2);
  });

  it('reads the verdict first: "Within limits" with an icon, then the person and the numbers', async () => {
    requestsServer([request({ name: "Nina Newcomer", message: "Kari's friend" })]);
    await renderApp("/admin");
    const c = await card("Nina Newcomer");
    const text = c.textContent!;
    expect(text.indexOf("Within limits")).toBeLessThan(text.indexOf("nina"));
    expect(text.indexOf("nina")).toBeLessThan(text.indexOf("Users: 12 of 20"));
    expect(c.querySelector(".verdict svg")).toBeTruthy();
    expect(within(c).getByText("Kari's friend").closest("blockquote")).toBeTruthy();
    expect(within(c).getByText("nina" + "newcomer@example.com")).toBeTruthy();
    expect(within(c).getByText(/Asked 2 hours ago/)).toBeTruthy();
    expect(within(c).getByText("Invited by Kari to a shared list")).toBeTruthy();
    expect(
      within(c).getByText("Users: 12 of 20. With this request and 1 other waiting: 14"),
    ).toBeTruthy();
    expect(within(c).getByText("Active in the last 30 days: 9 of 12")).toBeTruthy();
    expect(
      within(c).getByText(
        "Kari: using Muni since March 2026, has brought in 3 people, 3 active, 0 blocked",
      ),
    ).toBeTruthy();
  });

  it("writes out each warning as text with the count first, and the notes after", async () => {
    requestsServer([
      request({
        name: "Warned Person",
        signals: signals({
          users: 20,
          ifAllApproved: 21,
          backer: {
            since: 1,
            broughtIn: 2,
            broughtInActive: 1,
            broughtInBlocked: 1,
            blocked: true,
          },
          listGone: true,
        }),
        assessment: {
          warnings: ["over_limit", "backer_blocked", "brought_in_blocked"],
          notes: ["list_gone"],
        },
      }),
      request({
        name: "Lone Person",
        via: { kind: "none" },
        signals: signals({ backer: null }),
        assessment: { warnings: [], notes: ["no_backer"] },
      }),
    ]);
    await renderApp("/admin");
    const warned = await card("Warned Person");
    expect(within(warned).getByText("3 warnings")).toBeTruthy();
    for (const line of [
      "Approving takes Muni over its user limit (21 of 20).",
      "Someone Kari brought in has been blocked.",
      "Kari is blocked.",
    ]) {
      expect(within(warned).getByText(line)).toBeTruthy();
    }
    expect(within(warned).getByText(en["admin.requests.note.list_gone"])).toBeTruthy();
    const lone = await card("Lone Person");
    expect(within(lone).getByText("Within limits")).toBeTruthy();
    expect(within(lone).getByText(en["admin.requests.note.no_backer"])).toBeTruthy();
    expect(within(lone).getByText(en["admin.requests.via.none"])).toBeTruthy();
    expect(within(lone).queryByText(/using Muni since/)).toBeNull();
  });

  it("shows a message with a link or markup as plain text, never as a link", async () => {
    requestsServer([
      request({ name: "Nina Newcomer", message: "see https://evil.example <b>hi</b>" }),
    ]);
    await renderApp("/admin");
    const c = await card("Nina Newcomer");
    expect(within(c).getByText("see https://evil.example <b>hi</b>")).toBeTruthy();
    expect(c.querySelector("a, b")).toBeNull();
  });

  it("names the buttons after the person, approves at once, announces it and removes the card", async () => {
    const { calls } = requestsServer([request({ name: "Nina Newcomer" })]);
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Approve request from Nina Newcomer" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("Nina Newcomer was let in"),
    );
    expect(screen.queryByRole("heading", { level: 3, name: "Nina Newcomer" })).toBeNull();
    expect(calls.find((c) => c.path.endsWith("/approve"))?.body).toEqual({});
    expect((await heading()).textContent).toBe("Requests to join (0)");
  });

  it("moves focus to the next card's heading after a decision, or to the section's heading", async () => {
    requestsServer([request({ name: "Ann One" }), request({ name: "Bob Two" })]);
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Approve request from Ann One" }),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 3, name: "Bob Two" }),
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Approve request from Bob Two" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(document.getElementById("admin-requests-heading")),
    );
  });

  it("asks before declining, names the person, and announces it", async () => {
    const { calls } = requestsServer([request({ name: "Nina Newcomer" })]);
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Decline request from Nina Newcomer" }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Decline the request from Nina Newcomer?",
    });
    expect(within(dialog).getByText("They can ask again in 30 days.")).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith("/decline"))).toBe(false);
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["admin.requests.decline.confirm"] }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.requests.declined"]),
    );
    expect(calls.some((c) => c.path.endsWith("/decline"))).toBe(true);
  });

  it("lets Escape close the decline dialog, and returns focus to the button", async () => {
    requestsServer([request({ name: "Nina Newcomer" })]);
    await renderApp("/admin");
    const button = await screen.findByRole("button", {
      name: "Decline request from Nina Newcomer",
    });
    await userEvent.click(button);
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("asks to confirm over the limit with the numbers, and approves anyway", async () => {
    let confirmed: unknown = null;
    const r = request({ name: "Nina Newcomer" });
    const { calls } = requestsServer([r], {
      [`POST /api/admin/requests/${r.id}/approve`]: (call) => {
        if ((call.body as { confirmOverLimit?: boolean }).confirmOverLimit) {
          confirmed = call.body;
          return Response.json({ outcome: "approved", joinedList: true });
        }
        return Response.json({ error: "over_limit", users: 20, limit: 20 }, { status: 409 });
      },
    });
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Approve request from Nina Newcomer" }),
    );
    const dialog = await screen.findByRole("alertdialog", { name: en["admin.overLimit.title"] });
    expect(
      within(dialog).getByText("Muni has 20 users, and its limit is 20. Approve anyway?"),
    ).toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["admin.overLimit.approve"] }),
    );
    await waitFor(() => expect(confirmed).toEqual({ confirmOverLimit: true }));
    expect(calls.filter((c) => c.path.endsWith("/approve"))).toHaveLength(2);
  });

  it("cancels the over-limit dialog without approving", async () => {
    const r = request({ name: "Nina Newcomer" });
    const { calls } = requestsServer([r], {
      [`POST /api/admin/requests/${r.id}/approve`]: () =>
        Response.json({ error: "over_limit", users: 20, limit: 20 }, { status: 409 }),
    });
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Approve request from Nina Newcomer" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: en["common.cancel"] }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(calls.filter((c) => c.path.endsWith("/approve"))).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 3, name: "Nina Newcomer" })).toBeTruthy();
  });

  it("says a request was already decided on 409, and reloads the section", async () => {
    const r = request({ name: "Nina Newcomer" });
    let decided = false;
    const { calls } = requestsServer([r], {
      "GET /api/admin/requests": () =>
        Response.json({ requests: decided ? [] : [r], unbackedOpen: 0 }),
      [`POST /api/admin/requests/${r.id}/approve`]: () => {
        decided = true;
        return Response.json({ error: "decided", status: "declined" }, { status: 409 });
      },
    });
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Approve request from Nina Newcomer" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.requests.decided"]),
    );
    await waitFor(() =>
      expect(screen.queryByRole("heading", { level: 3, name: "Nina Newcomer" })).toBeNull(),
    );
    expect(calls.filter((c) => c.path === "/api/admin/requests").length).toBeGreaterThan(1);
  });

  it("says a connection is needed when deciding offline, and keeps the card", async () => {
    const r = request({ name: "Nina Newcomer" });
    requestsServer([r], { [`POST /api/admin/requests/${r.id}/approve`]: () => "offline" });
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Approve request from Nina Newcomer" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.offline"]),
    );
    expect(screen.getByRole("heading", { level: 3, name: "Nina Newcomer" })).toBeTruthy();
  });

  it("scrolls to and focuses the card of /admin?request=<id>", async () => {
    const a = request({ name: "Ann One" });
    const b = request({ name: "Bob Two" });
    requestsServer([a, b]);
    await renderApp(`/admin?request=${b.id}`);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 3, name: "Bob Two" }),
      ),
    );
  });

  it("says the request was already decided for /admin?request= with an unknown request", async () => {
    requestsServer([request({ name: "Ann One" })]);
    await renderApp(`/admin?request=${crypto.randomUUID()}`);
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.requests.decided"]),
    );
    expect(current.location).toContain("/admin");
  });

  it("shows the Norwegian texts", async () => {
    requestsServer([request({ name: "Nina Newcomer" })]);
    await renderApp("/admin", ["nb"]);
    const c = await card("Nina Newcomer");
    expect(within(c).getByText(nb["admin.requests.verdict.ok"])).toBeTruthy();
    expect(
      within(c).getByRole("button", { name: "Godkjenn forespørselen fra Nina Newcomer" }),
    ).toBeTruthy();
  });

  it.each([["en"], ["nb"]])(
    "has no axe violations with cards and warnings, in %s",
    async (language) => {
      requestsServer([
        request({ name: "Nina Newcomer", message: "Hello" }),
        request({
          name: "Warned Person",
          signals: signals({ users: 20 }),
          assessment: { warnings: ["over_limit"], notes: ["list_gone"] },
        }),
        request({
          name: "Lone Person",
          via: { kind: "none" },
          signals: signals({ backer: null }),
          assessment: { warnings: [], notes: ["no_backer"] },
        }),
      ]);
      await renderApp("/admin", [language]);
      await card("Nina Newcomer");
      expect(await expectNoAxeViolations()).toEqual([]);
    },
  );

  it("has no axe violations with the decline dialog open", async () => {
    requestsServer([request({ name: "Nina Newcomer" })]);
    await renderApp("/admin");
    await userEvent.click(
      await screen.findByRole("button", { name: "Decline request from Nina Newcomer" }),
    );
    await screen.findByRole("alertdialog");
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
