import type { PullResponse, PushResult, SyncChange } from "@muni/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setUnauthorizedHandler } from "../src/api";
import { todayIso } from "../src/lists/dates";
import {
  addToMyDay,
  createList,
  createTask,
  removeFromMyDay,
  removeReminder,
  setReminder,
  updateTask,
} from "../src/store/changes";
import { db, getMeta } from "../src/store/db";
import { storeMessages, type StoreMessage } from "../src/store/events";
import { getSyncState, idle, retryDelay, startSync, stopSync, syncNow } from "../src/store/sync";
import { syncStatusOf } from "../src/store/sync-status";
import { emptyPage, outbox, ownedBy, serverTask } from "./store-support";
import { mockApi, type Call } from "./support";

/** A fake sync server: applies nothing, answers each change with `answer`, and serves `pages`. */
function fakeServer(
  options: {
    answer?: (change: SyncChange) => Omit<PushResult, "id"> | "offline";
    pages?: PullResponse[];
    push?: () => Response | "offline" | undefined;
  } = {},
) {
  const pushed: SyncChange[][] = [];
  let pageIndex = 0;
  const calls = mockApi({
    "POST /api/sync/push": (call: Call) => {
      const special = options.push?.();
      if (special) return special;
      const changes = (call.body as { changes: SyncChange[] }).changes;
      pushed.push(changes);
      const results = [];
      for (const change of changes) {
        const answer = options.answer?.(change) ?? { outcome: "applied" as const };
        if (answer === "offline") return "offline";
        results.push({ id: change.id, ...answer });
      }
      return Response.json({ results });
    },
    "GET /api/sync/pull": () => {
      const pages = options.pages ?? [emptyPage({ version: 7 })];
      const page = pages[Math.min(pageIndex, pages.length - 1)]!;
      pageIndex++;
      return Response.json(page);
    },
  });
  return { calls, pushed };
}

function messages(): StoreMessage[] {
  const seen: StoreMessage[] = [];
  storeMessages.subscribe((message) => seen.push(message));
  return seen;
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.useRealTimers();
});

describe("the sync engine (research R11, contracts/sync-api.md)", () => {
  it("pushes the outbox in order, removes answered entries, then pulls and stores the version", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    await createTask(listId, "Milk");
    const server = fakeServer();
    startSync();
    await idle();
    expect(server.pushed).toHaveLength(1);
    expect(server.pushed[0]!.map((c) => c.type)).toEqual(["list.create", "task.create"]);
    expect(await db.outbox.count()).toBe(0);
    expect(await getMeta("version")).toBe(7);
    expect(await getMeta("lastSyncedAt")).toEqual(expect.any(Number));
  });

  it("sends at most 100 changes per push", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    for (let i = 0; i < 120; i++) await updateTask(taskId, { title: `Milk ${i}` });
    const server = fakeServer();
    startSync();
    await idle();
    expect(server.pushed.map((batch) => batch.length)).toEqual([100, 22]);
    expect(await db.outbox.count()).toBe(0);
  });

  it("pulls until hasMore is false", async () => {
    await ownedBy();
    const server = fakeServer({
      pages: [emptyPage({ version: 3, hasMore: true }), emptyPage({ version: 9 })],
    });
    startSync();
    await idle();
    const pulls = server.calls.filter((c) => c.path.startsWith("/api/sync/pull"));
    expect(pulls.map((c) => c.path)).toEqual(["/api/sync/pull?since=0", "/api/sync/pull?since=3"]);
    expect(await getMeta("version")).toBe(9);
  });

  it("keeps the outbox offline, and retries after 2, 4, 8 … seconds, at most 60", async () => {
    expect([1, 2, 3, 6, 7].map(retryDelay)).toEqual([2000, 4000, 8000, 60000, 60000]);
    await ownedBy();
    await createList("L");
    let online = false;
    mockApi({
      "POST /api/sync/push": (call) =>
        online
          ? Response.json({
              results: (call.body as { changes: SyncChange[] }).changes.map((c) => ({
                id: c.id,
                outcome: "applied",
              })),
            })
          : "offline",
      "GET /api/sync/pull": () => Response.json(emptyPage()),
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    startSync();
    await idle();
    expect(getSyncState().failing).toBe(true);
    expect(await db.outbox.count()).toBe(1);
    online = true;
    await vi.advanceTimersByTimeAsync(2000);
    await idle();
    expect(await db.outbox.count()).toBe(0);
    expect(getSyncState().failing).toBe(false);
  });

  it("counts 503 as offline, and keeps the batch", async () => {
    await ownedBy();
    await createList("L");
    fakeServer({ push: () => Response.json({ error: "unavailable" }, { status: 503 }) });
    startSync();
    await idle();
    expect(await db.outbox.count()).toBe(1);
    expect(getSyncState().failing).toBe(true);
  });

  it("on 401: stops, keeps the outbox, and calls the unauthorized handler (research R12)", async () => {
    await ownedBy();
    await createList("L");
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fakeServer({ push: () => Response.json({ error: "not_signed_in" }, { status: 401 }) });
    startSync();
    await idle();
    expect(handler).toHaveBeenCalled();
    expect(await db.outbox.count()).toBe(1);
    expect(getSyncState().failing).toBe(false);
  });

  it("sends a batch again after a lost answer, with the same change IDs (FR-030)", async () => {
    await ownedBy();
    await createList("L");
    let lose = true;
    const server = fakeServer({
      answer: () => {
        if (lose) {
          lose = false;
          return "offline";
        }
        return { outcome: "applied" };
      },
    });
    startSync();
    await idle();
    expect(await db.outbox.count()).toBe(1);
    await syncNow();
    expect(server.pushed).toHaveLength(2);
    expect(server.pushed[1]![0]!.id).toBe(server.pushed[0]![0]!.id);
    expect(await db.outbox.count()).toBe(0);
  });

  it.each(["forbidden", "not_found", "list_deleted", "task_deleted", "invalid"] as const)(
    "on a %s rejection: drops the change and names the task in a message",
    async (reason) => {
      await ownedBy();
      const listId = await createList("L");
      const taskId = await createTask(listId, "Milk");
      await db.outbox.clear();
      await updateTask(taskId, { title: "Oat milk" });
      const seen = messages();
      fakeServer({
        answer: (change) =>
          change.type === "task.update" ? { outcome: "rejected", reason } : { outcome: "applied" },
      });
      startSync();
      await idle();
      expect(seen).toEqual([{ kind: "rejected", reason, name: "Oat milk" }]);
      expect(await db.outbox.count()).toBe(0);
      // No current row: the device removes the task (rule 5).
      expect(await db.tasks.get(taskId)).toBeUndefined();
    },
  );

  it("stores the server's row from a rejection, with later waiting changes on top", async () => {
    await ownedBy();
    const listId = await createList("L");
    const taskId = await createTask(listId, "Milk");
    await db.outbox.clear();
    await updateTask(taskId, { title: "Oat milk" });
    await updateTask(taskId, { important: true });
    const seen = messages();
    let first = true;
    fakeServer({
      answer: (change) => {
        if (change.type === "task.update" && first) {
          first = false;
          return {
            outcome: "rejected",
            reason: "invalid",
            current: { kind: "task", row: serverTask({ id: taskId, listId, title: "Milk" }) },
          };
        }
        return { outcome: "applied" };
      },
    });
    startSync();
    await idle();
    expect(seen).toHaveLength(1);
    expect(await db.tasks.get(taskId)).toMatchObject({ title: "Milk", important: true });
  });

  it("removes the list when a task change is rejected because the list was deleted", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    await db.outbox.clear();
    await updateTask(taskId, { title: "Oat milk" });
    const seen = messages();
    const list = (await db.lists.get(listId))!;
    fakeServer({
      answer: () => ({
        outcome: "rejected",
        reason: "list_deleted",
        current: { kind: "list", row: { ...list, deletedAt: 5 } },
      }),
    });
    startSync();
    await idle();
    expect(seen[0]).toMatchObject({ reason: "list_deleted", name: "Oat milk" });
    expect(await db.lists.get(listId)).toBeUndefined();
    expect(await db.tasks.count()).toBe(0);
  });

  it("sends 500 ms after the last local change", async () => {
    await ownedBy();
    const server = fakeServer();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    startSync();
    await idle();
    await createList("A");
    await createList("B");
    expect(server.pushed).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(500);
    await idle();
    expect(server.pushed).toHaveLength(1);
    expect(server.pushed[0]).toHaveLength(2);
    stopSync();
  });

  it("does nothing once stopped", async () => {
    await ownedBy();
    await createList("L");
    const server = fakeServer();
    await syncNow();
    expect(server.pushed).toHaveLength(0);
    expect(await outbox()).toHaveLength(1);
  });

  it.each([
    [
      "the app comes to the foreground",
      () => document.dispatchEvent(new Event("visibilitychange")),
    ],
    ["the network comes back", () => window.dispatchEvent(new Event("online"))],
  ])("syncs when %s", async (_, trigger) => {
    await ownedBy();
    const server = fakeServer();
    startSync();
    await idle();
    const pulls = () => server.calls.filter((c) => c.path.startsWith("/api/sync/pull")).length;
    const before = pulls();
    trigger();
    await vi.waitFor(() => expect(pulls()).toBeGreaterThan(before));
    await idle();
  });

  it("removes a list deleted elsewhere, and its tasks, when a pull brings it", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    await createTask(listId, "Milk");
    const list = (await db.lists.get(listId))!;
    fakeServer({
      pages: [emptyPage({ version: 9, lists: [{ ...list, deletedAt: 5, updatedAt: 5 }] })],
    });
    startSync();
    await idle();
    expect(await db.lists.get(listId)).toBeUndefined();
    expect(await db.tasks.where("listId").equals(listId).count()).toBe(0);
  });

  it("does not keep a task from a pull that was completed more than 30 days ago", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const day = 24 * 60 * 60 * 1000;
    fakeServer({
      pages: [
        emptyPage({
          version: 9,
          tasks: [
            serverTask({
              id: crypto.randomUUID(),
              listId,
              title: "Old",
              completedAt: Date.now() - 31 * day,
              completedBy: "u",
            }),
            serverTask({
              id: crypto.randomUUID(),
              listId,
              title: "Recent",
              completedAt: Date.now() - 29 * day,
              completedBy: "u",
            }),
          ],
        }),
      ],
    });
    startSync();
    await idle();
    expect((await db.tasks.toArray()).map((task) => task.title)).toEqual(["Recent"]);
  });

  describe("losing access to a list (feature 4 rule 10)", () => {
    const ola = "33333333-3333-4333-8333-333333333333";

    /** A list the user is an editor of, with a waiting change to its task. */
    async function removedWithWaitingChange() {
      await ownedBy();
      const listId = await createList("Groceries");
      const taskId = await createTask(listId, "Milk");
      await db.outbox.clear();
      await updateTask(taskId, { title: "Oat milk" });
      const me = (await db.memberships.where("listId").equals(listId).first())!;
      return { listId, taskId, me };
    }

    it("shows one message, folding forbidden rejections for the list into it", async () => {
      const { listId, me } = await removedWithWaitingChange();
      const seen = messages();
      fakeServer({
        answer: () => ({ outcome: "rejected", reason: "forbidden" }),
        pages: [
          emptyPage({
            memberships: [{ ...me, role: "editor", deletedAt: 5, removedBy: ola }],
            version: 9,
          }),
        ],
      });
      startSync();
      await idle();
      expect(seen).toEqual([{ kind: "noAccess", name: "Groceries" }]);
      expect(await db.lists.get(listId)).toBeUndefined();
      expect(await db.outbox.count()).toBe(0);
    });

    it("shows no message when the user left", async () => {
      const { me } = await removedWithWaitingChange();
      await db.outbox.clear();
      const seen = messages();
      fakeServer({
        pages: [
          emptyPage({
            memberships: [{ ...me, role: "editor", deletedAt: 5, removedBy: null }],
            version: 9,
          }),
        ],
      });
      startSync();
      await idle();
      expect(seen).toEqual([]);
    });

    it("still says forbidden for a list the user keeps", async () => {
      await removedWithWaitingChange();
      const seen = messages();
      fakeServer({ answer: () => ({ outcome: "rejected", reason: "forbidden" }) });
      startSync();
      await idle();
      expect(seen).toEqual([{ kind: "rejected", reason: "forbidden", name: "Oat milk" }]);
    });
  });
});

describe("My Day in the sync engine (feature 5 US4)", () => {
  it("counts waiting My Day changes among the changes waiting (FR-026)", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    await addToMyDay(taskId);
    await removeFromMyDay(taskId);
    expect(syncStatusOf(true, await db.outbox.count())).toEqual({ kind: "offline", count: 4 });
  });

  it("stores another device's entry from the pull a live event starts", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    // Today's date: the pull drops entries from before yesterday.
    const row = { taskId, date: todayIso(), addedAt: 5, updatedAt: 5, deletedAt: null };
    fakeServer({ pages: [emptyPage({ myDay: [row], version: 9 })] });
    startSync();
    await idle();
    await syncNow();
    expect(await db.myDay.get(taskId)).toEqual(row);
  });

  it.each(["forbidden", "task_deleted", "list_deleted"] as const)(
    "removes the entry without a message when the add is rejected as %s (rule 13)",
    async (reason) => {
      await ownedBy();
      const listId = await createList("Groceries");
      const taskId = await createTask(listId, "Milk");
      await addToMyDay(taskId);
      const seen = messages();
      fakeServer({
        answer: (change) =>
          change.type === "myDay.add" ? { outcome: "rejected", reason } : { outcome: "applied" },
      });
      startSync();
      await idle();
      expect(await db.myDay.get(taskId)).toBeUndefined();
      expect(seen).toEqual([]);
    },
  );

  it("says so with the task's title for another rejection", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    await addToMyDay(taskId);
    const seen = messages();
    fakeServer({
      answer: (change) =>
        change.type === "myDay.add"
          ? { outcome: "rejected", reason: "not_found" }
          : { outcome: "applied" },
    });
    startSync();
    await idle();
    expect(seen).toEqual([{ kind: "rejected", reason: "not_found", name: "Milk" }]);
  });
});

describe("reminders in the sync engine (feature 6 US4)", () => {
  const hour = 60 * 60 * 1000;

  it("counts waiting reminder changes among the changes waiting (FR-029)", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    await setReminder(taskId, Date.now() + hour);
    await removeReminder(taskId);
    expect(syncStatusOf(true, await db.outbox.count())).toEqual({ kind: "offline", count: 4 });
  });

  it("stores another device's reminder from the pull", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    const row = {
      taskId,
      remindAt: Date.now() + hour,
      outcome: null,
      outcomeAt: null,
      updatedAt: 5,
      deletedAt: null,
    };
    fakeServer({ pages: [emptyPage({ reminders: [row], version: 9 })] });
    startSync();
    await idle();
    await syncNow();
    expect(await db.reminders.get(taskId)).toEqual(row);
  });

  it.each(["forbidden", "task_deleted", "list_deleted"] as const)(
    "removes the reminder without a message when it is rejected as %s (rule 17)",
    async (reason) => {
      await ownedBy();
      const listId = await createList("Groceries");
      const taskId = await createTask(listId, "Milk");
      await setReminder(taskId, Date.now() + hour);
      const seen = messages();
      fakeServer({
        answer: (change) =>
          change.type === "reminder.set" ? { outcome: "rejected", reason } : { outcome: "applied" },
      });
      startSync();
      await idle();
      expect(await db.reminders.get(taskId)).toBeUndefined();
      expect(seen).toEqual([]);
    },
  );

  it("says so with the task's title for another rejection (rule 17)", async () => {
    await ownedBy();
    const listId = await createList("Groceries");
    const taskId = await createTask(listId, "Milk");
    await setReminder(taskId, Date.now() + hour);
    const seen = messages();
    fakeServer({
      answer: (change) =>
        change.type === "reminder.set"
          ? { outcome: "rejected", reason: "invalid" }
          : { outcome: "applied" },
    });
    startSync();
    await idle();
    expect(seen).toEqual([{ kind: "rejected", reason: "invalid", name: "Milk" }]);
  });
});
