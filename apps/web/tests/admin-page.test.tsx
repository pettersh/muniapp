import { translations, type AdminUser } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations, json, kari, mockApi, renderApp, type Call } from "./support";

const en = translations.en;
const addedAt = new Date(2026, 11, 10, 12).getTime();
const added = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
}).format(addedAt);

const now = new Date(2026, 11, 15, 12).getTime();

/** Feature 7b's sections: no requests, no links, default settings. */
const sevenB = {
  "GET /api/admin/requests": json({ requests: [], unbackedOpen: 0 }),
  "GET /api/admin/invitations": json({ invitations: [] }),
  "GET /api/admin/settings": json({ userLimit: 20, unbackedRequests: true, runBy: null, users: 2 }),
};
const day = 24 * 60 * 60 * 1000;

function user(overrides: Partial<AdminUser> & { name: string }): AdminUser {
  return {
    id: crypto.randomUUID(),
    email: `${overrides.name.toLowerCase().replace(/\W/g, "")}@example.com`,
    methods: ["microsoft"],
    signedUpAt: now - 100 * day,
    lastActiveAt: null,
    listCount: 0,
    isAdmin: false,
    via: { kind: "allowlist" },
    blockedAt: null,
    ...overrides,
  };
}

const people = {
  ada: user({
    name: "Ada Admin",
    isAdmin: true,
    via: { kind: "admin" },
    signedUpAt: now - 200 * day,
    lastActiveAt: now - 1000,
    listCount: 3,
  }),
  nina: user({
    name: "Nina Newcomer",
    signedUpAt: now - 2 * day,
    lastActiveAt: now - 3 * day,
    listCount: 1,
    via: { kind: "invitation", inviterName: "Ada Admin" },
  }),
  orla: user({
    name: "Orla Orphan",
    signedUpAt: now - 5 * day,
    via: { kind: "invitation", inviterName: null },
  }),
  ola: user({ name: "Ola Old", signedUpAt: now - 60 * day, lastActiveAt: now - 40 * day }),
  zed: user({ name: "Zed Zebra", signedUpAt: now - 90 * day, lastActiveAt: now - day }),
};

/** A server with users, like the real one for `GET /api/admin` and the block routes. */
function adminServer(initial: AdminUser[] = Object.values(people)) {
  const users = initial.map((u) => ({ ...u }));
  const calls = mockApi({
    "GET /api/me": json({ ...kari, isAdmin: true }),
    "GET /api/admin": () => Response.json({ users }),
    "GET /api/admin/allowlist": json({ entries: [] }),
    ...sevenB,
    ...Object.fromEntries(
      users.flatMap((u) => [
        [
          `PUT /api/admin/users/${u.id}/block`,
          () => {
            u.blockedAt = now;
            return Response.json(u);
          },
        ],
        [
          `DELETE /api/admin/users/${u.id}/block`,
          () => {
            u.blockedAt = null;
            return Response.json(u);
          },
        ],
      ]),
    ),
  });
  return { users, calls };
}

afterEach(() => {
  vi.useRealTimers();
});

/** The rows of a section, by the name each row is labelled with. */
function rowNames(section: HTMLElement): string[] {
  return within(section)
    .queryAllByRole("listitem")
    .map((row) => row.querySelector(".admin-user-name span")!.textContent!);
}

const usersSection = () => screen.getByRole("region", { name: /^Users \(/ });
const newSection = () => screen.getByRole("region", { name: /^New in the last 30 days/ });

describe("the admin page: users (feature 7 US1, US2, US4)", () => {
  it("lists every user with name, email, way in, method, dates, lists and status", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    adminServer();
    await renderApp("/admin");
    expect(await screen.findByRole("heading", { level: 2, name: "Users (5)" })).toBeTruthy();
    const section = usersSection();
    expect(rowNames(section)).toEqual([
      "Nina Newcomer",
      "Orla Orphan",
      "Ola Old",
      "Zed Zebra",
      "Ada Admin",
    ]);
    const nina = within(section).getByRole("listitem", { name: "Nina Newcomer" });
    expect(within(nina).getByText("ninanewcomer@example.com")).toBeTruthy();
    expect(within(nina).getByText(/Invited by Ada Admin/)).toBeTruthy();
    expect(within(nina).getByText(/Microsoft/)).toBeTruthy();
    expect(within(nina).getByText("1 list")).toBeTruthy();
    expect(within(nina).getByText(en["admin.status.active"])).toBeTruthy();
    // Last active is relative, and carries the full date in its name.
    const time = nina.querySelector("time")!;
    expect(time.textContent).toContain("3 days ago");
    expect(time.textContent).toMatch(/\(\w+ \d{1,2}, 2026\)/);
    expect(time.getAttribute("datetime")).toBe(new Date(now - 3 * day).toISOString());
    // Initials are hidden from screen readers, and no picture is shown.
    expect(nina.querySelector(".initials")!.getAttribute("aria-hidden")).toBe("true");
    expect(nina.querySelector("img")).toBeNull();
    expect(within(section).getByRole("listitem", { name: "Orla Orphan" }).textContent).toContain(
      en["admin.user.neverActive"],
    );
  });

  it("marks the administrator with (you) and a badge, and gives them no block button", async () => {
    adminServer();
    await renderApp("/admin");
    await screen.findByRole("heading", { level: 2, name: "Users (5)" });
    const ada = within(usersSection()).getByRole("listitem", { name: /Ada Admin/ });
    expect(within(ada).getByText(en["admin.user.you"])).toBeTruthy();
    expect(within(ada).getByText(en["admin.user.administrator"])).toBeTruthy();
    expect(within(ada).queryByRole("button")).toBeNull();
    const buttons = within(usersSection()).getAllByRole("button", { name: /^Block / });
    expect(buttons.map((b) => b.getAttribute("aria-label"))).not.toContain("Block Ada Admin");
  });

  it("sorts by name with a collator, and by last active with unknown last", async () => {
    adminServer();
    await renderApp("/admin");
    await screen.findByRole("heading", { level: 2, name: "Users (5)" });
    await userEvent.click(screen.getByRole("button", { name: /Sort by/ }));
    await userEvent.click(await screen.findByRole("option", { name: en["admin.users.sort.name"] }));
    expect(rowNames(usersSection())).toEqual([
      "Ada Admin",
      "Nina Newcomer",
      "Ola Old",
      "Orla Orphan",
      "Zed Zebra",
    ]);
    await userEvent.click(screen.getByRole("button", { name: /Sort by/ }));
    await userEvent.click(
      await screen.findByRole("option", { name: en["admin.users.sort.lastActive"] }),
    );
    expect(rowNames(usersSection())).toEqual([
      "Ada Admin",
      "Zed Zebra",
      "Nina Newcomer",
      "Ola Old",
      "Orla Orphan",
    ]);
  });

  it("shows new users first, newest first, with their count, and the way in of each", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    adminServer();
    await renderApp("/admin");
    expect(
      await screen.findByRole("heading", { level: 2, name: "New in the last 30 days (2)" }),
    ).toBeTruthy();
    expect(rowNames(newSection())).toEqual(["Nina Newcomer", "Orla Orphan"]);
    expect(within(newSection()).getByText(/Invited by a deleted user/)).toBeTruthy();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    // Feature 7b's three sections come first; feature 7's follow in their order.
    expect(headings.slice(0, 5)).toEqual([
      "Requests to join (0)",
      en["admin.muniInvitations.heading"],
      en["admin.settings.heading"],
      "New in the last 30 days (2)",
      "Users (5)",
    ]);
  });

  it("says so when no user is new", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    adminServer([people.ada, people.zed]);
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.new.none"])).toBeTruthy();
  });

  it("shows each way in in Norwegian too", async () => {
    adminServer([people.nina, people.orla]);
    await renderApp("/admin", ["nb"]);
    expect((await screen.findAllByText(/Invitert av Ada Admin/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Invitert av en slettet bruker/).length).toBeGreaterThan(0);
  });

  it("renders 100 users as one list, with no link to a list and one count of lists", async () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      user({ name: `Person ${String(i).padStart(3, "0")}`, listCount: i % 4 }),
    );
    adminServer(many);
    await renderApp("/admin");
    await screen.findByRole("heading", { level: 2, name: "Users (100)" });
    expect(within(usersSection()).getAllByRole("listitem")).toHaveLength(100);
    expect(within(usersSection()).queryAllByRole("link")).toHaveLength(0);
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("shows the offline notice, and loads when the device comes online", async () => {
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin/requests": () => "offline",
      "GET /api/admin": () => "offline",
      "GET /api/admin/allowlist": json({ entries: [] }),
    });
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.offline"])).toBeTruthy();
    expect(screen.queryByText(en["common.loading"])).toBeNull();
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      ...sevenB,
      "GET /api/admin": json({ users: [people.nina] }),
      "GET /api/admin/allowlist": json({ entries: [] }),
    });
    await userEvent.click(screen.getByRole("button", { name: en["admin.retry"] }));
    expect(
      (await screen.findAllByText("Nina Newcomer", { selector: "span" })).length,
    ).toBeGreaterThan(0);
  });

  it("says it failed, and tries again", async () => {
    let fail = true;
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      ...sevenB,
      "GET /api/admin": () =>
        fail
          ? Response.json({ error: "internal" }, { status: 500 })
          : Response.json({ users: [people.nina] }),
      "GET /api/admin/allowlist": json({ entries: [] }),
    });
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.loadFailed"])).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: en["admin.retry"] }));
    expect(
      (await screen.findAllByText("Nina Newcomer", { selector: "span" })).length,
    ).toBeGreaterThan(0);
  });

  it("keeps the allowlist on the page", async () => {
    adminServer();
    await renderApp("/admin");
    expect(
      await screen.findByRole("heading", { level: 2, name: en["allowlist.title"] }),
    ).toBeTruthy();
  });
});

describe("the admin page: blocking (feature 7 US3)", () => {
  async function openBlock(name = "Nina Newcomer") {
    const server = adminServer();
    await renderApp("/admin");
    await screen.findByRole("heading", { level: 2, name: "Users (5)" });
    const row = within(usersSection()).getByRole("listitem", { name });
    const button = within(row).getByRole("button", { name: `Block ${name}` });
    await userEvent.click(button);
    const dialog = await screen.findByRole("alertdialog", { name: `Block ${name}?` });
    return { ...server, row, button, dialog };
  }

  it("asks first, with focus on Cancel, and Escape closes it and returns focus", async () => {
    const { button, dialog, calls } = await openBlock();
    expect(within(dialog).getByText(/is signed out on every device at once/)).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole("button", { name: en["common.cancel"] }),
      ),
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("blocks after the confirmation, shows Blocked with the date, focuses Unblock and announces it", async () => {
    const { row, dialog, calls } = await openBlock();
    await userEvent.click(within(dialog).getByRole("button", { name: en["admin.block.confirm"] }));
    const unblock = await within(row).findByRole("button", { name: "Unblock Nina Newcomer" });
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
    expect(within(row).getByText(/^Blocked /)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(unblock));
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("Nina Newcomer is blocked"),
    );
  });

  it("unblocks with a shorter dialog and announces it", async () => {
    const { row, dialog } = await openBlock();
    await userEvent.click(within(dialog).getByRole("button", { name: en["admin.block.confirm"] }));
    await userEvent.click(
      await within(row).findByRole("button", { name: "Unblock Nina Newcomer" }),
    );
    const confirm = await screen.findByRole("alertdialog", { name: "Unblock Nina Newcomer?" });
    expect(within(confirm).getByText(/finds everything as it was/)).toBeTruthy();
    await userEvent.click(
      within(confirm).getByRole("button", { name: en["admin.unblock.confirm"] }),
    );
    await within(row).findByRole("button", { name: "Block Nina Newcomer" });
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("Nina Newcomer is unblocked"),
    );
  });

  it("keeps the row and announces the failure", async () => {
    const server = adminServer();
    const nina = server.users.find((u) => u.name === "Nina Newcomer")!;
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      ...sevenB,
      "GET /api/admin": () => Response.json({ users: server.users }),
      "GET /api/admin/allowlist": json({ entries: [] }),
      [`PUT /api/admin/users/${nina.id}/block`]: json({ error: "internal" }, 500),
    });
    await renderApp("/admin");
    await screen.findByRole("heading", { level: 2, name: "Users (5)" });
    const row = within(usersSection()).getByRole("listitem", { name: "Nina Newcomer" });
    await userEvent.click(within(row).getByRole("button", { name: "Block Nina Newcomer" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: en["admin.block.confirm"] }));
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.blockFailed"]),
    );
    expect(within(row).getByRole("button", { name: "Block Nina Newcomer" })).toBeTruthy();
    expect(within(row).getByText(en["admin.status.active"])).toBeTruthy();
  });

  it.each([["nb"], ["en"]])(
    "has no axe violations with the dialog open, in %s",
    async (language) => {
      adminServer();
      await renderApp("/admin", [language]);
      await screen.findAllByRole("listitem");
      const first = (await screen.findAllByRole("button", { name: /^(Block|Blokker) / }))[0]!;
      await userEvent.click(first);
      await screen.findByRole("alertdialog");
      expect(await expectNoAxeViolations()).toEqual([]);
    },
  );
});

/** A server with an allowlist that answers like the real one. */
function allowlistServer(initial: string[] = []) {
  const entries = initial.map((email, i) => ({ id: `a${i}`, email, addedAt }));
  const calls = mockApi({
    "GET /api/me": json({ ...kari, isAdmin: true }),
    ...sevenB,
    "GET /api/admin": json({ users: [] }),
    "GET /api/admin/allowlist": () =>
      Response.json({ entries: [...entries].sort((a, b) => a.email.localeCompare(b.email)) }),
    "POST /api/admin/allowlist": (call: Call) => {
      const email = (call.body as { email: string }).email.trim().toLowerCase();
      if (entries.some((e) => e.email === email)) {
        return Response.json({ error: "already_listed" }, { status: 409 });
      }
      const entry = { id: `a${entries.length + 10}`, email, addedAt };
      entries.push(entry);
      return Response.json(entry, { status: 201 });
    },
  });
  return { calls };
}

const field = () => screen.getByRole("textbox", { name: en["allowlist.email"] });

describe("the admin page (US6)", () => {
  it("shows the page, with the way back to home", async () => {
    adminServer();
    await renderApp("/admin");
    expect(await screen.findByRole("heading", { level: 2, name: "Users (5)" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(en["admin.title"]);
    expect(screen.getByRole("link", { name: en["common.back"] }).getAttribute("href")).toBe("/");
  });

  it("shows not available on 403", async () => {
    mockApi({ "GET /api/me": json(kari), "GET /api/admin": json({ error: "forbidden" }, 403) });
    await renderApp("/admin");
    expect(await screen.findByText(en["admin.notAvailable"])).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it.each([["nb"], ["en"]])("has no axe violations in %s", async (language) => {
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      ...sevenB,
      "GET /api/admin": json({
        users: Object.values(people).map((p, i) => (i === 1 ? { ...p, blockedAt: now } : p)),
      }),
      "GET /api/admin/allowlist": json({
        entries: [{ id: "a1", email: "nina@example.com", addedAt }],
      }),
    });
    await renderApp("/admin", [language]);
    await screen.findByText(/Admin/);
    await screen.findAllByText("nina@example.com");
    expect(await expectNoAxeViolations()).toEqual([]);
  });

  describe("the allowlist (feature 4 US6, ADR-024)", () => {
    it("lists the addresses with the date each was added", async () => {
      allowlistServer(["ola@example.com", "kari@example.com"]);
      await renderApp("/admin");
      const list = await screen.findByRole("list", { name: en["allowlist.title"] });
      const rows = within(list).getAllByRole("listitem");
      expect(rows.map((row) => row.querySelector(".allowlist-email")!.textContent)).toEqual([
        "kari@example.com",
        "ola@example.com",
      ]);
      expect(within(rows[0]!).getByText(`Added ${added}`)).toBeTruthy();
    });

    it("adds an address with the field, and announces it", async () => {
      const { calls } = allowlistServer();
      await renderApp("/admin");
      expect(await screen.findByText(en["allowlist.none"])).toBeTruthy();
      await userEvent.type(field(), " Nina@Example.com{Enter}");
      expect(await screen.findByText("nina@example.com")).toBeTruthy();
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({ email: "Nina@Example.com" });
      await waitFor(() =>
        expect(screen.getByTestId("announcer").textContent).toBe(
          "nina@example.com was added to the allowlist.",
        ),
      );
      expect((field() as HTMLInputElement).value).toBe("");
    });

    it.each([
      ["", "allowlist.error.empty"],
      ["not-an-address", "allowlist.error.invalid"],
      [`${"a".repeat(250)}@example.com`, "allowlist.error.tooLong"],
      ["kari@example.com", "allowlist.error.listed"],
    ] as const)("refuses %j and says why", async (email, key) => {
      const { calls } = allowlistServer(["kari@example.com"]);
      await renderApp("/admin");
      await screen.findByText("kari@example.com");
      if (email !== "") await userEvent.type(field(), email);
      await userEvent.click(screen.getByRole("button", { name: en["allowlist.add"] }));
      expect(await screen.findByText(en[key])).toBeTruthy();
      expect(field().getAttribute("aria-invalid")).toBe("true");
      if (key !== "allowlist.error.listed") {
        expect(calls.some((c) => c.method === "POST")).toBe(false);
      }
    });

    it("removes an address after a confirmation", async () => {
      let removed: string | null = null;
      const calls = mockApi({
        "GET /api/me": json({ ...kari, isAdmin: true }),
        ...sevenB,
        "GET /api/admin": json({ users: [] }),
        "GET /api/admin/allowlist": () =>
          Response.json({
            entries: removed ? [] : [{ id: "a0", email: "kari@example.com", addedAt }],
          }),
        "DELETE /api/admin/allowlist/a0": () => {
          removed = "a0";
          return new Response(null, { status: 204 });
        },
      });
      await renderApp("/admin");
      await userEvent.click(await screen.findByRole("button", { name: "Remove kari@example.com" }));
      const dialog = await screen.findByRole("alertdialog", { name: "Remove kari@example.com?" });
      await userEvent.click(
        within(dialog).getByRole("button", { name: en["allowlist.remove.confirm"] }),
      );
      expect(await screen.findByText(en["allowlist.none"])).toBeTruthy();
      expect(calls.some((c) => c.method === "DELETE")).toBe(true);
      await waitFor(() =>
        expect(screen.getByTestId("announcer").textContent).toBe(
          "kari@example.com was removed from the allowlist.",
        ),
      );
    });
  });
});

describe("invite-only settings (feature 7b US4, FR-004, FR-019, FR-023)", () => {
  /** A server that keeps the settings the page saves. */
  function settingsServer(
    initial = { userLimit: 20, unbackedRequests: true, runBy: null as string | null },
  ) {
    let settings = { ...initial };
    const calls = mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ users: [] }),
      "GET /api/admin/allowlist": json({ entries: [] }),
      "GET /api/admin/requests": json({ requests: [], unbackedOpen: 4 }),
      "GET /api/admin/invitations": json({ invitations: [] }),
      "GET /api/admin/settings": () => Response.json({ ...settings, users: 12 }),
      "PATCH /api/admin/settings": (call: Call) => {
        const body = call.body as Partial<typeof settings>;
        settings = {
          ...settings,
          ...body,
          runBy: body.runBy === "" ? null : (body.runBy ?? settings.runBy),
        };
        return Response.json({ ...settings, users: 12 });
      },
    });
    return { calls };
  }

  const settingsSection = async () =>
    (await screen.findByRole("heading", { level: 2, name: en["admin.settings.heading"] })).closest(
      "section",
    )!;

  it("shows the limit with the users now, the switch with its count, and the Run by text", async () => {
    settingsServer({ userLimit: 25, unbackedRequests: true, runBy: "Run by the Hvammen family" });
    await renderApp("/admin");
    const section = await settingsSection();
    await waitFor(() =>
      expect(
        (within(section).getByLabelText(en["admin.settings.userLimit"]) as HTMLInputElement).value,
      ).toBe("25"),
    );
    expect(within(section).getByText("12 users now")).toBeTruthy();
    expect(within(section).getByText("4 of 10 such requests waiting.")).toBeTruthy();
    expect(
      (within(section).getByLabelText(en["admin.settings.runBy"]) as HTMLInputElement).value,
    ).toBe("Run by the Hvammen family");
    expect(
      within(section).getByRole("switch", { name: en["admin.settings.unbacked"] }),
    ).toHaveProperty("checked", true);
  });

  it("saves the user limit with Save, and refuses 0 and 1001", async () => {
    const { calls } = settingsServer();
    await renderApp("/admin");
    const section = await settingsSection();
    const field = await within(section).findByLabelText(en["admin.settings.userLimit"]);
    for (const bad of ["0", "1001", "abc", ""]) {
      await userEvent.clear(field);
      if (bad) await userEvent.type(field, bad);
      await userEvent.click(
        within(section).getAllByRole("button", { name: en["common.save"] })[0]!,
      );
      expect(await within(section).findByText(en["admin.settings.userLimitInvalid"])).toBeTruthy();
    }
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    await userEvent.clear(field);
    await userEvent.type(field, "30");
    await userEvent.click(within(section).getAllByRole("button", { name: en["common.save"] })[0]!);
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ userLimit: 30 }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.settings.saved"]),
    );
  });

  it("saves the switch at once and announces the result", async () => {
    const { calls } = settingsServer();
    await renderApp("/admin");
    const section = await settingsSection();
    const toggle = await within(section).findByRole("switch", {
      name: en["admin.settings.unbacked"],
    });
    await userEvent.click(toggle);
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ unbackedRequests: false }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.settings.unbackedOff"]),
    );
    expect(toggle).toHaveProperty("checked", false);
    await userEvent.click(toggle);
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.settings.unbackedOn"]),
    );
  });

  it("saves, clears and refuses a too long Run by text", async () => {
    const { calls } = settingsServer({ userLimit: 20, unbackedRequests: true, runBy: "Old" });
    await renderApp("/admin");
    const section = await settingsSection();
    const field = await within(section).findByLabelText(en["admin.settings.runBy"]);
    await waitFor(() => expect((field as HTMLInputElement).value).toBe("Old"));
    const save = () => within(section).getAllByRole("button", { name: en["common.save"] })[1]!;
    await userEvent.clear(field);
    await userEvent.type(field, "a".repeat(81));
    await userEvent.click(save());
    expect(await within(section).findByText(en["admin.settings.runByTooLong"])).toBeTruthy();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    await userEvent.clear(field);
    await userEvent.type(field, "  New text  ");
    await userEvent.click(save());
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ runBy: "New text" }),
    );
    await userEvent.clear(field);
    await userEvent.click(save());
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "PATCH").at(-1)?.body).toEqual({ runBy: "" }),
    );
  });

  it("says a connection is needed when saving offline", async () => {
    settingsServer();
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ users: [] }),
      "GET /api/admin/allowlist": json({ entries: [] }),
      "GET /api/admin/requests": json({ requests: [], unbackedOpen: 0 }),
      "GET /api/admin/invitations": json({ invitations: [] }),
      "GET /api/admin/settings": json({
        userLimit: 20,
        unbackedRequests: true,
        runBy: null,
        users: 2,
      }),
      "PATCH /api/admin/settings": () => "offline",
    });
    await renderApp("/admin");
    const section = await settingsSection();
    await userEvent.click(
      await within(section).findByRole("switch", { name: en["admin.settings.unbacked"] }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.offline"]),
    );
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    settingsServer();
    await renderApp("/admin", [language]);
    await screen.findByRole("heading", {
      level: 2,
      name: translations[language as "en" | "nb"]["admin.settings.heading"],
    });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("invitations to Muni (feature 7b US5, FR-025, FR-028)", () => {
  // Built, not written out, so the secret scan does not take a test value for a key.
  const token = "Ab1_".repeat(10) + "Cd2";
  const created = {
    id: "6f1c0000-0000-4000-8000-0000000000aa",
    createdAt: now - day,
    expiresAt: now + 6 * day,
  };

  function linksServer(options: { overLimit?: boolean } = {}) {
    let links = [created];
    let first = true;
    const calls = mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true, displayName: "Petter" }),
      "GET /api/admin": json({ users: [] }),
      "GET /api/admin/allowlist": json({ entries: [] }),
      "GET /api/admin/requests": json({ requests: [], unbackedOpen: 0 }),
      "GET /api/admin/settings": json({
        userLimit: 20,
        unbackedRequests: true,
        runBy: null,
        users: 2,
      }),
      "GET /api/admin/invitations": () => Response.json({ invitations: links }),
      "POST /api/admin/invitations": (call: Call) => {
        if (
          options.overLimit &&
          first &&
          !(call.body as { confirmOverLimit?: boolean }).confirmOverLimit
        ) {
          first = false;
          return Response.json({ error: "over_limit", users: 20, limit: 20 }, { status: 409 });
        }
        links = [
          { id: "6f1c0000-0000-4000-8000-0000000000bb", createdAt: now, expiresAt: now + 7 * day },
          ...links,
        ];
        return Response.json(
          { id: links[0]!.id, token, expiresAt: links[0]!.expiresAt },
          { status: 201 },
        );
      },
      [`DELETE /api/admin/invitations/${created.id}`]: () => {
        links = links.filter((l) => l.id !== created.id);
        return new Response(null, { status: 204 });
      },
    });
    return { calls, links: () => links };
  }

  const section = async () =>
    (
      await screen.findByRole("heading", { level: 2, name: en["admin.muniInvitations.heading"] })
    ).closest("section")!;

  it("lists the links that still work, with when each was made and expires", async () => {
    linksServer();
    await renderApp("/admin");
    const s = await section();
    const short = (ms: number) =>
      new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(ms);
    expect(
      await within(s).findByText(
        `Created ${short(created.createdAt)}, expires ${short(created.expiresAt)}`,
      ),
    ).toBeTruthy();
    expect(within(s).getByText(en["admin.muniInvitations.description"])).toBeTruthy();
  });

  it("creates a link and opens the share menu with the administrator's name and the link", async () => {
    const shared: ShareData[] = [];
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        shared.push(data);
      },
    });
    linksServer();
    await renderApp("/admin");
    const s = await section();
    await userEvent.click(
      await within(s).findByRole("button", { name: en["admin.muniInvitations.create"] }),
    );
    await waitFor(() => expect(shared).toHaveLength(1));
    expect(shared[0]).toEqual({
      text: `Petter has invited you to Muni, a shared to-do app: ${window.location.origin}/welcome#${token}`,
    });
    Reflect.deleteProperty(navigator, "share");
  });

  it('copies the link and says "Link copied" without a share menu', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void written.push(text) },
    });
    linksServer();
    await renderApp("/admin");
    const s = await section();
    await userEvent.click(
      await within(s).findByRole("button", { name: en["admin.muniInvitations.create"] }),
    );
    await waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toContain(`/welcome#${token}`);
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.muniInvitations.copied"]),
    );
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("asks to confirm over the limit, and creates the link after Go on", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => undefined },
    });
    const { calls } = linksServer({ overLimit: true });
    await renderApp("/admin");
    const s = await section();
    await userEvent.click(
      await within(s).findByRole("button", { name: en["admin.muniInvitations.create"] }),
    );
    const dialog = await screen.findByRole("alertdialog", { name: en["admin.overLimit.title"] });
    expect(
      within(dialog).getByText("Muni has 20 users, and its limit is 20. Go on anyway?"),
    ).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: en["admin.overLimit.goOn"] }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "POST")[1]?.body).toEqual({ confirmOverLimit: true });
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("revokes after asking, and announces it", async () => {
    const { links } = linksServer();
    await renderApp("/admin");
    const s = await section();
    await userEvent.click(
      await within(s).findByRole("button", { name: /^Revoke the link created / }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: en["admin.muniInvitations.revoke.confirmTitle"],
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["admin.muniInvitations.revoke.confirm"] }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["admin.muniInvitations.revoked"]),
    );
    expect(links()).toEqual([]);
    expect(await within(s).findByText(en["admin.muniInvitations.none"])).toBeTruthy();
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    linksServer();
    await renderApp("/admin", [language]);
    await screen.findByRole("heading", {
      level: 2,
      name: translations[language as "en" | "nb"]["admin.muniInvitations.heading"],
    });
    await screen.findByRole("button", { name: /^(Revoke|Trekk tilbake) / });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("the allowlist at the user limit (feature 7b FR-024)", () => {
  it("shows the over-limit dialog on 409, and sends the address again after Go on", async () => {
    let first = true;
    const calls = mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ users: [] }),
      ...sevenB,
      "GET /api/admin/allowlist": json({ entries: [] }),
      "POST /api/admin/allowlist": (call: Call) => {
        if (first && !(call.body as { confirmOverLimit?: boolean }).confirmOverLimit) {
          first = false;
          return Response.json({ error: "over_limit", users: 20, limit: 20 }, { status: 409 });
        }
        return Response.json({ id: "a9", email: "nina@example.com", addedAt }, { status: 201 });
      },
    });
    await renderApp("/admin");
    await screen.findByText(en["allowlist.none"]);
    await userEvent.type(field(), "nina@example.com{Enter}");
    const dialog = await screen.findByRole("alertdialog", { name: en["admin.overLimit.title"] });
    await userEvent.click(within(dialog).getByRole("button", { name: en["admin.overLimit.goOn"] }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "POST")[1]?.body).toEqual({
      email: "nina@example.com",
      confirmOverLimit: true,
    });
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(
        "nina@example.com was added to the allowlist.",
      ),
    );
  });
});

describe("how users got in, with the new ways (feature 7b R15)", () => {
  it("words a request with and without a backer, and an invitation to Muni, in both languages", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now });
    const users = [
      user({ name: "Asked Backed", via: { kind: "request", backerName: "Kari" } }),
      user({ name: "Asked Alone", via: { kind: "request", backerName: null } }),
      user({ name: "Invited Muni", via: { kind: "muniInvitation" } }),
    ];
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ users }),
      ...sevenB,
      "GET /api/admin/allowlist": json({ entries: [] }),
    });
    const { unmount } = await renderApp("/admin");
    expect(await screen.findByText(/Asked to join, invited by Kari/)).toBeTruthy();
    expect(screen.getByText(/Asked to join$/)).toBeTruthy();
    expect(screen.getByText(/Invited to Muni/)).toBeTruthy();
    unmount();
    mockApi({
      "GET /api/me": json({ ...kari, isAdmin: true }),
      "GET /api/admin": json({ users }),
      ...sevenB,
      "GET /api/admin/allowlist": json({ entries: [] }),
    });
    await renderApp("/admin", ["nb"]);
    expect(await screen.findByText(/Ba om å bli med, invitert av Kari/)).toBeTruthy();
    expect(screen.getByText(/Invitert til Muni/)).toBeTruthy();
  });
});
