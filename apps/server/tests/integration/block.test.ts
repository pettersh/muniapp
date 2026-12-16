import { randomUUID } from "node:crypto";
import { adminUser } from "@muni/shared";
import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { WriteGate } from "../../src/db/write-gate.js";
import { liveSubscriptionsFor } from "../../src/push/subscriptions.js";
import {
  createTestApp,
  useFakeMicrosoft,
  type Browser,
  type TestApp,
} from "../support/fake-microsoft.js";
import { openLive } from "../support/live.js";
import { subscribeDevice, testPushSender } from "../support/push.js";
import { accept, createList, invite, sharingAllowlist } from "../support/sharing.js";
import { admin, kari, newTask, ola, pull, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

const block = (who: Browser, id: string) =>
  who.request(`/api/admin/users/${id}/block`, { method: "PUT", json: {} });
const unblock = (who: Browser, id: string) =>
  who.request(`/api/admin/users/${id}/block`, { method: "DELETE" });

/** Every row that belongs to the users' lists, tasks, My Day and reminders, in a stable form. */
function dataOf(t: TestApp) {
  return JSON.stringify({
    lists: t.db.select().from(schema.list).orderBy(schema.list.id).all(),
    memberships: t.db
      .select()
      .from(schema.membership)
      .orderBy(schema.membership.listId, schema.membership.userId)
      .all(),
    tasks: t.db.select().from(schema.task).orderBy(schema.task.id).all(),
    myDay: t.db.select().from(schema.myDayItem).all(),
    reminders: t.db.select().from(schema.reminder).all(),
  });
}

async function setup() {
  const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
  const administrator = await signedIn(t, admin);
  const user = await signedIn(t, kari);
  return { t, administrator, user, id: userId(t, kari.email) };
}

describe("PUT and DELETE /api/admin/users/:userId/block (feature 7 US3)", () => {
  it("blocks: sets the columns, adds a history row, ends sessions, devices and handoffs, and closes the stream", async () => {
    const { t, administrator, user, id } = await setup();
    const second = await signedIn(t, kari);
    const sender = testPushSender();
    subscribeDevice(t, kari.email, sender, "https://push.example.com/send/1");
    t.db
      .insert(schema.signInHandoff)
      .values({
        id: randomUUID(),
        secretHash: "x",
        returnTo: "/",
        userId: id,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
      })
      .run();
    const live = await openLive(user);
    await live.next();
    expect((await second.request("/api/me")).status).toBe(200);

    const res = await block(administrator, id);
    expect(res.status).toBe(200);
    const body = adminUser.parse(await res.json());
    expect(body.blockedAt).toEqual(expect.any(Number));

    const row = t.db.select().from(schema.user).where(eq(schema.user.id, id)).get()!;
    expect(row.blockedAt).toBeInstanceOf(Date);
    expect(row.blockedBy).toBe(userId(t, admin.email));
    const history = t.db.select().from(schema.userBlock).all();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ userId: id, blockedBy: row.blockedBy, unblockedAt: null });
    expect(
      t.db.select({ n: count() }).from(schema.session).where(eq(schema.session.userId, id)).get()!
        .n,
    ).toBe(0);
    expect(t.db.select({ n: count() }).from(schema.pushSubscription).get()!.n).toBe(0);
    expect(t.db.select({ n: count() }).from(schema.signInHandoff).get()!.n).toBe(0);

    // The old cookies answer 401, and the stream ends.
    expect((await user.request("/api/me")).status).toBe(401);
    expect((await second.request("/api/me")).status).toBe(401);
    await live.next(500);
    expect(live.ended()).toBe(true);
  });

  it("leaves lists, memberships, tasks, My Day and reminders as they were, also after unblocking", async () => {
    const { t, administrator, user, id } = await setup();
    const listId = await createList(user, "Mine");
    const task = newTask(listId, "Milk");
    const results = await push(user, [
      task,
      { type: "myDay.add", taskId: task.taskId, date: "2026-12-15" },
      { type: "reminder.set", taskId: task.taskId, remindAt: Date.now() + 3_600_000 },
    ]);
    expect(results.map((r) => r.outcome)).toEqual(["applied", "applied", "applied"]);
    const before = dataOf(t);

    expect((await block(administrator, id)).status).toBe(200);
    expect(dataOf(t)).toBe(before);
    const res = await unblock(administrator, id);
    expect(res.status).toBe(200);
    expect(adminUser.parse(await res.json()).blockedAt).toBeNull();
    expect(dataOf(t)).toBe(before);

    const again = t.browser();
    expect((await again.signIn(kari)).status).toBeLessThan(400);
    const page = await pull(again);
    expect(page.lists.map((l) => l.id)).toEqual([listId]);
    expect(page.tasks.map((x) => x.title)).toEqual(["Milk"]);
  });

  it("is idempotent in both directions, with one open history row", async () => {
    const { t, administrator, id } = await setup();
    expect((await block(administrator, id)).status).toBe(200);
    const first = t.db.select().from(schema.user).where(eq(schema.user.id, id)).get()!.blockedAt;
    expect((await block(administrator, id)).status).toBe(200);
    expect(t.db.select().from(schema.user).where(eq(schema.user.id, id)).get()!.blockedAt).toEqual(
      first,
    );
    expect(t.db.select().from(schema.userBlock).all()).toHaveLength(1);

    expect((await unblock(administrator, id)).status).toBe(200);
    const closed = t.db.select().from(schema.userBlock).get()!;
    expect(closed.unblockedAt).toBeInstanceOf(Date);
    expect(closed.unblockedBy).toBe(userId(t, admin.email));
    const user = t.db.select().from(schema.user).where(eq(schema.user.id, id)).get()!;
    expect(user.blockedAt).toBeNull();
    expect(user.blockedBy).toBeNull();
    expect((await unblock(administrator, id)).status).toBe(200);
    expect(t.db.select().from(schema.userBlock).all()).toHaveLength(1);
  });

  it("refuses to block the administrator, also after ADMIN_EMAIL changes", async () => {
    const { t, administrator } = await setup();
    const adminId = userId(t, admin.email);
    const refused = await block(administrator, adminId);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "administrator" });

    const database = t.database;
    const next = createTestApp(fake(), {
      database,
      adminEmail: kari.email,
      allowedEmails: sharingAllowlist,
    });
    const newAdmin = next.browser();
    await newAdmin.signIn(kari);
    expect((await block(newAdmin, userId(next, kari.email))).status).toBe(409);
    expect((await block(newAdmin, adminId)).status).toBe(200);
  });

  it("answers 404 for an unknown user, a deleted user and an ID that is not a UUID, and 503 when it cannot write", async () => {
    let open = true;
    const t = createTestApp(fake(), { gate: new WriteGate(() => open) });
    const administrator = await signedIn(t, admin);
    const gone = randomUUID();
    t.db
      .insert(schema.user)
      .values({
        id: gone,
        name: "Gone",
        email: "gone@example.com",
        registeredVia: "allowlist",
        deletedAt: new Date(),
      })
      .run();
    for (const id of [randomUUID(), gone, "not-a-uuid"]) {
      const res = await block(administrator, id);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    const kariId = (await signedIn(t, kari), userId(t, kari.email));
    open = false;
    const res = await block(administrator, kariId);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
  });

  it("keeps a blocked owner as owner, and lets an editor add tasks and leave", async () => {
    const { t, administrator, user, id } = await setup();
    const editor = await signedIn(t, ola);
    const listId = await createList(user, "Shared");
    const { token } = await invite(user, listId);
    expect((await accept(editor, token)).status).toBe(200);
    await block(administrator, id);

    const owner = t.db
      .select()
      .from(schema.membership)
      .where(eq(schema.membership.userId, id))
      .get()!;
    expect(owner.role).toBe("owner");
    expect(owner.deletedAt).toBeNull();
    const added = newTask(listId, "From the editor");
    expect(await push(editor, [added])).toEqual([expect.objectContaining({ outcome: "applied" })]);
    const left = await editor.request(`/api/lists/${listId}/leave`, { method: "POST", json: {} });
    // The owner must transfer ownership before leaving; the editor may leave.
    expect(left.status).toBe(204);
  });

  it("returns no device of a blocked user from liveSubscriptionsFor, even one added after the block", async () => {
    const { t, administrator, id } = await setup();
    const sender = testPushSender();
    await block(administrator, id);
    // A session made in the instant around the block, with a device on it.
    const sessionId = randomUUID();
    t.db
      .insert(schema.session)
      .values({
        id: sessionId,
        userId: id,
        token: randomUUID(),
        expiresAt: new Date(Date.now() + 86_400_000),
        updatedAt: new Date(),
        confirmedAt: new Date(),
      })
      .run();
    t.db
      .insert(schema.pushSubscription)
      .values({
        id: randomUUID(),
        userId: id,
        sessionId,
        endpoint: "https://push.example.com/send/late",
        p256dh: "k",
        auth: "a",
        language: "en",
        vapidKey: sender.vapidKey!,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
      .run();
    expect(liveSubscriptionsFor(t.db, [id], sender.vapidKey, Date.now())).toEqual([]);
    await unblock(administrator, id);
    expect(liveSubscriptionsFor(t.db, [id], sender.vapidKey, Date.now())).toHaveLength(1);
  });

  it("does not say in session-status that a user is blocked", async () => {
    const { t, administrator, id } = await setup();
    await block(administrator, id);
    const res = await t.browser().request(`/api/session-status?user=${id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).not.toHaveProperty("account");
  });
});
