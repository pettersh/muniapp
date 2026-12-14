import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft, type Browser } from "../support/fake-microsoft.js";
import { openLive } from "../support/live.js";
import { accept, createList, invite, sharingAllowlist } from "../support/sharing.js";
import { kari, newTask, ola, pull, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

/** Kari owns "Groceries", and Ola joined it through a link. */
async function sharedList() {
  const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const listId = await createList(owner);
  const { token } = await invite(owner, listId);
  expect((await accept(editor, token)).status).toBe(200);
  const ids = { owner: userId(t, kari.email), editor: userId(t, ola.email) };
  return { t, owner, editor, listId, ids };
}

function membershipOf(t: ReturnType<typeof createTestApp>, listId: string, memberId: string) {
  return t.db
    .select()
    .from(schema.membership)
    .where(and(eq(schema.membership.listId, listId), eq(schema.membership.userId, memberId)))
    .get();
}

const remove = (owner: Browser, listId: string, memberId: string) =>
  owner.request(`/api/lists/${listId}/members/${memberId}`, { method: "DELETE" });
const leave = (member: Browser, listId: string) =>
  member.request(`/api/lists/${listId}/leave`, { method: "POST", json: {} });
const handOver = (owner: Browser, listId: string, memberId: string) =>
  owner.request(`/api/lists/${listId}/owner`, { method: "PUT", json: { userId: memberId } });

describe("invitations of a list (feature 4 contracts/http-api.md)", () => {
  it("lists working invitations newest first, and revokes with 204 twice", async () => {
    const { owner, listId } = await sharedList();
    const first = await invite(owner, listId);
    const second = await invite(owner, listId);
    const listed = await owner.request(`/api/lists/${listId}/invitations`);
    const body = (await listed.json()) as { invitations: Array<{ id: string }> };
    expect(body.invitations.map((i) => i.id)).toEqual([second.id, first.id]);
    for (let i = 0; i < 2; i++) {
      const res = await owner.request(`/api/lists/${listId}/invitations/${first.id}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(204);
    }
    const after = (await (await owner.request(`/api/lists/${listId}/invitations`)).json()) as {
      invitations: Array<{ id: string }>;
    };
    expect(after.invitations.map((i) => i.id)).toEqual([second.id]);
  });
});

describe("removing a member (SH-06, FR-012, FR-013)", () => {
  it("ends the membership with removed_by, and the member loses the list", async () => {
    const { t, owner, editor, listId, ids } = await sharedList();
    const since = (await pull(editor)).version;
    expect((await remove(owner, listId, ids.editor)).status).toBe(204);
    expect(membershipOf(t, listId, ids.editor)).toMatchObject({ removedBy: ids.owner });
    expect(membershipOf(t, listId, ids.editor)!.deletedAt).not.toBeNull();

    // Their push is refused, and their pull returns only their own ended membership.
    const [result] = await push(editor, [newTask(listId, "Milk")]);
    expect(result).toMatchObject({ outcome: "rejected", reason: "forbidden" });
    const page = await pull(editor, since);
    expect(page.lists).toEqual([]);
    expect(page.tasks).toEqual([]);
    expect(page.memberships).toEqual([
      expect.objectContaining({ listId, userId: ids.editor, removedBy: ids.owner }),
    ]);
    expect(page.memberships[0]!.deletedAt).not.toBeNull();
    // A first pull leaves ended memberships out.
    const first = await pull(editor);
    expect(first.memberships).toEqual([]);
  });

  it("gives back the same row, with a new added_at, when the member rejoins", async () => {
    const { t, owner, editor, listId, ids } = await sharedList();
    const before = membershipOf(t, listId, ids.editor)!;
    await remove(owner, listId, ids.editor);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const { token } = await invite(owner, listId);
    expect((await accept(editor, token)).status).toBe(200);
    const after = membershipOf(t, listId, ids.editor)!;
    expect(after).toMatchObject({ role: "editor", deletedAt: null, removedBy: null });
    expect(after.addedAt).toBeGreaterThan(before.addedAt);
    expect(t.db.select().from(schema.membership).all()).toHaveLength(2);
  });

  it("tells the list's members, and nothing reaches the removed member any more", async () => {
    const { owner, editor, listId, ids } = await sharedList();
    const ownerLive = await openLive(owner);
    const editorLive = await openLive(editor);
    await ownerLive.next();
    await editorLive.next();
    expect((await remove(owner, listId, ids.editor)).status).toBe(204);
    expect((await ownerLive.next())?.event).toBe("changed");
    expect(await editorLive.next(300)).toBeNull();
    await push(owner, [newTask(listId, "Milk")]);
    expect((await ownerLive.next())?.event).toBe("changed");
    expect(await editorLive.next(300)).toBeNull();
    await ownerLive.close();
    await editorLive.close();
  });
});

describe("leaving and handing over (SH-07, FR-015 to FR-017)", () => {
  it("lets an editor leave with removed_by null; their tasks keep created_by", async () => {
    const { t, editor, owner, listId, ids } = await sharedList();
    const task = newTask(listId, "Milk");
    await push(editor, [task]);
    expect((await leave(editor, listId)).status).toBe(204);
    const row = membershipOf(t, listId, ids.editor)!;
    expect(row.deletedAt).not.toBeNull();
    expect(row.removedBy).toBeNull();
    const ownerPage = await pull(owner);
    expect(ownerPage.tasks.find((x) => x.id === task.taskId)?.createdBy).toBe(ids.editor);
    expect(ownerPage.memberships.filter((m) => m.deletedAt === null)).toHaveLength(1);
  });

  it("refuses leave for the owner with 403", async () => {
    const { owner, listId } = await sharedList();
    expect((await leave(owner, listId)).status).toBe(403);
  });

  it("swaps the roles in one step, keeping one owner; then the old owner may leave", async () => {
    const { t, owner, listId, ids } = await sharedList();
    expect((await handOver(owner, listId, ids.editor)).status).toBe(204);
    expect(membershipOf(t, listId, ids.owner)!.role).toBe("editor");
    expect(membershipOf(t, listId, ids.editor)!.role).toBe("owner");
    const owners = t.db
      .select()
      .from(schema.membership)
      .where(and(eq(schema.membership.listId, listId), eq(schema.membership.role, "owner")))
      .all();
    expect(owners).toHaveLength(1);
    expect((await leave(owner, listId)).status).toBe(204);
  });

  it("refuses a hand-over to someone who is not an active editor with 400", async () => {
    const { owner, editor, listId, ids } = await sharedList();
    await leave(editor, listId);
    expect((await handOver(owner, listId, ids.editor)).status).toBe(400);
    expect((await handOver(owner, listId, ids.owner)).status).toBe(400);
  });
});
