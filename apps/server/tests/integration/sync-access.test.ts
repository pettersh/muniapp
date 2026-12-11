import { randomUUID } from "node:crypto";
import type { SyncChangeType } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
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
        if (who === "non-member") expect(result).not.toHaveProperty("current");
        else expect(result).toHaveProperty("current.kind", "list");
      }
    });
  });

  it("covers every change type", () => {
    expect(Object.keys(table)).toHaveLength(10);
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
