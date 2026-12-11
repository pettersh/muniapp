import { randomUUID } from "node:crypto";
import { completedPage, encodeCompletedCursor } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { addMember, addTask } from "../unit/fixtures.js";
import {
  admin,
  allowedEmails,
  kari,
  newTask,
  ola,
  push,
  signedIn,
  userId,
} from "../support/sync.js";

const fake = useFakeMicrosoft();
const day = 24 * 60 * 60 * 1000;

/** Kari's list with 5 tasks completed 31–35 days ago, one recent, one deleted, one open. */
async function setup() {
  const t = createTestApp(fake(), { allowedEmails });
  const owner = await signedIn(t, kari);
  const listId = randomUUID();
  await push(owner, [{ type: "list.create", listId, name: "Groceries", color: "blue" }]);
  const kariId = userId(t, kari.email);
  const now = Date.now();
  const old = [31, 32, 33, 34, 35].map((days) =>
    addTask(t.db, { listId, createdBy: kariId, completedAt: now - days * day }),
  );
  addTask(t.db, { listId, createdBy: kariId, completedAt: now - day });
  addTask(t.db, { listId, createdBy: kariId, completedAt: now - 40 * day, deletedAt: now });
  await push(owner, [newTask(listId, "Open")]);
  return { t, owner, listId, old };
}

describe("GET /api/lists/:listId/completed (contracts/sync-api.md, FR-010)", () => {
  it("pages tasks completed more than 30 days ago, newest first, with next", async () => {
    const { owner, listId, old } = await setup();
    const res = await owner.request(`/api/lists/${listId}/completed?limit=2`);
    expect(res.status).toBe(200);
    const first = completedPage.parse(await res.json());
    expect(first.tasks.map((t) => t.id)).toEqual(old.slice(0, 2));
    expect(first.next).toEqual(expect.any(String));
    const second = completedPage.parse(
      await (
        await owner.request(`/api/lists/${listId}/completed?limit=2&before=${first.next}`)
      ).json(),
    );
    const third = completedPage.parse(
      await (
        await owner.request(`/api/lists/${listId}/completed?limit=2&before=${second.next}`)
      ).json(),
    );
    expect([...second.tasks, ...third.tasks].map((t) => t.id)).toEqual(old.slice(2));
    expect(third.next).toBeUndefined();
  });

  it("starts before a cursor made by the app, and leaves deleted tasks out", async () => {
    const { owner, listId } = await setup();
    const cursor = encodeCompletedCursor(Date.now(), "~");
    const page = completedPage.parse(
      await (await owner.request(`/api/lists/${listId}/completed?before=${cursor}`)).json(),
    );
    // The recent one and the five old ones; never the deleted or the open task.
    expect(page.tasks).toHaveLength(6);
    expect(page.tasks.every((t) => t.deletedAt === null && t.completedAt !== null)).toBe(true);
  });

  it("allows an editor, and answers 403 for a non-member and for an unknown list", async () => {
    const { t, listId } = await setup();
    const editor = await signedIn(t, ola);
    expect((await editor.request(`/api/lists/${listId}/completed`)).status).toBe(403);
    addMember(t.db, { listId, userId: userId(t, ola.email), role: "editor" });
    expect((await editor.request(`/api/lists/${listId}/completed`)).status).toBe(200);
    const stranger = await signedIn(t, admin);
    const refused = await stranger.request(`/api/lists/${listId}/completed`);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "forbidden" });
    const owner = await signedIn(t, kari);
    expect((await owner.request(`/api/lists/${randomUUID()}/completed`)).status).toBe(403);
  });

  it("refuses a bad cursor and a bad limit", async () => {
    const { owner, listId } = await setup();
    expect((await owner.request(`/api/lists/${listId}/completed?before=zzz`)).status).toBe(400);
    expect((await owner.request(`/api/lists/${listId}/completed?limit=101`)).status).toBe(400);
  });
});
