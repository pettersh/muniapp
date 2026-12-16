import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft, type Browser } from "../support/fake-microsoft.js";
import { accept, createList, invite, per, sharingAllowlist } from "../support/sharing.js";
import { kari, newTask, ola, pull, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

const deleteMe = (browser: Browser, body: unknown = { confirm: true }) =>
  browser.request("/api/me", { method: "DELETE", json: body });

/** The `error` code when the location is the sign-in page, otherwise null. */
function signInError(location: string | null): string | null {
  if (!location) return null;
  const url = new URL(location, "http://x");
  return url.pathname === "/sign-in" ? url.searchParams.get("error") : null;
}

async function sessionStatus(browser: Browser, user: string) {
  const res = await browser.request(`/api/session-status?user=${user}`);
  return (await res.json()) as Record<string, unknown>;
}

describe("DELETE /api/me (feature 4 US5, FR-032 to FR-036)", () => {
  it("refuses without confirm: true", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const me = await signedIn(t, kari);
    expect((await deleteMe(me, {})).status).toBe(400);
    expect((await deleteMe(me, { confirm: false })).status).toBe(400);
    expect((await me.request("/api/me")).status).toBe(200);
  });

  it("deletes private lists, hands shared ones on, ends memberships and leaves no personal data", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const me = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const later = await signedIn(t, per);
    const kariId = userId(t, kari.email);
    const olaId = userId(t, ola.email);

    const mine = await createList(me, "Mine");
    const shared = await createList(me, "Groceries");
    for (const member of [editor, later]) {
      const { token } = await invite(me, shared);
      expect((await accept(member, token)).status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const olas = await createList(editor, "Ola's");
    const { token } = await invite(editor, olas);
    await accept(me, token);
    await push(me, [newTask(shared, "Milk")]);
    const waiting = await invite(me, shared);

    expect((await deleteMe(me)).status).toBe(204);

    const listOf = (id: string) =>
      t.db.select().from(schema.list).where(eq(schema.list.id, id)).get()!;
    expect(listOf(mine).deletedAt).not.toBeNull();
    expect(listOf(shared).deletedAt).toBeNull();
    // Ola joined before Per: Ola becomes the owner.
    const owners = t.db
      .select({ userId: schema.membership.userId })
      .from(schema.membership)
      .where(and(eq(schema.membership.listId, shared), eq(schema.membership.role, "owner")))
      .all();
    expect(owners).toEqual([{ userId: olaId }]);
    const active = t.db
      .select()
      .from(schema.membership)
      .where(and(eq(schema.membership.userId, kariId), isNull(schema.membership.deletedAt)))
      .all();
    expect(active).toEqual([]);
    const invitation = t.db
      .select()
      .from(schema.invitation)
      .where(eq(schema.invitation.id, waiting.id))
      .get()!;
    expect(invitation.revokedAt).not.toBeNull();
    for (const table of [schema.session, schema.account, schema.signInHandoff]) {
      expect(t.db.select().from(table).where(eq(table.userId, kariId)).all()).toEqual([]);
    }
    // The task Kari added stays, and the shared list's people say "deleted".
    const page = await pull(editor);
    expect(page.tasks.map((task) => task.createdBy)).toContain(kariId);
    expect(page.people.find((p) => p.id === kariId)).toEqual({
      id: kariId,
      name: "",
      deleted: true,
    });

    // SC-008: neither the name nor the address is left anywhere but the allowlist.
    const tables = t.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    for (const { name } of tables) {
      if (name === "allowed_email") continue;
      const content = JSON.stringify(t.sqlite.prepare(`SELECT * FROM "${name}"`).all());
      expect(content, name).not.toContain(kari.email);
      expect(content, name).not.toContain(kari.name);
    }

    // The session is gone, and the app can tell the account was deleted.
    expect((await me.request("/api/me")).status).toBe(401);
    expect(await sessionStatus(t.browser(), kariId)).toEqual({
      signIn: "available",
      account: "deleted",
    });
  });

  it("blanks the name and the titles of a list deleted with no one left, and keeps the rows (feature 8 FR-031)", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const me = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const mine = await createList(me, "Secret plans");
    await push(me, [newTask(mine, "Surprise party"), newTask(mine, "Buy a gift")]);
    const handedOn = await createList(me, "Shared plans");
    const { token } = await invite(me, handedOn);
    expect((await accept(editor, token)).status).toBe(200);
    await push(me, [newTask(handedOn, "Keep this title")]);

    expect((await deleteMe(me)).status).toBe(204);

    const gone = t.db.select().from(schema.list).where(eq(schema.list.id, mine)).get()!;
    expect(gone.name).toBe("");
    expect(gone.deletedAt).not.toBeNull();
    const tasks = t.db.select().from(schema.task).where(eq(schema.task.listId, mine)).all();
    expect(tasks).toHaveLength(2);
    for (const task of tasks) {
      expect(task.title).toBe("");
      expect(task.deletedAt).not.toBeNull();
    }
    // A list handed on keeps its text.
    expect(t.db.select().from(schema.list).where(eq(schema.list.id, handedOn)).get()!.name).toBe(
      "Shared plans",
    );
    expect(
      t.db.select().from(schema.task).where(eq(schema.task.listId, handedOn)).get()!.title,
    ).toBe("Keep this title");
    // The words are gone from the whole database, not only from the rows.
    for (const word of ["Secret plans", "Surprise party", "Buy a gift"]) {
      const tables = t.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>;
      for (const { name } of tables) {
        expect(
          JSON.stringify(t.sqlite.prepare(`SELECT * FROM "${name}"`).all()),
          name,
        ).not.toContain(word);
      }
    }
  });

  it("says nothing about accounts that exist, or about other values", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    await signedIn(t, kari);
    const browser = t.browser();
    for (const value of [userId(t, kari.email), randomUUID(), "nonsense"]) {
      expect(await sessionStatus(browser, value)).toEqual({ signIn: "available" });
    }
  });

  it("gives an allowlisted address a new empty account at the next sign-in", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const me = await signedIn(t, kari);
    const oldId = userId(t, kari.email);
    await createList(me, "Mine");
    await deleteMe(me);
    const again = await signedIn(t, kari);
    expect(userId(t, kari.email)).not.toBe(oldId);
    const page = await pull(again);
    expect(page.lists).toEqual([]);
  });

  it("refuses a person who got in through the allowlist, once deleted and off the list (feature 7b)", async () => {
    const t = createTestApp(fake(), { allowedEmails: "kari@example.com nina@example.com" });
    const owner = await signedIn(t, kari);
    const listId = await createList(owner);
    const { token } = await invite(owner, listId);
    const newcomer = { email: "nina@example.com", name: "Nina Newcomer" };
    const browser = t.browser();
    await browser.signIn(newcomer, { invitation: token });
    expect((await accept(browser, token)).status).toBe(200);
    expect((await deleteMe(browser)).status).toBe(204);
    t.db
      .update(schema.allowedEmail)
      .set({ email: null, deletedAt: Date.now() })
      .where(eq(schema.allowedEmail.email, newcomer.email))
      .run();
    // A person without an account asks to join instead: no account is made (FR-001).
    const result = await t.browser().signIn(newcomer);
    expect(signInError(result.location)).toBe("join_needed");
  });
});
