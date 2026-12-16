import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { db } from "../src/store/db";
import { addMember, listsApi, ola, pullWithPeople, seed } from "./lists-support";
import { current, expectNoAxeViolations, kari, renderApp } from "./support";

const en = translations.en;
const per = { id: "6f1c0000-0000-4000-8000-000000000003", name: "Per Berg" };
const people = [{ id: kari.id, name: kari.displayName }, ola, per];
const day = 24 * 60 * 60 * 1000;

const fill = (text: string, values: Record<string, string>) =>
  Object.entries(values).reduce((out, [key, value]) => out.replace(`{{${key}}}`, value), text);

/** Each member row as its parts: initials, name, "(you)" and role. */
const rows = () =>
  Array.from(document.querySelectorAll(".member-row")).map((row) =>
    Array.from(row.querySelectorAll(".initials, .person-name, .muted"))
      .map((part) => part.textContent)
      .join(" "),
  );

const short = (ms: number) =>
  new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(ms);
const createdAt = new Date(2026, 11, 10, 12).getTime();

/** Kari owns "Groceries", with Ola and Per as editors, and one working invitation. */
async function asOwner(extra: Parameters<typeof listsApi>[0] = {}) {
  const [{ list }] = await seed([{ name: "Groceries" }]);
  await db.people.bulkPut(people.map((p) => ({ ...p, deleted: false })));
  await addMember(list.id, ola);
  await addMember(list.id, per);
  const invitations = [{ id: "i1", createdAt, expiresAt: createdAt + 7 * day }];
  const api = listsApi({
    "GET /api/sync/pull": pullWithPeople(people),
    [`GET /api/lists/${list.id}/invitations`]: () => Response.json({ invitations }),
    ...extra,
  });
  await renderApp(`/lists/${list.id}/members`);
  await screen.findByText("Ola Hansen");
  return { list, api };
}

/** Kari is an editor of Ola's list "Groceries". */
async function asEditor(extra: Parameters<typeof listsApi>[0] = {}) {
  const [{ list }] = await seed([{ name: "Groceries" }]);
  await db.people.bulkPut(people.map((p) => ({ ...p, deleted: false })));
  await addMember(list.id, { id: kari.id, name: kari.displayName }, "editor");
  await addMember(list.id, ola, "owner");
  const api = listsApi({ "GET /api/sync/pull": pullWithPeople(people), ...extra });
  await renderApp(`/lists/${list.id}/members`);
  await screen.findByText("Ola Hansen");
  return { list, api };
}

describe("the members page (US3, SH-05)", () => {
  it("lists the members owner first, with initials, name and role", async () => {
    await asEditor();
    expect(rows()).toEqual(["OH Ola Hansen Owner", `KN ${kari.displayName} (you) Editor`]);
    const initials = document.querySelector(".member-row .initials")!;
    expect(initials.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows the owner the working invitations, with when each was made and expires", async () => {
    await asOwner();
    const list = await screen.findByRole("list", { name: en["members.invitations"] });
    const created = short(createdAt);
    const expires = short(createdAt + 7 * day);
    expect(within(list).getByText(`Created ${created}, expires ${expires}`)).toBeTruthy();
    expect(
      within(list).getByRole("button", { name: `Revoke the invitation created ${created}` }),
    ).toBeTruthy();
  });

  it("revokes an invitation and announces it", async () => {
    let revoked = false;
    const { list } = await asOwner();
    listsApi({
      "GET /api/sync/pull": pullWithPeople(people),
      [`GET /api/lists/${list.id}/invitations`]: () =>
        Response.json({
          invitations: revoked ? [] : [{ id: "i1", createdAt: Date.now(), expiresAt: Date.now() }],
        }),
      [`DELETE /api/lists/${list.id}/invitations/i1`]: () => {
        revoked = true;
        return new Response(null, { status: 204 });
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: /Revoke the invitation/ }));
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["members.revoked"]),
    );
    expect(await screen.findByText(en["members.invitationsNone"])).toBeTruthy();
  });

  it("removes an editor after asking, and announces it", async () => {
    const { list } = await asOwner();
    listsApi({
      "GET /api/sync/pull": pullWithPeople(people),
      [`GET /api/lists/${list.id}/invitations`]: () => Response.json({ invitations: [] }),
      [`DELETE /api/lists/${list.id}/members/${per.id}`]: () => new Response(null, { status: 204 }),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Remove Per Berg" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Remove Per Berg?" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["members.remove.confirm"] }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(
        fill(en["members.removed"], { name: "Per Berg" }),
      ),
    );
  });

  it("offers an editor no invitations, Remove or Make owner", async () => {
    await asEditor();
    expect(screen.queryByRole("button", { name: en["members.invite"] })).toBeNull();
    expect(screen.queryByText(en["members.invitations"])).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /owner/ })).toBeNull();
  });

  it("says a connection is needed when removing offline", async () => {
    const { list } = await asOwner();
    listsApi({
      "GET /api/sync/pull": pullWithPeople(people),
      [`GET /api/lists/${list.id}/invitations`]: () => Response.json({ invitations: [] }),
      [`DELETE /api/lists/${list.id}/members/${per.id}`]: () => "offline",
    });
    await userEvent.click(await screen.findByRole("button", { name: "Remove Per Berg" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["members.remove.confirm"] }),
    );
    expect(await screen.findByText(en["members.needsConnection"])).toBeTruthy();
  });

  it.each([["en"], ["nb"]])("has no axe violations for the owner in %s", async (language) => {
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await db.people.bulkPut(people.map((p) => ({ ...p, deleted: false })));
    await addMember(list.id, ola);
    listsApi({
      "GET /api/sync/pull": pullWithPeople(people),
      [`GET /api/lists/${list.id}/invitations`]: () =>
        Response.json({
          invitations: [{ id: "i1", createdAt: Date.now(), expiresAt: Date.now() }],
        }),
    });
    await renderApp(`/lists/${list.id}/members`, [language]);
    await screen.findByText("Ola Hansen");
    await screen.findByRole("list", {
      name: translations[language as "en" | "nb"]["members.invitations"],
    });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("leaving and handing over (US4)", () => {
  it("lets an editor leave after asking: the list leaves the device at once", async () => {
    let left = false;
    const { list } = await asEditor();
    listsApi({
      "GET /api/sync/pull": pullWithPeople(people),
      [`POST /api/lists/${list.id}/leave`]: () => {
        left = true;
        return new Response(null, { status: 204 });
      },
    });
    await userEvent.click(screen.getByRole("button", { name: en["members.leave"] }));
    const dialog = await screen.findByRole("alertdialog", { name: "Leave “Groceries”?" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["members.leave.confirm"] }),
    );
    await waitFor(() => expect(current.location).toBe("/"));
    expect(left).toBe(true);
    expect(await db.lists.get(list.id)).toBeUndefined();
    expect(await db.memberships.where("listId").equals(list.id).count()).toBe(0);
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("You left “Groceries”."),
    );
  });

  it("tells an owner with members to hand over first, and makes another member owner", async () => {
    let body: unknown = null;
    const { list } = await asOwner();
    listsApi({
      "GET /api/sync/pull": pullWithPeople(people),
      [`GET /api/lists/${list.id}/invitations`]: () => Response.json({ invitations: [] }),
      [`PUT /api/lists/${list.id}/owner`]: (call) => {
        body = call.body;
        return new Response(null, { status: 204 });
      },
    });
    expect(screen.getByText(en["members.ownerLeave"])).toBeTruthy();
    expect(screen.queryByRole("button", { name: en["members.leave"] })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "Make Ola Hansen owner" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Make Ola Hansen owner?" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["members.makeOwner.confirm"] }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe("Ola Hansen is now the owner."),
    );
    expect(body).toEqual({ userId: ola.id });
  });

  it("offers an owner alone no leave", async () => {
    const [{ list }] = await seed([{ name: "Groceries" }]);
    listsApi({
      [`GET /api/lists/${list.id}/invitations`]: () => Response.json({ invitations: [] }),
    });
    await renderApp(`/lists/${list.id}/members`);
    await screen.findByRole("button", { name: en["members.invite"] });
    expect(screen.queryByRole("button", { name: en["members.leave"] })).toBeNull();
    expect(screen.queryByText(en["members.ownerLeave"])).toBeNull();
  });
});

describe("invitations waiting for approval (feature 7b US2, FR-007)", () => {
  async function withWaiting(extra: Parameters<typeof listsApi>[0] = {}) {
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await db.people.bulkPut(people.map((p) => ({ ...p, deleted: false })));
    const waiting = {
      id: "i2",
      createdAt,
      expiresAt: createdAt + 7 * day,
      state: "waiting",
      requesterName: "Nina <b>Newcomer</b>",
    };
    let revoked = false;
    listsApi({
      "GET /api/sync/pull": pullWithPeople(people),
      [`GET /api/lists/${list.id}/invitations`]: () =>
        Response.json({
          invitations: revoked
            ? []
            : [waiting, { id: "i1", createdAt, expiresAt: createdAt + 7 * day }],
        }),
      [`DELETE /api/lists/${list.id}/invitations/i2`]: () => {
        revoked = true;
        return new Response(null, { status: 204 });
      },
      ...extra,
    });
    await renderApp(`/lists/${list.id}/members`);
    return list;
  }

  it("shows the waiting entry with the name as plain text, beside the working one", async () => {
    await withWaiting();
    const list = await screen.findByRole("list", { name: en["members.invitations"] });
    expect(within(list).getByText("Nina <b>Newcomer</b> · Waiting for approval")).toBeTruthy();
    expect(list.querySelector("b")).toBeNull();
    expect(within(list).getByText(/^Created /)).toBeTruthy();
  });

  it("names the revoke button after the person, asks first, and announces the withdrawal", async () => {
    const list = await withWaiting();
    await userEvent.click(
      await screen.findByRole("button", { name: "Withdraw invitation for Nina <b>Newcomer</b>" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(en["members.waiting.confirmBody"])).toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole("button", { name: en["members.waiting.confirm"] }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("announcer").textContent).toBe(en["members.waiting.withdrawn"]),
    );
    expect(list.id).toBeTruthy();
  });

  it("lets Escape close the dialog and leaves the invitation alone", async () => {
    await withWaiting();
    await userEvent.click(await screen.findByRole("button", { name: /Withdraw invitation for/ }));
    await screen.findByRole("alertdialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByText(/Waiting for approval/)).toBeTruthy();
  });

  it.each([["en"], ["nb"]])(
    "has no axe violations with a waiting entry, in %s",
    async (language) => {
      const [{ list }] = await seed([{ name: "Groceries" }]);
      await db.people.bulkPut(people.map((p) => ({ ...p, deleted: false })));
      listsApi({
        "GET /api/sync/pull": pullWithPeople(people),
        [`GET /api/lists/${list.id}/invitations`]: () =>
          Response.json({
            invitations: [
              {
                id: "i2",
                createdAt,
                expiresAt: createdAt,
                state: "waiting",
                requesterName: "Nina",
              },
            ],
          }),
      });
      await renderApp(`/lists/${list.id}/members`, [language]);
      await screen.findByText(/Nina/);
      expect(await expectNoAxeViolations()).toEqual([]);
    },
  );
});
