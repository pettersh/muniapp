import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { openDatabase } from "../../src/db/client.js";
import { PushSender } from "../../src/push/send.js";
import { ReminderSender } from "../../src/reminders/sender.js";
import { createTestApp, useFakeMicrosoft, type TestApp } from "../support/fake-microsoft.js";
import {
  decryptFor,
  startFakePushService,
  type FakePushService,
} from "../support/fake-push-service.js";
import { openLive } from "../support/live.js";
import { subscribeDevice, testPushSender, testReminderSender } from "../support/push.js";
import { accept, createList, invite, sharingAllowlist } from "../support/sharing.js";
import { kari, newTask, ola, pull, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();
const minute = 60_000;

let service: FakePushService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
});

/** Kari owns "Home" with "Call the dentist", and Ola has joined it. */
async function setup(options: { push?: PushSender } = {}) {
  const t = createTestApp(fake(), { allowedEmails: sharingAllowlist, push: options.push });
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const listId = await createList(owner, "Home");
  const task = newTask(listId, "Call the dentist");
  await push(owner, [task]);
  const { token } = await invite(owner, listId);
  expect((await accept(editor, token)).status).toBe(200);
  return { t, owner, editor, listId, taskId: task.taskId };
}

const taskRecord = (t: TestApp, taskId: string) =>
  t.db.select().from(schema.task).where(eq(schema.task.id, taskId)).get()!;

const reminderOf = (t: TestApp, email: string, taskId: string) =>
  t.db
    .select()
    .from(schema.reminder)
    .where(and(eq(schema.reminder.userId, userId(t, email)), eq(schema.reminder.taskId, taskId)))
    .get();

const rowsOf = (t: TestApp, email: string) =>
  t.db
    .select()
    .from(schema.reminder)
    .where(eq(schema.reminder.userId, userId(t, email)))
    .all();

describe("reminders on the server (feature 6)", () => {
  it("sets, sets again from a second device as one row, removes and sets again", async () => {
    const { t, owner, taskId } = await setup();
    const laptop = await signedIn(t, kari);
    const before = taskRecord(t, taskId);
    const at = Date.now() + 60 * minute;

    expect(await push(owner, [{ type: "reminder.set", taskId, remindAt: at }])).toEqual([
      expect.objectContaining({ outcome: "applied" }),
    ]);
    expect(await push(laptop, [{ type: "reminder.set", taskId, remindAt: at + minute }])).toEqual([
      expect.objectContaining({ outcome: "applied" }),
    ]);
    expect(rowsOf(t, kari.email)).toHaveLength(1);
    const page = await pull(laptop);
    expect(page.reminders).toEqual([
      {
        taskId,
        remindAt: at + minute,
        outcome: null,
        outcomeAt: null,
        updatedAt: expect.any(Number),
        deletedAt: null,
      },
    ]);
    expect(page.reminders[0]).not.toHaveProperty("claimedAt");

    // A time in the past is applied: the sender decides (research R2).
    expect(
      await push(owner, [{ type: "reminder.set", taskId, remindAt: Date.now() - minute }]),
    ).toEqual([expect.objectContaining({ outcome: "applied" })]);

    const since = (await pull(owner)).version;
    await push(laptop, [{ type: "reminder.remove", taskId }]);
    const removed = await pull(owner, since);
    expect(removed.reminders).toEqual([
      expect.objectContaining({ taskId, deletedAt: expect.any(Number) }),
    ]);
    expect(removed.tasks).toEqual([]);

    await push(owner, [{ type: "reminder.set", taskId, remindAt: at }]);
    expect(rowsOf(t, kari.email)).toEqual([expect.objectContaining({ deletedAt: null })]);

    // The task never changed (FR-012).
    const after = taskRecord(t, taskId);
    expect(after.version).toBe(before.version);
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  it("gives each user only their own reminders in the pull", async () => {
    const { t, owner, editor, taskId } = await setup();
    const at = Date.now() + 60 * minute;
    await push(owner, [{ type: "reminder.set", taskId, remindAt: at }]);
    expect((await pull(editor)).reminders).toEqual([]);
    await push(editor, [{ type: "reminder.set", taskId, remindAt: at }]);
    await push(editor, [{ type: "reminder.remove", taskId }]);
    // Ola's removal leaves Kari's reminder alone (US3 scenario 6).
    expect((await pull(owner)).reminders).toEqual([expect.objectContaining({ deletedAt: null })]);
    expect(rowsOf(t, ola.email)).toEqual([
      expect.objectContaining({ deletedAt: expect.any(Number) }),
    ]);
  });

  it("tells the user's other devices live, and the other members nothing (SC-005)", async () => {
    const { t, owner, editor, taskId } = await setup();
    const laptop = await signedIn(t, kari);
    const laptopLive = await openLive(laptop);
    const editorLive = await openLive(editor);
    await laptopLive.next();
    await editorLive.next();

    await push(owner, [{ type: "reminder.set", taskId, remindAt: Date.now() + minute }]);
    const event = await laptopLive.next();
    expect(event?.event).toBe("changed");
    expect(JSON.parse(event!.data).version).toBe((await pull(owner)).version);
    expect(await editorLive.next(300)).toBeNull();

    await push(owner, [{ type: "reminder.remove", taskId }]);
    expect((await laptopLive.next())?.event).toBe("changed");
    expect(await editorLive.next(300)).toBeNull();
    await laptopLive.close();
    await editorLive.close();
  });

  it("leaves the task and the other members' pulls alone (FR-012)", async () => {
    const { owner, editor, taskId } = await setup();
    const since = (await pull(editor)).version;
    await push(owner, [{ type: "reminder.set", taskId, remindAt: Date.now() + minute }]);
    const page = await pull(editor, since);
    expect(page.tasks).toEqual([]);
    expect(page.reminders).toEqual([]);
  });

  it("ends the reminders when the user is removed, and rejoining does not bring them back", async () => {
    const { t, owner, editor, listId, taskId } = await setup();
    await push(editor, [{ type: "reminder.set", taskId, remindAt: Date.now() + 60 * minute }]);
    const since = (await pull(editor)).version;
    const res = await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(204);
    expect(reminderOf(t, ola.email, taskId)).toMatchObject({ deletedAt: expect.any(Number) });
    expect((await pull(editor, since)).reminders).toEqual([
      expect.objectContaining({ taskId, deletedAt: expect.any(Number) }),
    ]);

    const { token } = await invite(owner, listId);
    expect((await accept(editor, token)).status).toBe(200);
    expect(reminderOf(t, ola.email, taskId)).toMatchObject({ deletedAt: expect.any(Number) });
    expect((await pull(editor)).reminders).toEqual([]);
  });

  it("ends the reminders when the user leaves", async () => {
    const { t, editor, listId, taskId } = await setup();
    await push(editor, [{ type: "reminder.set", taskId, remindAt: Date.now() + 60 * minute }]);
    const res = await editor.request(`/api/lists/${listId}/leave`, { method: "POST", json: {} });
    expect(res.status).toBe(204);
    expect(reminderOf(t, ola.email, taskId)).toMatchObject({ deletedAt: expect.any(Number) });
  });

  it("leaves the reminders alone when a push from an older app changes only tasks", async () => {
    const { t, owner, editor, taskId } = await setup();
    await push(owner, [{ type: "reminder.set", taskId, remindAt: Date.now() + 60 * minute }]);
    const before = reminderOf(t, kari.email, taskId);
    await push(editor, [
      { type: "task.update", taskId, title: "Call the dentist again" },
      { type: "task.setCompleted", taskId, completed: true, completedAt: Date.now() },
      { type: "task.setCompleted", taskId, completed: false },
    ]);
    await pull(editor);
    expect(reminderOf(t, kari.email, taskId)).toEqual(before);
  });

  it("marks every reminder deleted and deletes every device when the account is deleted (FR-032)", async () => {
    const pushSender = testPushSender();
    const { t, editor, listId, taskId } = await setup({ push: pushSender });
    const other = newTask(listId, "Another");
    await push(editor, [other]);
    await push(editor, [
      { type: "reminder.set", taskId, remindAt: Date.now() + 60 * minute },
      { type: "reminder.set", taskId: other.taskId, remindAt: Date.now() + 60 * minute },
    ]);
    subscribeDevice(t, ola.email, pushSender, "https://push.example.com/1");
    // The address goes with the account, so the ID is read first.
    const olaId = userId(t, ola.email);
    const res = await editor.request("/api/me", { method: "DELETE", json: { confirm: true } });
    expect(res.status).toBe(204);
    const rows = t.db.select().from(schema.reminder).where(eq(schema.reminder.userId, olaId)).all();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.deletedAt !== null)).toBe(true);
    const devices = t.db
      .select()
      .from(schema.pushSubscription)
      .where(eq(schema.pushSubscription.userId, olaId))
      .all();
    expect(devices).toEqual([]);
  });
});

describe("the sender against a push service (feature 6 research R17)", () => {
  async function withService() {
    service = await startFakePushService();
    const pushSender = testPushSender();
    const s = await setup({ push: pushSender });
    return { ...s, pushSender, service };
  }

  it("sends a reminder once to each of the owner's devices, readable only by them, and nothing to anyone else", async () => {
    const { t, owner, editor, taskId, pushSender, service } = await withService();
    const laptop = await signedIn(t, kari);
    void laptop;
    const phone = subscribeDevice(t, kari.email, pushSender, service.endpoint(), "nb");
    const second = subscribeDevice(t, kari.email, pushSender, service.endpoint());
    subscribeDevice(t, ola.email, pushSender, service.endpoint());
    void editor;
    const remindAt = Date.now() + 2 * minute;
    await push(owner, [{ type: "reminder.set", taskId, remindAt }]);

    const clock = { now: remindAt - 1000 };
    const sender = testReminderSender(t, pushSender, clock);
    await sender.run();
    expect(service.requests).toHaveLength(0);

    clock.now = remindAt + 1000;
    await sender.run();
    await sender.run();
    expect(service.requests).toHaveLength(2);
    const bodies = service.requests.map((r) => r.body);
    const readable = [phone, second].map((device) =>
      bodies.map((body) => {
        try {
          return JSON.parse(decryptFor(device, body)) as { title: string; body: string };
        } catch {
          return null;
        }
      }),
    );
    for (const results of readable) {
      expect(results.filter(Boolean)).toEqual([
        expect.objectContaining({ title: "Call the dentist", body: "Home", kind: "reminder" }),
      ]);
    }
    expect(service.requests.every((r) => r.headers.urgency === "high")).toBe(true);
    expect(reminderOf(t, kari.email, taskId)).toMatchObject({ outcome: "sent" });
  });

  it("sends each reminder once when two senders share the database (FR-017)", async () => {
    const { t, owner, taskId, pushSender, service } = await withService();
    subscribeDevice(t, kari.email, pushSender, service.endpoint());
    const remindAt = Date.now();
    await push(owner, [{ type: "reminder.set", taskId, remindAt }]);
    const second = openDatabase(t.database.path);
    try {
      const clock = { now: remindAt + 1000 };
      const one = testReminderSender(t, pushSender, clock);
      const two = new ReminderSender({
        db: second.db,
        gate: t.gate,
        push: pushSender,
        logger: t.logger,
        now: () => clock.now,
      });
      await Promise.all([one.run(), two.run(), one.run(), two.run()]);
      expect(service.requests).toHaveLength(1);
    } finally {
      second.close();
    }
  });

  it("sends 600 reminders due in one minute within 60 seconds, with at most 10 in flight", async () => {
    service = await startFakePushService({ delayMs: 5 });
    const pushSender = testPushSender();
    const { t, owner, listId } = await setup({ push: pushSender });
    subscribeDevice(t, kari.email, pushSender, service.endpoint());
    const remindAt = Date.now();
    const kariId = userId(t, kari.email);
    const now = Date.now();
    t.sqlite.transaction(() => {
      for (let i = 0; i < 600; i++) {
        const taskId = randomUUID();
        t.db
          .insert(schema.task)
          .values({
            id: taskId,
            listId,
            title: `Task ${i}`,
            sortKey: `a${i}`,
            createdBy: kariId,
            createdAt: now,
            updatedAt: now,
            version: 1,
          })
          .run();
        t.db
          .insert(schema.reminder)
          .values({ userId: kariId, taskId, remindAt, updatedAt: now, version: 1 })
          .run();
      }
    })();
    void owner;
    const started = performance.now();
    const summary = await testReminderSender(t, pushSender, { now: remindAt + 1000 }).run();
    const elapsed = performance.now() - started;
    expect(summary).toMatchObject({ due: 600, sent: 600, accepted: 600 });
    expect(service.requests).toHaveLength(600);
    expect(service.maxInFlight()).toBeLessThanOrEqual(10);
    expect(elapsed).toBeLessThan(60_000);
  });

  it("sends nothing to a device whose session was signed out or expired (FR-030)", async () => {
    const { t, owner, taskId, pushSender, service } = await withService();
    const laptop = await signedIn(t, kari);
    subscribeDevice(t, kari.email, pushSender, service.endpoint());
    const signOut = await laptop.request("/api/auth/sign-out", { method: "POST", json: {} });
    expect(signOut.status).toBe(200);
    // The phone's session expires.
    subscribeDevice(t, kari.email, pushSender, service.endpoint());
    t.db
      .update(schema.session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.session.userId, userId(t, kari.email)))
      .run();
    const remindAt = Date.now();
    void owner;
    t.db
      .insert(schema.reminder)
      .values({ userId: userId(t, kari.email), taskId, remindAt, updatedAt: remindAt, version: 1 })
      .run();
    await testReminderSender(t, pushSender, { now: remindAt + 1000 }).run();
    expect(service.requests).toHaveLength(0);
    expect(reminderOf(t, kari.email, taskId)).toMatchObject({ outcome: "sent" });
  });

  it("deletes a device the push service calls gone, and still reaches the other (FR-031)", async () => {
    const { t, owner, taskId, pushSender, service } = await withService();
    const gone = subscribeDevice(t, kari.email, pushSender, service.endpoint("410"));
    const kept = subscribeDevice(t, kari.email, pushSender, service.endpoint());
    const remindAt = Date.now();
    await push(owner, [{ type: "reminder.set", taskId, remindAt }]);
    const summary = await testReminderSender(t, pushSender, { now: remindAt + 1000 }).run();
    expect(summary).toMatchObject({ gone: 1, accepted: 1 });
    const left = t.db
      .select({ id: schema.pushSubscription.id })
      .from(schema.pushSubscription)
      .all();
    expect(left).toEqual([{ id: kept.id }]);
    expect(left).not.toContainEqual({ id: gone.id });
  });

  it("settles due reminders without any request when the server has no keys (FR-037)", async () => {
    service = await startFakePushService();
    const { t, owner, taskId } = await setup();
    const pushSender = new PushSender({ mode: "not_configured" });
    const remindAt = Date.now();
    await push(owner, [{ type: "reminder.set", taskId, remindAt }]);
    await testReminderSender(t, pushSender, { now: remindAt + 1000 }).run();
    expect(service.requests).toHaveLength(0);
    expect(reminderOf(t, kari.email, taskId)).toMatchObject({ outcome: "sent" });
  });
});

describe("reminders follow what happens to their tasks (feature 6 US3)", () => {
  async function withService() {
    service = await startFakePushService();
    const pushSender = testPushSender();
    const s = await setup({ push: pushSender });
    return { ...s, pushSender, service };
  }

  it("sends a removed member no reminder set before the removal and due after it", async () => {
    const { t, owner, editor, listId, taskId, pushSender, service } = await withService();
    subscribeDevice(t, ola.email, pushSender, service.endpoint());
    const remindAt = Date.now() + minute;
    await push(editor, [{ type: "reminder.set", taskId, remindAt }]);
    await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    const before = service.requests.length;
    await testReminderSender(t, pushSender, { now: remindAt + 1000 }).run();
    // Only the list notification, never the reminder.
    expect(service.requests.slice(before).filter((r) => r.headers.urgency === "high")).toHaveLength(
      0,
    );
  });

  it("sends a reminder changed from 10:05 to 10:10 at 10:10 only", async () => {
    const { t, owner, taskId, pushSender, service } = await withService();
    subscribeDevice(t, kari.email, pushSender, service.endpoint());
    const base = Date.now() + 60 * minute;
    await push(owner, [{ type: "reminder.set", taskId, remindAt: base + 5 * minute }]);
    await push(owner, [{ type: "reminder.set", taskId, remindAt: base + 10 * minute }]);
    const clock = { now: base + 5 * minute + 1000 };
    const sender = testReminderSender(t, pushSender, clock);
    await sender.run();
    expect(service.requests).toHaveLength(0);
    clock.now = base + 10 * minute + 1000;
    await sender.run();
    expect(service.requests).toHaveLength(1);
  });

  it("never sends a removed reminder", async () => {
    const { t, owner, taskId, pushSender, service } = await withService();
    subscribeDevice(t, kari.email, pushSender, service.endpoint());
    const remindAt = Date.now() + minute;
    await push(owner, [{ type: "reminder.set", taskId, remindAt }]);
    await push(owner, [{ type: "reminder.remove", taskId }]);
    await testReminderSender(t, pushSender, { now: remindAt + 1000 }).run();
    expect(service.requests).toHaveLength(0);
  });

  it("sends each member's reminder on the same task only to that member (US3 scenario 6)", async () => {
    const { t, owner, editor, taskId, pushSender, service } = await withService();
    const kariDevice = subscribeDevice(t, kari.email, pushSender, service.endpoint());
    const olaDevice = subscribeDevice(t, ola.email, pushSender, service.endpoint());
    const remindAt = Date.now() + minute;
    await push(owner, [{ type: "reminder.set", taskId, remindAt }]);
    await push(editor, [{ type: "reminder.set", taskId, remindAt: remindAt + minute }]);
    const clock = { now: remindAt + 1000 };
    const sender = testReminderSender(t, pushSender, clock);
    await sender.run();
    expect(service.requests).toHaveLength(1);
    expect(() => decryptFor(kariDevice, service.requests[0]!.body)).not.toThrow();
    clock.now = remindAt + minute + 1000;
    await sender.run();
    expect(service.requests).toHaveLength(2);
    expect(() => decryptFor(olaDevice, service.requests[1]!.body)).not.toThrow();
  });
});
