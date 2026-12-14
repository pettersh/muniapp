import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft, type TestApp } from "../support/fake-microsoft.js";
import { openLive } from "../support/live.js";
import { accept, createList, invite, sharingAllowlist } from "../support/sharing.js";
import { kari, newTask, ola, pull, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();
const today = "2026-12-14";

/** Kari owns "Groceries" with "Milk", and Ola has joined it. */
async function setup() {
  const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const listId = await createList(owner);
  const task = newTask(listId, "Milk");
  await push(owner, [task]);
  const { token } = await invite(owner, listId);
  expect((await accept(editor, token)).status).toBe(200);
  return { t, owner, editor, listId, taskId: task.taskId };
}

const taskRecord = (t: TestApp, taskId: string) =>
  t.db.select().from(schema.task).where(eq(schema.task.id, taskId)).get()!;

const rowsOf = (t: TestApp, email: string) =>
  t.db
    .select()
    .from(schema.myDayItem)
    .where(eq(schema.myDayItem.userId, userId(t, email)))
    .all();

describe("My Day on the server (feature 5)", () => {
  it("adds, adds again from a second device as one row, removes and adds again", async () => {
    const { t, owner, taskId } = await setup();
    const laptop = await signedIn(t, kari);
    const before = taskRecord(t, taskId);

    expect(await push(owner, [{ type: "myDay.add", taskId, date: today }])).toEqual([
      expect.objectContaining({ outcome: "applied" }),
    ]);
    expect(await push(laptop, [{ type: "myDay.add", taskId, date: today }])).toEqual([
      expect.objectContaining({ outcome: "applied" }),
    ]);
    expect(rowsOf(t, kari.email)).toHaveLength(1);
    expect((await pull(laptop)).myDay).toEqual([
      expect.objectContaining({ taskId, date: today, deletedAt: null }),
    ]);

    const since = (await pull(owner)).version;
    await push(laptop, [{ type: "myDay.remove", taskId }]);
    const removed = await pull(owner, since);
    expect(removed.myDay).toEqual([
      expect.objectContaining({ taskId, deletedAt: expect.any(Number) }),
    ]);
    expect(removed.tasks).toEqual([]);

    await push(owner, [{ type: "myDay.add", taskId, date: today }]);
    expect(rowsOf(t, kari.email)).toEqual([expect.objectContaining({ deletedAt: null })]);

    // The task never changed (FR-014).
    const after = taskRecord(t, taskId);
    expect(after.version).toBe(before.version);
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  it("gives each user only their own rows in the pull", async () => {
    const { t, owner, editor, taskId } = await setup();
    await push(owner, [{ type: "myDay.add", taskId, date: today }]);
    expect((await pull(editor)).myDay).toEqual([]);
    await push(editor, [{ type: "myDay.add", taskId, date: today }]);
    await push(editor, [{ type: "myDay.remove", taskId }]);
    // Ola's removal leaves Kari's entry alone (US2 scenario 6).
    expect((await pull(owner)).myDay).toEqual([expect.objectContaining({ deletedAt: null })]);
    expect(rowsOf(t, ola.email)).toEqual([
      expect.objectContaining({ deletedAt: expect.any(Number) }),
    ]);
  });

  it("sends changed to the user's own other stream only (FR-019, SC-005)", async () => {
    const { t, owner, editor, taskId } = await setup();
    const laptop = await signedIn(t, kari);
    const laptopLive = await openLive(laptop);
    const editorLive = await openLive(editor);
    await laptopLive.next();
    await editorLive.next();

    await push(owner, [{ type: "myDay.add", taskId, date: today }]);
    const event = await laptopLive.next();
    expect(event?.event).toBe("changed");
    expect(JSON.parse(event!.data).version).toBe((await pull(owner)).version);
    expect(await editorLive.next(300)).toBeNull();

    await push(owner, [{ type: "myDay.remove", taskId }]);
    expect((await laptopLive.next())?.event).toBe("changed");
    expect(await editorLive.next(300)).toBeNull();
    await laptopLive.close();
    await editorLive.close();
  });

  it("ends the entries when the user is removed, and rejoining does not bring them back", async () => {
    const { t, owner, editor, listId, taskId } = await setup();
    await push(editor, [{ type: "myDay.add", taskId, date: today }]);
    const since = (await pull(editor)).version;
    const res = await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(204);
    const after = await pull(editor, since);
    expect(after.myDay).toEqual([
      expect.objectContaining({ taskId, deletedAt: expect.any(Number) }),
    ]);
    const membership = after.memberships.find((m) => m.userId === userId(t, ola.email));
    expect(membership?.deletedAt).toBe(after.myDay[0]!.deletedAt);

    const { token } = await invite(owner, listId);
    expect((await accept(editor, token)).status).toBe(200);
    expect(rowsOf(t, ola.email)).toEqual([
      expect.objectContaining({ deletedAt: expect.any(Number) }),
    ]);
    expect((await pull(editor)).myDay).toEqual([]);
  });

  it("ends the entries when the user leaves", async () => {
    const { t, editor, listId, taskId } = await setup();
    await push(editor, [{ type: "myDay.add", taskId, date: today }]);
    const res = await editor.request(`/api/lists/${listId}/leave`, { method: "POST", json: {} });
    expect(res.status).toBe(204);
    expect(rowsOf(t, ola.email)).toEqual([
      expect.objectContaining({ deletedAt: expect.any(Number) }),
    ]);
  });

  it("marks every entry of a deleted account deleted (FR-027)", async () => {
    const { t, owner, editor, taskId } = await setup();
    const own = await createList(editor, "Ola's");
    const ownTask = newTask(own, "Paint");
    await push(editor, [ownTask]);
    await push(editor, [
      { type: "myDay.add", taskId, date: today },
      { type: "myDay.add", taskId: ownTask.taskId, date: today },
    ]);
    const olaId = userId(t, ola.email);
    const res = await editor.request("/api/me", { method: "DELETE", json: { confirm: true } });
    expect(res.status).toBe(204);
    const rows = t.db
      .select()
      .from(schema.myDayItem)
      .where(eq(schema.myDayItem.userId, olaId))
      .all();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.deletedAt !== null)).toBe(true);
    // Kari's own My Day is untouched.
    await push(owner, [{ type: "myDay.add", taskId, date: today }]);
    expect((await pull(owner)).myDay).toHaveLength(1);
  });

  it("lets a completion reach another member as a task change only (MD-06)", async () => {
    const { owner, editor, taskId } = await setup();
    const since = (await pull(editor)).version;
    await push(owner, [{ type: "myDay.add", taskId, date: today }]);
    const editorLive = await openLive(editor);
    await editorLive.next();
    await push(owner, [
      { type: "task.setCompleted", taskId, completed: true, completedAt: Date.now() },
    ]);
    expect((await editorLive.next())?.event).toBe("changed");
    const page = await pull(editor, since);
    expect(page.tasks).toEqual([expect.objectContaining({ id: taskId })]);
    expect(page.tasks[0]!.completedAt).not.toBeNull();
    expect(page.myDay).toEqual([]);
    await editorLive.close();
  });
});
