import { translations } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { addMember, listsApi, ola, pullWithPeople, seed } from "./lists-support";
import { current, expectNoAxeViolations, kari, renderApp } from "./support";

const en = translations.en;
const people = [{ id: kari.id, name: kari.displayName }, ola];

describe("the sharing control (UX-04, feature 4 FR-022)", () => {
  it("reads 'Add person' for a list with one member, and opens the members page", async () => {
    listsApi();
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await renderApp(`/lists/${list.id}`);
    const link = await screen.findByRole("link", { name: en["sharing.addPerson"] });
    await userEvent.click(link);
    await waitFor(() => expect(current.location).toBe(`/lists/${list.id}/members`));
  });

  it("reads '2 members' for a list with two", async () => {
    listsApi({ "GET /api/sync/pull": pullWithPeople(people) });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await addMember(list.id, ola);
    await renderApp(`/lists/${list.id}`);
    const link = await screen.findByRole("link", { name: "2 members" });
    expect(within(link).getByText("2")).toBeTruthy();
  });
});

describe("the members page (US1)", () => {
  it("lets the owner invite with a link, sharing it with the list's name", async () => {
    const shared: ShareData[] = [];
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        shared.push(data);
      },
    });
    // Built, not written out, so the secret scan does not take a test value for a key.
    const token = "Ab1_".repeat(10) + "Cd2";
    const [{ list }] = await seed([{ name: "Groceries" }]);
    listsApi({
      [`POST /api/lists/${list.id}/invitations`]: () =>
        Response.json({ id: "i1", token, expiresAt: Date.now() + 1000 }, { status: 201 }),
      [`GET /api/lists/${list.id}/invitations`]: () => Response.json({ invitations: [] }),
    });
    await renderApp(`/lists/${list.id}/members`);
    await userEvent.click(await screen.findByRole("button", { name: en["members.invite"] }));
    await waitFor(() => expect(shared).toHaveLength(1));
    expect(shared[0]).toEqual({
      // The text says that a person new to Muni is approved first (feature 7b FR-002).
      text: `${en["members.shareText"].replace("{{name}}", "Groceries")} ${en["shareText.newPeople"]}`,
      url: `${window.location.origin}/invite#${token}`,
    });
    Reflect.deleteProperty(navigator, "share");
  });

  it("tells the owner that people new to Muni need the administrator's approval (feature 7b FR-002)", async () => {
    const [{ list }] = await seed([{ name: "Groceries" }]);
    listsApi({
      [`GET /api/lists/${list.id}/invitations`]: () => Response.json({ invitations: [] }),
    });
    await renderApp(`/lists/${list.id}/members`);
    expect(await screen.findByText(en["inviteOnly.approvalNeeded"])).toBeTruthy();
    expect(screen.getByText(en["inviteOnly.approvalNeeded"]).closest("section")).toBe(
      screen.getByRole("button", { name: en["members.invite"] }).closest("section"),
    );
  });

  it("offers an editor no invite", async () => {
    listsApi({ "GET /api/sync/pull": pullWithPeople(people) });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await addMember(list.id, { id: kari.id, name: kari.displayName }, "editor");
    await addMember(list.id, ola, "owner");
    await renderApp(`/lists/${list.id}/members`);
    await screen.findByText("Ola Hansen");
    expect(screen.queryByRole("button", { name: en["members.invite"] })).toBeNull();
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});
