import { translations } from "@muni/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { db } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { current, expectNoAxeViolations, json, renderApp } from "./support";

const en = translations.en;
const nb = translations.nb;

const deleteButton = () => screen.getByRole("button", { name: en["deleteAccount.confirm"] });

describe("the delete-account page (feature 4 US5, FR-032)", () => {
  it("is reached from settings", async () => {
    listsApi();
    await renderApp("/settings");
    await userEvent.click(await screen.findByRole("link", { name: en["deleteAccount.title"] }));
    expect(current.location).toBe("/settings/delete-account");
    expect(await screen.findByRole("heading", { level: 1, name: en["deleteAccount.title"] }));
  });

  it("explains what happens, and needs the checkbox before the button works", async () => {
    listsApi();
    await renderApp("/settings/delete-account");
    expect(await screen.findByText(en["deleteAccount.sharedLists"])).toBeTruthy();
    expect(screen.getByText(en["deleteAccount.final"])).toBeTruthy();
    expect(deleteButton().hasAttribute("disabled")).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: en["deleteAccount.understand"] }));
    expect(deleteButton().hasAttribute("disabled")).toBe(false);
  });

  it.each([
    ["en", en, /up to 30 days/],
    ["nb", nb, /30 dager/],
  ] as const)(
    "says that copies are kept for up to 30 days, in %s (feature 8 FR-031a)",
    async (language, texts, pattern) => {
      listsApi();
      await renderApp("/settings/delete-account", [language]);
      const final = await screen.findByText(texts["deleteAccount.final"]);
      expect(final.textContent).toMatch(pattern);
    },
  );

  it("deletes the account, empties the device, and the sign-in page says so", async () => {
    const api = listsApi({
      "DELETE /api/me": () => new Response(null, { status: 204 }),
      "GET /api/session-status": json({ signIn: "available" }),
    });
    await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp("/settings/delete-account");
    await userEvent.click(
      await screen.findByRole("checkbox", { name: en["deleteAccount.understand"] }),
    );
    await userEvent.click(deleteButton());
    await waitFor(() => expect(current.location).toBe("/sign-in?info=accountDeleted"));
    expect(await screen.findByText(en["signIn.info.accountDeleted"])).toBeTruthy();
    expect(api.calls.find((c) => c.method === "DELETE")?.body).toEqual({ confirm: true });
    expect(await db.lists.count()).toBe(0);
    expect(await db.tasks.count()).toBe(0);
  });

  it("says a connection is needed when the deletion cannot reach the server", async () => {
    listsApi({ "DELETE /api/me": () => "offline" });
    await renderApp("/settings/delete-account");
    await userEvent.click(
      await screen.findByRole("checkbox", { name: en["deleteAccount.understand"] }),
    );
    await userEvent.click(deleteButton());
    expect(await screen.findByText(en["deleteAccount.needsConnection"])).toBeTruthy();
    expect(current.location).toBe("/settings/delete-account");
  });

  it.each([
    ["en", en],
    ["nb", nb],
  ] as const)("has no axe violations in %s", async (language, texts) => {
    listsApi();
    await renderApp("/settings/delete-account", [language]);
    await screen.findByRole("checkbox", { name: texts["deleteAccount.understand"] });
    expect(await expectNoAxeViolations()).toEqual([]);
  });
});

describe("a 401 after the account was deleted elsewhere (FR-036)", () => {
  const unauthorized = json({ error: "not_signed_in" }, 401);

  it("deletes the device's data, and the sign-in page says the account has been deleted", async () => {
    listsApi({
      "GET /api/sync/pull": unauthorized,
      "GET /api/session-status": json({ signIn: "available", account: "deleted" }),
    });
    await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
    await renderApp("/");
    await waitFor(() => expect(current.location).toBe("/sign-in?info=accountDeleted"));
    expect(await screen.findByText(en["signIn.info.accountDeleted"])).toBeTruthy();
    expect(await db.lists.count()).toBe(0);
  });

  it("keeps the outbox and asks to sign in when the session only expired", async () => {
    listsApi({
      "GET /api/sync/pull": unauthorized,
      "POST /api/sync/push": unauthorized,
      "GET /api/session-status": json({ signIn: "available" }),
    });
    const [{ list }] = await seed([{ name: "Groceries" }]);
    await db.outbox.add({
      rowKey: `list:${list.id}`,
      change: { id: crypto.randomUUID(), type: "list.update", listId: list.id, name: "Food" },
      createdAt: Date.now(),
    });
    await renderApp("/");
    await waitFor(() => expect(current.location).toMatch(/^\/sign-in\?next=/));
    expect(await db.outbox.count()).toBe(1);
    expect(screen.queryByText(en["signIn.info.accountDeleted"])).toBeNull();
  });
});
