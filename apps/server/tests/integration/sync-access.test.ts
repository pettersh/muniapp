import { randomUUID } from "node:crypto";
import { pushResponse, type SyncChangeType } from "@muni/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { actorNames, sharingActors, sharingAllowlist, type ActorName } from "../support/sharing.js";
import { addMember } from "../unit/fixtures.js";
import {
  admin,
  allowedEmails,
  kari,
  newTask,
  ola,
  pull,
  push,
  pushRaw,
  signedIn,
  userId,
  withIds,
  type NewChange,
} from "../support/sync.js";

const fake = useFakeMicrosoft();

type Expected = "applied" | "forbidden";

/**
 * The role table for every change type (contracts/access-layer.md "Tests", FR-039, SV-05):
 * [owner, editor, non-member]. The non-member is the administrator, who gets no list access.
 */
const table: Record<SyncChangeType, [Expected, Expected, Expected]> = {
  "list.create": ["applied", "applied", "applied"],
  "list.update": ["applied", "applied", "forbidden"],
  "list.delete": ["applied", "forbidden", "forbidden"],
  "list.setTaskSort": ["applied", "applied", "forbidden"],
  "task.create": ["applied", "applied", "forbidden"],
  "task.update": ["applied", "applied", "forbidden"],
  "task.setCompleted": ["applied", "applied", "forbidden"],
  "task.delete": ["applied", "applied", "forbidden"],
  "task.restore": ["applied", "applied", "forbidden"],
  "settings.update": ["applied", "applied", "applied"],
  // Feature 5: adding needs membership; removing touches only the actor's own row.
  "myDay.add": ["applied", "applied", "forbidden"],
  "myDay.remove": ["applied", "applied", "applied"],
  // Feature 6: the same rule for reminders.
  "reminder.set": ["applied", "applied", "forbidden"],
  "reminder.remove": ["applied", "applied", "applied"],
};

function changeOf(type: SyncChangeType, listId: string, taskId: string): NewChange {
  switch (type) {
    case "list.create":
      return { type, listId: randomUUID(), name: "Mine", color: "blue" };
    case "list.update":
      return { type, listId, name: "Renamed" };
    case "list.delete":
      return { type, listId };
    case "list.setTaskSort":
      return { type, listId, taskSort: "important" };
    case "task.create":
      return newTask(listId, "New");
    case "task.update":
      return { type, taskId, title: "Changed" };
    case "task.setCompleted":
      return { type, taskId, completed: true, completedAt: Date.now() };
    case "task.delete":
    case "task.restore":
      return { type, taskId };
    case "settings.update":
      return { type, confirmDelete: false };
    case "myDay.add":
      return { type, taskId, date: "2026-12-14" };
    case "myDay.remove":
      return { type, taskId };
    case "reminder.set":
      return { type, taskId, remindAt: Date.now() + 60_000 };
    case "reminder.remove":
      return { type, taskId };
  }
}

/** Kari owns a list with a task; Ola is an editor of it; the administrator is not a member. */
async function setup() {
  const t = createTestApp(fake(), { allowedEmails });
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const nonMember = await signedIn(t, admin);
  const listId = randomUUID();
  const task = newTask(listId, "Milk");
  await push(owner, [{ type: "list.create", listId, name: "Groceries", color: "blue" }, task]);
  addMember(t.db, { listId, userId: userId(t, ola.email), role: "editor" });
  return { t, owner, editor, nonMember, listId, taskId: task.taskId };
}

describe("every change type follows the role table (FR-039, SC-011)", () => {
  describe.each(Object.entries(table))("%s", (type, [owner, editor, nonMember]) => {
    it.each([
      ["owner", owner],
      ["editor", editor],
      ["non-member", nonMember],
    ] as const)("%s: %s", async (who, expected) => {
      const s = await setup();
      const browser = who === "owner" ? s.owner : who === "editor" ? s.editor : s.nonMember;
      if (type === "task.restore") {
        await push(s.owner, [{ type: "task.delete", taskId: s.taskId }]);
      }
      const [result] = await push(browser, [changeOf(type as SyncChangeType, s.listId, s.taskId)]);
      if (expected === "applied") {
        expect(result).toMatchObject({ outcome: "applied" });
      } else {
        expect(result).toMatchObject({ outcome: "rejected", reason: "forbidden" });
        // A member may see the list as it is; a non-member gets nothing (contracts/sync-api.md).
        if (who === "non-member" || type === "myDay.add" || type === "reminder.set") {
          expect(result).not.toHaveProperty("current");
        } else expect(result).toHaveProperty("current.kind", "list");
      }
    });
  });

  it("covers every change type", () => {
    expect(Object.keys(table)).toHaveLength(14);
  });
});

describe("pull isolation (contracts/access-layer.md)", () => {
  it("gives a user nothing from another user's lists, and the administrator nothing either", async () => {
    const t = createTestApp(fake(), { allowedEmails });
    const kariBrowser = await signedIn(t, kari);
    const olaBrowser = await signedIn(t, ola);
    const adminBrowser = await signedIn(t, admin);
    const listId = randomUUID();
    await push(kariBrowser, [
      { type: "list.create", listId, name: "Kari's", color: "blue" },
      newTask(listId, "Secret task"),
    ]);
    for (const browser of [olaBrowser, adminBrowser]) {
      const page = await pull(browser);
      expect(page.lists).toEqual([]);
      expect(page.tasks).toEqual([]);
      expect(page.memberships).toEqual([]);
      expect(page.completedCounts).toEqual({});
    }
    expect((await pull(kariBrowser)).tasks).toHaveLength(1);
  });

  it("refuses push and pull without a session", async () => {
    const t = createTestApp(fake(), { allowedEmails });
    const anonymous = t.browser();
    expect((await anonymous.request("/api/sync/pull?since=0")).status).toBe(401);
    expect(
      (
        await pushRaw(
          anonymous,
          withIds([{ type: "list.create", listId: randomUUID(), name: "x", color: "blue" }]),
        )
      ).status,
    ).toBe(401);
  });

  it("refuses a push from another origin with 403 invalid_origin", async () => {
    const t = createTestApp(fake(), { allowedEmails });
    const browser = await signedIn(t, kari);
    const res = await browser.request("/api/sync/push", {
      method: "POST",
      json: { changes: withIds([{ type: "settings.update", confirmDelete: false }]) },
      headers: { origin: "https://evil.example" },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "invalid_origin" });
  });
});

describe("My Day for every actor (feature 5 contracts/access-layer.md Tests)", () => {
  const expected: Record<ActorName, { add: string; remove: string }> = {
    owner: { add: "applied", remove: "applied" },
    editor: { add: "applied", remove: "applied" },
    nonMember: { add: "forbidden", remove: "applied" },
    removed: { add: "forbidden", remove: "applied" },
    administrator: { add: "forbidden", remove: "applied" },
    anonymous: { add: "401", remove: "401" },
  };

  it.each(actorNames)("%s", async (name) => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const actors = await sharingActors(t);
    const task = newTask(actors.listId, "Milk");
    await push(actors.owner, [task]);
    const browser = actors[name];
    const add = withIds([{ type: "myDay.add", taskId: task.taskId, date: "2026-12-14" }]);
    const remove = withIds([{ type: "myDay.remove", taskId: task.taskId }]);
    for (const [kind, changes] of [
      ["add", add],
      ["remove", remove],
    ] as const) {
      const res = await pushRaw(browser, changes);
      if (expected[name][kind] === "401") {
        expect(res.status).toBe(401);
        continue;
      }
      expect(res.status).toBe(200);
      const [result] = pushResponse.parse(await res.json()).results;
      if (expected[name][kind] === "applied") {
        expect(result).toEqual({ id: changes[0]!.id, outcome: "applied" });
      } else {
        expect(result).toEqual({ id: changes[0]!.id, outcome: "rejected", reason: "forbidden" });
      }
    }
    // Only ever the actor's own rows; another user's are never touched or sent.
    if (name !== "anonymous") {
      const own = t.db
        .select()
        .from(schema.myDayItem)
        .where(eq(schema.myDayItem.userId, actors.ids[name]))
        .all();
      expect(own.length).toBeLessThanOrEqual(1);
      const page = await pull(browser);
      expect(page.myDay).toEqual([]);
    } else {
      expect((await browser.request("/api/sync/pull?since=0")).status).toBe(401);
    }
    expect(
      t.db
        .select()
        .from(schema.myDayItem)
        .all()
        .every((row) => name !== "anonymous" && row.userId === actors.ids[name]),
    ).toBe(true);
  });

  it("refuses a user ID in a My Day change", async () => {
    const t = createTestApp(fake(), { allowedEmails });
    const browser = await signedIn(t, kari);
    const res = await pushRaw(browser, [
      {
        id: randomUUID(),
        type: "myDay.add",
        taskId: randomUUID(),
        date: "2026-12-14",
        userId: "x",
      },
    ] as never);
    expect(res.status).toBe(400);
  });
});

describe("reminders for every actor (feature 6 contracts/access-layer.md Tests)", () => {
  const expected: Record<ActorName, { set: string; remove: string }> = {
    owner: { set: "applied", remove: "applied" },
    editor: { set: "applied", remove: "applied" },
    nonMember: { set: "forbidden", remove: "applied" },
    removed: { set: "forbidden", remove: "applied" },
    administrator: { set: "forbidden", remove: "applied" },
    anonymous: { set: "401", remove: "401" },
  };

  it.each(actorNames)("%s", async (name) => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const actors = await sharingActors(t);
    const task = newTask(actors.listId, "Milk");
    await push(actors.owner, [task]);
    // Another user's reminder on the same task, which no actor may see or change.
    if (name !== "owner") {
      await push(actors.owner, [
        { type: "reminder.set", taskId: task.taskId, remindAt: Date.now() + 60_000 },
      ]);
    }
    const browser = actors[name];
    const set = withIds([
      { type: "reminder.set", taskId: task.taskId, remindAt: Date.now() + 120_000 },
    ]);
    const remove = withIds([{ type: "reminder.remove", taskId: task.taskId }]);
    for (const [kind, changes] of [
      ["set", set],
      ["remove", remove],
    ] as const) {
      const res = await pushRaw(browser, changes);
      if (expected[name][kind] === "401") {
        expect(res.status).toBe(401);
        continue;
      }
      expect(res.status).toBe(200);
      const [result] = pushResponse.parse(await res.json()).results;
      if (expected[name][kind] === "applied") {
        expect(result).toEqual({ id: changes[0]!.id, outcome: "applied" });
      } else {
        // No `current`: a non-member learns nothing about the task.
        expect(result).toEqual({ id: changes[0]!.id, outcome: "rejected", reason: "forbidden" });
      }
    }
    if (name === "anonymous") {
      expect((await browser.request("/api/sync/pull?since=0")).status).toBe(401);
    } else {
      // A first pull holds none of another user's reminders; the actor's own is removed.
      expect((await pull(browser)).reminders).toEqual([]);
    }
    // The owner's reminder is untouched by anyone else's removal.
    if (name !== "owner") {
      const owners = t.db
        .select()
        .from(schema.reminder)
        .where(eq(schema.reminder.userId, actors.ids.owner))
        .get();
      expect(owners).toMatchObject({ deletedAt: null });
    }
  });

  it("refuses a user ID in a reminder change", async () => {
    const t = createTestApp(fake(), { allowedEmails });
    const browser = await signedIn(t, kari);
    const res = await pushRaw(browser, [
      { id: randomUUID(), type: "reminder.set", taskId: randomUUID(), remindAt: 5, userId: "x" },
    ] as never);
    expect(res.status).toBe(400);
  });
});
