import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../../../src/db/client.js";
import * as schema from "../../../src/db/schema.js";
import { WriteGate } from "../../../src/db/write-gate.js";
import { createLogger } from "../../../src/logger.js";
import type { PushMessage, PushOutcome, PushResult, PushSender } from "../../../src/push/send.js";
import {
  maxLatenessMs,
  nextRunAt,
  ReminderSender,
  reminderTtlSeconds,
  staleClaimMs,
} from "../../../src/reminders/sender.js";
import { addList, addMember, addTask, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

const minute = 60_000;
const t0 = Date.UTC(2026, 11, 15, 9, 0, 0);
const vapidKey = "fingerprint-0001";

/** A push sender that records what it is asked to send, and answers as told. */
class FakePush {
  readonly configured = true;
  readonly publicKey = "public";
  readonly vapidKey = vapidKey;
  readonly sent: PushMessage[] = [];
  answer: (message: PushMessage) => PushResult = () => "accepted";
  /** Runs while "sending", to change the database in between. */
  during: (() => void) | undefined;

  send(messages: readonly PushMessage[]): Promise<PushOutcome[]> {
    this.during?.();
    this.sent.push(...messages);
    return Promise.resolve(messages.map((m) => ({ target: m.target, result: this.answer(m) })));
  }
}

let counter = 1;

function addSubscription(
  db: Db,
  userId: string,
  options: { expiresAt?: number; vapidKey?: string; language?: "nb" | "en" } = {},
): string {
  const sessionId = randomUUID();
  db.insert(schema.session)
    .values({
      id: sessionId,
      userId,
      token: randomUUID(),
      expiresAt: new Date(options.expiresAt ?? t0 + 90 * 24 * 60 * minute),
      updatedAt: new Date(t0),
      confirmedAt: new Date(t0),
    })
    .run();
  const id = randomUUID();
  db.insert(schema.pushSubscription)
    .values({
      id,
      userId,
      sessionId,
      endpoint: `https://push.example/${counter++}`,
      p256dh: "key",
      auth: "auth",
      language: options.language ?? "en",
      vapidKey: options.vapidKey ?? vapidKey,
      createdAt: t0,
      updatedAt: t0,
    })
    .run();
  return id;
}

function setup(options: { gateOpen?: boolean } = {}) {
  const { db } = temporaryDatabase();
  const kari = addUser(db);
  const ola = addUser(db);
  const listId = addList(db, { owner: kari, name: "Home" });
  addMember(db, { listId, userId: ola, role: "editor" });
  const taskId = addTask(db, { listId, createdBy: kari, title: "Call the dentist" });
  let now = t0;
  let open = options.gateOpen ?? true;
  const push = new FakePush();
  const hub = { notifyUser: vi.fn() };
  const lines: string[] = [];
  const sender = new ReminderSender({
    db,
    gate: new WriteGate(() => open),
    push: push as unknown as PushSender,
    hub: hub as never,
    logger: createLogger("info", { write: (line: string) => lines.push(line) }),
    now: () => now,
  });
  const remind = (userId: string, id: string, remindAt: number) =>
    db
      .insert(schema.reminder)
      .values({ userId, taskId: id, remindAt, updatedAt: t0, version: counter++ })
      .onConflictDoUpdate({
        target: [schema.reminder.userId, schema.reminder.taskId],
        set: { remindAt, outcome: null, outcomeAt: null, claimedAt: null, deletedAt: null },
      })
      .run();
  const reminderOf = (userId: string, id = taskId) =>
    db
      .select()
      .from(schema.reminder)
      .where(and(eq(schema.reminder.userId, userId), eq(schema.reminder.taskId, id)))
      .get()!;
  return {
    db,
    kari,
    ola,
    listId,
    taskId,
    push,
    hub,
    lines,
    sender,
    remind,
    reminderOf,
    setNow: (value: number) => (now = value),
    setOpen: (value: boolean) => (open = value),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the reminder sender and a blocked user (feature 7 research R5)", () => {
  it("settles a due reminder of a blocked user as skipped, and sends no request", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0);
    s.db
      .update(schema.user)
      .set({ blockedAt: new Date(t0) })
      .where(eq(schema.user.id, s.kari))
      .run();
    await s.sender.run();
    expect(s.push.sent).toEqual([]);
    expect(s.reminderOf(s.kari).outcome).toBe("skipped");

    // Unblocked: the settled reminder is not sent, and a later one is.
    s.db.update(schema.user).set({ blockedAt: null }).where(eq(schema.user.id, s.kari)).run();
    s.setNow(t0 + 5 * minute);
    await s.sender.run();
    expect(s.push.sent).toEqual([]);
    s.remind(s.kari, s.taskId, t0 + 6 * minute);
    s.setNow(t0 + 6 * minute);
    await s.sender.run();
    expect(s.push.sent).toHaveLength(1);
    expect(s.reminderOf(s.kari).outcome).toBe("sent");
  });
});

describe("the reminder sender (feature 6 research R6)", () => {
  it("does nothing while this instance may not write", async () => {
    const s = setup({ gateOpen: false });
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0);
    expect(await s.sender.run()).toBeNull();
    expect(s.push.sent).toEqual([]);
    expect(s.reminderOf(s.kari)).toMatchObject({ outcome: null, claimedAt: null });
  });

  it("claims a due reminder, sends it to its owner's live devices, and settles it as sent", async () => {
    const s = setup();
    const phone = addSubscription(s.db, s.kari, { language: "nb" });
    const laptop = addSubscription(s.db, s.kari);
    addSubscription(s.db, s.ola);
    s.remind(s.kari, s.taskId, t0 - 1000);
    s.setNow(t0 + 1000);
    const summary = await s.sender.run();

    expect(s.push.sent.map((m) => m.target.id).sort()).toEqual([phone, laptop].sort());
    expect(s.push.sent[0]!.payload).toMatchObject({
      kind: "reminder",
      title: "Call the dentist",
      body: "Home",
      url: `/lists/${s.listId}/tasks/${s.taskId}`,
    });
    expect(s.push.sent.every((m) => m.urgency === "high")).toBe(true);
    expect(s.reminderOf(s.kari)).toMatchObject({
      outcome: "sent",
      outcomeAt: t0 + 1000,
      claimedAt: t0 + 1000,
    });
    expect(summary).toMatchObject({ due: 1, sent: 1, devices: 2, accepted: 2 });
    // Told once per user, for the version of the settled row.
    expect(s.hub.notifyUser).toHaveBeenCalledWith(s.kari, s.reminderOf(s.kari).version);
    expect(s.hub.notifyUser.mock.calls.every(([user]) => user === s.kari)).toBe(true);
  });

  it("does not send a reminder before its time", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0 + minute);
    await s.sender.run();
    expect(s.push.sent).toEqual([]);
    expect(s.reminderOf(s.kari).outcome).toBeNull();
  });

  it("sends a reminder 59 minutes late with a short lifetime, and misses one 61 minutes late (FR-019)", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    const late = addTask(s.db, { listId: s.listId, createdBy: s.kari });
    s.remind(s.kari, s.taskId, t0 - 59 * minute);
    s.remind(s.kari, late, t0 - 61 * minute);
    await s.sender.run();
    expect(s.push.sent).toHaveLength(1);
    expect(s.push.sent[0]!.ttl).toBe(60);
    expect(s.reminderOf(s.kari).outcome).toBe("sent");
    expect(s.reminderOf(s.kari, late)).toMatchObject({ outcome: "missed", claimedAt: null });
  });

  it("settles a claim older than 10 minutes as sent, and never sends it", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0 - 20 * minute);
    s.db
      .update(schema.reminder)
      .set({ claimedAt: t0 - staleClaimMs - 1 })
      .run();
    const summary = await s.sender.run();
    expect(s.push.sent).toEqual([]);
    expect(s.reminderOf(s.kari)).toMatchObject({ outcome: "sent", outcomeAt: t0 });
    expect(summary).toMatchObject({ stale: 1, due: 0 });
  });

  it("keeps a reminder set again while it was being sent waiting for its new time", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0);
    s.push.during = () => s.remind(s.kari, s.taskId, t0 + 30 * minute);
    await s.sender.run();
    expect(s.push.sent).toHaveLength(1);
    expect(s.reminderOf(s.kari)).toMatchObject({
      remindAt: t0 + 30 * minute,
      outcome: null,
      claimedAt: null,
    });
  });

  it("sends to no device whose session expired or whose key is old", async () => {
    const s = setup();
    addSubscription(s.db, s.kari, { expiresAt: t0 - 1 });
    addSubscription(s.db, s.kari, { vapidKey: "another-key-0001" });
    s.remind(s.kari, s.taskId, t0);
    await s.sender.run();
    expect(s.push.sent).toEqual([]);
    expect(s.reminderOf(s.kari).outcome).toBe("sent");
  });

  it("deletes the devices a push service called gone", async () => {
    const s = setup();
    const gone = addSubscription(s.db, s.kari);
    const kept = addSubscription(s.db, s.kari);
    s.push.answer = (m) => (m.target.id === gone ? "gone" : "failed");
    s.remind(s.kari, s.taskId, t0);
    const summary = await s.sender.run();
    const left = s.db
      .select({ id: schema.pushSubscription.id })
      .from(schema.pushSubscription)
      .all();
    expect(left).toEqual([{ id: kept }]);
    expect(summary).toMatchObject({ gone: 1, failed: 1, sent: 1 });
  });

  it("logs counts only: no task, title, list, time or device", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0 - 90_000);
    await s.sender.run();
    expect(s.lines).toHaveLength(1);
    const line = JSON.parse(s.lines[0]!) as Record<string, unknown>;
    expect(line).toMatchObject({ msg: "reminders", due: 1, sent: 1, maxLateSeconds: 90 });
    const text = s.lines[0]!;
    for (const secret of [s.taskId, s.kari, s.listId, "Call the dentist", "Home", "push.example"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("logs nothing for a run with nothing due", async () => {
    const s = setup();
    await s.sender.run();
    expect(s.lines).toEqual([]);
  });
});

describe("the reminder sender's checks at the time (feature 6 FR-016)", () => {
  it.each([
    [
      "the task is completed",
      (s: ReturnType<typeof setup>) => s.db.update(schema.task).set({ completedAt: 5 }).run(),
    ],
    [
      "the task is deleted",
      (s: ReturnType<typeof setup>) => s.db.update(schema.task).set({ deletedAt: 5 }).run(),
    ],
    [
      "the list is deleted",
      (s: ReturnType<typeof setup>) => s.db.update(schema.list).set({ deletedAt: 5 }).run(),
    ],
    [
      "the user is no longer a member",
      (s: ReturnType<typeof setup>) =>
        s.db
          .update(schema.membership)
          .set({ deletedAt: 5 })
          .where(eq(schema.membership.userId, s.ola))
          .run(),
    ],
  ])("settles as skipped, sending nothing, when %s", async (_, change) => {
    const s = setup();
    addSubscription(s.db, s.ola);
    s.remind(s.ola, s.taskId, t0);
    change(s);
    await s.sender.run();
    expect(s.push.sent).toEqual([]);
    expect(s.reminderOf(s.ola)).toMatchObject({ outcome: "skipped", outcomeAt: t0 });
  });

  it("sends a task completed and marked incomplete again before the time", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0 + minute);
    s.db.update(schema.task).set({ completedAt: t0 }).run();
    s.db.update(schema.task).set({ completedAt: null }).run();
    s.setNow(t0 + minute + 1000);
    await s.sender.run();
    expect(s.push.sent).toHaveLength(1);
    expect(s.reminderOf(s.kari).outcome).toBe("sent");
  });

  it("does not send a reminder whose time passed while its task was completed", async () => {
    const s = setup();
    addSubscription(s.db, s.kari);
    s.remind(s.kari, s.taskId, t0);
    s.db
      .update(schema.task)
      .set({ completedAt: t0 - minute })
      .run();
    await s.sender.run();
    s.db.update(schema.task).set({ completedAt: null }).run();
    s.setNow(t0 + 2 * minute);
    await s.sender.run();
    expect(s.push.sent).toEqual([]);
    expect(s.reminderOf(s.kari).outcome).toBe("skipped");
  });
});

describe("the reminder sender's timer (ADR-026)", () => {
  it("runs one second after each whole minute", () => {
    expect(nextRunAt(t0)).toBe(t0 + 1000);
    expect(nextRunAt(t0 + 1000)).toBe(t0 + minute + 1000);
    expect(nextRunAt(t0 + 30_000)).toBe(t0 + minute + 1000);
    expect(nextRunAt(t0 + 999)).toBe(t0 + 1000);
  });

  it("gives what is left of the hour as lifetime, at least a minute", () => {
    expect(reminderTtlSeconds(t0, t0)).toBe(3600);
    expect(reminderTtlSeconds(t0, t0 + 10 * minute)).toBe(3000);
    expect(reminderTtlSeconds(t0, t0 + maxLatenessMs - 30_000)).toBe(60);
  });

  it("fires at the minute, and never starts a run while one is going", async () => {
    vi.useFakeTimers({ now: t0 + 30_000 });
    const s = setup();
    let release: () => void = () => undefined;
    let runs = 0;
    const run = vi.spyOn(s.sender, "run").mockImplementation(() => {
      runs++;
      return new Promise((resolve) => (release = () => resolve(null)));
    });
    s.sender.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runs).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(runs).toBe(1);
    // The run takes three minutes: no other run starts meanwhile.
    await vi.advanceTimersByTimeAsync(3 * minute);
    expect(runs).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(minute);
    expect(runs).toBe(2);
    release();
    await s.sender.stop();
    run.mockRestore();
  });
});
