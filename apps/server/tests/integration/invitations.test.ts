import { passOf } from "../support/join.js";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { hashToken } from "../../src/sharing/invitations.js";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { accept, createList, invite, per, sharingAllowlist } from "../support/sharing.js";
import { kari, newTask, ola, pull, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

async function lookup(browser: Awaited<ReturnType<typeof signedIn>>, token: string) {
  const res = await browser.request("/api/invitations/lookup", { method: "POST", json: { token } });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe("invitations (feature 4 contracts/http-api.md)", () => {
  it("creates, looks up and accepts; a second accept is refused", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const other = await signedIn(t, per);
    const listId = await createList(owner);
    const created = await invite(owner, listId);
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.expiresAt - Date.now()).toBeGreaterThan(7 * 24 * 3600_000 - 60_000);
    const stored = t.db.select().from(schema.invitation).get()!;
    expect(stored.tokenHash).toBe(hashToken(created.token));
    expect(JSON.stringify(stored)).not.toContain(created.token);

    expect(await lookup(editor, created.token)).toEqual({
      status: 200,
      body: { status: "valid", listName: "Groceries", inviterName: kari.name },
    });
    const before = (await pull(owner)).version;
    const joined = await accept(editor, created.token);
    expect(joined.status).toBe(200);
    expect(await joined.json()).toEqual({ listId });
    const page = await pull(editor);
    expect(page.lists.map((l) => l.id)).toEqual([listId]);
    expect(page.memberships.find((m) => m.userId === userId(t, ola.email))).toMatchObject({
      role: "editor",
    });
    expect(page.version).toBeGreaterThan(before);
    const ownerPull = await pull(owner, before);
    expect(ownerPull.memberships.map((m) => m.userId)).toEqual([userId(t, ola.email)]);
    expect(ownerPull.people.map((p) => p.name).sort()).toEqual([kari.name, ola.name].sort());

    const again = await accept(other, created.token);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "unavailable" });
    expect((await lookup(other, created.token)).body).toEqual({ status: "unavailable" });
    // A member gets `member`, whatever the link's state.
    expect((await lookup(editor, created.token)).body).toEqual({ status: "member", listId });
    expect(await (await accept(editor, created.token)).json()).toEqual({
      status: "member",
      listId,
    });
  });

  it("gives unavailable for expired, revoked and unknown links, and member for the owner", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const listId = await createList(owner);
    const expired = await invite(owner, listId);
    const revoked = await invite(owner, listId);
    t.db
      .update(schema.invitation)
      .set({ expiresAt: Date.now() - 1 })
      .where(eq(schema.invitation.id, expired.id))
      .run();
    const del = await owner.request(`/api/lists/${listId}/invitations/${revoked.id}`, {
      method: "DELETE",
    });
    expect(del.status).toBe(204);
    const unknown = "B".repeat(43);
    for (const token of [expired.token, revoked.token, unknown]) {
      expect((await lookup(editor, token)).body).toEqual({ status: "unavailable" });
      expect((await accept(editor, token)).status).toBe(409);
    }
    const fresh = await invite(owner, listId);
    expect((await lookup(owner, fresh.token)).body).toEqual({ status: "member", listId });
    expect((await accept(owner, fresh.token)).status).toBe(200);
    expect(
      t.db.select().from(schema.invitation).where(eq(schema.invitation.id, fresh.id)).get(),
    ).toMatchObject({ usedAt: null });
  });

  it("leaves the link usable after a decline by someone who had an account", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const listId = await createList(owner);
    const { token } = await invite(owner, listId);
    const res = await editor.request("/api/invitations/decline", {
      method: "POST",
      json: { token },
    });
    expect(await res.json()).toEqual({ accountDeleted: false });
    expect((await lookup(editor, token)).body).toMatchObject({ status: "valid" });
  });

  it("refuses to create for a list that is not on the server, or deleted", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const missing = crypto.randomUUID();
    const res = await owner.request(`/api/lists/${missing}/invitations`, {
      method: "POST",
      json: {},
    });
    expect(res.status).toBe(403);
    const listId = await createList(owner);
    const { token } = await invite(owner, listId);
    t.db.update(schema.list).set({ deletedAt: Date.now() }).where(eq(schema.list.id, listId)).run();
    expect(
      (await owner.request(`/api/lists/${listId}/invitations`, { method: "POST", json: {} }))
        .status,
    ).toBe(403);
    // A link to a list deleted after it was made no longer works.
    expect((await lookup(editor, token)).body).toEqual({ status: "unavailable" });
    expect((await accept(editor, token)).status).toBe(409);
  });

  it("refuses a malformed token with 400", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const editor = await signedIn(t, ola);
    expect((await lookup(editor, "short")).status).toBe(400);
  });

  it("sends the whole list to the joiner's devices that have synced before (joined_version)", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const owner = await signedIn(t, kari);
    const phone = await signedIn(t, ola);
    const laptop = await signedIn(t, ola);
    const listId = await createList(owner);
    const milk = newTask(listId, "Milk");
    await push(owner, [milk]);
    // Both of Ola's devices have synced, after Kari's list and task were written.
    const phoneSince = (await pull(phone)).version;
    const laptopSince = (await pull(laptop)).version;

    const { token } = await invite(owner, listId);
    expect((await accept(phone, token)).status).toBe(200);
    for (const [device, since] of [
      [phone, phoneSince],
      [laptop, laptopSince],
    ] as const) {
      const page = await pull(device, since);
      expect(page.lists.map((l) => l.id)).toEqual([listId]);
      expect(page.tasks.map((task) => task.id)).toEqual([milk.taskId]);
      expect(page.memberships.map((m) => m.userId).sort()).toEqual(
        [userId(t, kari.email), userId(t, ola.email)].sort(),
      );
      // Once synced past the join, only changes come.
      expect((await pull(device, page.version)).tasks).toEqual([]);
    }
  });

  it("sends the whole list again to a member who rejoins", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const listId = await createList(owner);
    const first = await invite(owner, listId);
    await accept(editor, first.token);
    await push(owner, [newTask(listId, "Milk")]);
    await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    const since = (await pull(editor)).version;
    const again = await invite(owner, listId);
    expect((await accept(editor, again.token)).status).toBe(200);
    const page = await pull(editor, since);
    expect(page.lists.map((l) => l.id)).toEqual([listId]);
    expect(page.tasks.map((task) => task.title)).toEqual(["Milk"]);
  });
});

describe("invitations of a blocked user (feature 7 FR-013)", () => {
  it("cannot be opened, used to join or used to create an account while the creator is blocked, and work again after", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const listId = await createList(owner);
    const { token } = await invite(owner, listId);
    const setBlocked = (at: Date | null) =>
      t.db
        .update(schema.user)
        .set({ blockedAt: at })
        .where(eq(schema.user.id, userId(t, kari.email)))
        .run();

    setBlocked(new Date());
    expect((await lookup(editor, token)).body).toEqual({ status: "unavailable" });
    expect((await accept(editor, token)).status).toBe(409);
    const newcomer = t.browser();
    const result = await newcomer.signIn(
      { email: "nina@example.com", name: "Nina" },
      { invitation: token, returnTo: "/invite" },
    );
    // No account in any case (feature 7b), and the pass carries no invitation that is blocked.
    expect(result.location).toContain("error=join_needed");
    expect(passOf(newcomer)?.i).toBeNull();
    expect(
      t.db.select().from(schema.user).where(eq(schema.user.email, "nina@example.com")).get(),
    ).toBeUndefined();

    setBlocked(null);
    expect((await lookup(editor, token)).body).toMatchObject({ status: "valid" });
    expect((await accept(editor, token)).status).toBe(200);
  });
});
