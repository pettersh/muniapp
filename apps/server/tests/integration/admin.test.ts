import { randomUUID } from "node:crypto";
import { adminResponse, usageResponse } from "@muni/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { WriteGate } from "../../src/db/write-gate.js";
import {
  createTestApp,
  useFakeMicrosoft,
  type Browser,
  type TestApp,
} from "../support/fake-microsoft.js";
import { accept, createList, invite, per, sharingAllowlist, siri } from "../support/sharing.js";
import { admin, kari, newTask, ola, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

async function readUsers(browser: Browser) {
  const res = await browser.request("/api/admin");
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return adminResponse.parse(await res.json()).users;
}

/** Inserts a user row directly, as if signed in some time ago. */
function insertUser(
  t: TestApp,
  values: { name: string; email: string; createdAt?: number } & Partial<
    typeof schema.user.$inferInsert
  >,
) {
  const id = randomUUID();
  t.db
    .insert(schema.user)
    .values({
      id,
      registeredVia: "allowlist",
      ...values,
      createdAt: new Date(values.createdAt ?? Date.now()),
    })
    .run();
  return id;
}

describe("GET /api/admin: the users (feature 7 US1, US2)", () => {
  it("lists every user newest first, with the way in and the list counts", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    // Kari owns two lists and is an editor in a third one, owned by Ola.
    await createList(owner, "One");
    await createList(owner, "Two");
    const shared = await createList(editor, "Shared");
    const { token } = await invite(editor, shared);
    expect((await accept(owner, token)).status).toBe(200);

    const users = await readUsers(administrator);
    expect(users.map((u) => u.email)).toEqual([ola.email, kari.email, admin.email]);
    const byEmail = Object.fromEntries(users.map((u) => [u.email, u]));
    expect(byEmail[kari.email]).toMatchObject({
      name: kari.name,
      methods: ["microsoft"],
      listCount: 3,
      isAdmin: false,
      blockedAt: null,
      via: { kind: "allowlist" },
    });
    expect(byEmail[ola.email]).toMatchObject({ listCount: 1 });
    expect(byEmail[admin.email]).toMatchObject({ isAdmin: true, via: { kind: "admin" } });
    expect(byEmail[kari.email]!.lastActiveAt).toEqual(expect.any(Number));
  });

  it("does not count a deleted list, a left list or a removed membership, and leaves out a deleted account", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const deleted = await createList(owner, "Deleted");
    const left = await createList(editor, "Left");
    const removed = await createList(editor, "Removed");
    await createList(owner, "Kept");
    for (const listId of [left, removed]) {
      const { token } = await invite(editor, listId);
      expect((await accept(owner, token)).status).toBe(200);
    }
    t.db
      .update(schema.list)
      .set({ deletedAt: Date.now() })
      .where(eq(schema.list.id, deleted))
      .run();
    const kariId = userId(t, kari.email);
    for (const listId of [left, removed]) {
      t.db
        .update(schema.membership)
        .set({ deletedAt: Date.now() })
        .where(eq(schema.membership.listId, listId))
        .run();
    }
    insertUser(t, { name: "Gone", email: "gone@example.com", deletedAt: new Date() });

    const users = await readUsers(administrator);
    expect(users.find((u) => u.id === kariId)!.listCount).toBe(1);
    expect(users.map((u) => u.name)).not.toContain("Gone");
  });

  it("has null last active for a user never seen", async () => {
    const t = createTestApp(fake());
    const administrator = await signedIn(t, admin);
    insertUser(t, { name: "Quiet", email: "quiet@example.com" });
    const users = await readUsers(administrator);
    expect(users.find((u) => u.email === "quiet@example.com")!.lastActiveAt).toBeNull();
  });

  it("answers the way in: admin, allowlist, invitation with the current inviter name, and a deleted inviter", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const inviter = await signedIn(t, kari);
    const inviterId = userId(t, kari.email);
    const invited = insertUser(t, {
      name: "Invited",
      email: "invited@example.com",
      registeredVia: "invitation",
      invitedBy: inviterId,
    });
    const orphan = insertUser(t, {
      name: "Orphan",
      email: "orphan@example.com",
      registeredVia: "invitation",
      invitedBy: null,
    });
    void inviter;

    let users = await readUsers(administrator);
    expect(users.find((u) => u.id === invited)!.via).toEqual({
      kind: "invitation",
      inviterName: kari.name,
    });
    expect(users.find((u) => u.id === orphan)!.via).toEqual({
      kind: "invitation",
      inviterName: null,
    });

    t.db
      .update(schema.user)
      .set({ name: "Kari Renamed" })
      .where(eq(schema.user.id, inviterId))
      .run();
    users = await readUsers(administrator);
    expect(users.find((u) => u.id === invited)!.via).toEqual({
      kind: "invitation",
      inviterName: "Kari Renamed",
    });

    t.db
      .update(schema.user)
      .set({ deletedAt: new Date(), name: "Deleted user" })
      .where(eq(schema.user.id, inviterId))
      .run();
    users = await readUsers(administrator);
    expect(users.find((u) => u.id === invited)!.via).toEqual({
      kind: "invitation",
      inviterName: null,
    });
  });

  it("answers 100 users in under 50 KB and 200 ms", async () => {
    const t = createTestApp(fake());
    const administrator = await signedIn(t, admin);
    const list = randomUUID();
    t.db
      .insert(schema.list)
      .values({ id: list, name: "L", color: "blue", createdAt: 0, updatedAt: 0, version: 1 })
      .run();
    for (let i = 0; i < 100; i++) {
      const id = insertUser(t, { name: `User number ${i}`, email: `user${i}@example.com` });
      for (let j = 0; j < 3; j++) {
        const own = randomUUID();
        t.db
          .insert(schema.list)
          .values({ id: own, name: "L", color: "blue", createdAt: 0, updatedAt: 0, version: 1 })
          .run();
        t.db
          .insert(schema.membership)
          .values({ listId: own, userId: id, role: "owner", addedAt: 0, updatedAt: 0, version: 1 })
          .run();
      }
    }
    const started = performance.now();
    const res = await administrator.request("/api/admin");
    const elapsed = performance.now() - started;
    const text = await res.text();
    expect(adminResponse.parse(JSON.parse(text)).users).toHaveLength(101);
    expect(text.length).toBeLessThan(50_000);
    expect(elapsed).toBeLessThan(200);
  });

  it("answers 403 to a user and 401 without a session", async () => {
    const t = createTestApp(fake());
    const user = await signedIn(t, kari);
    expect((await user.request("/api/admin")).status).toBe(403);
    expect((await t.browser().request("/api/admin")).status).toBe(401);
  });
});

describe("what the admin answers hold (feature 7 FR-017, SC-004)", () => {
  it("holds no list or task name, no list ID and no pair of members", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const other = await signedIn(t, per);
    void other;
    const listName = "Zebra-list-name-7391";
    const taskTitle = "Walrus-task-title-5512";
    const listId = await createList(owner, listName);
    await push(owner, [newTask(listId, taskTitle)]);
    const { token } = await invite(owner, listId);
    expect((await accept(editor, token)).status).toBe(200);
    const kariId = userId(t, kari.email);

    const texts = [
      await (await administrator.request("/api/admin")).text(),
      await (await administrator.request("/api/admin/usage")).text(),
      await (
        await administrator.request(`/api/admin/users/${kariId}/block`, { method: "PUT", json: {} })
      ).text(),
      await (
        await administrator.request(`/api/admin/users/${kariId}/block`, { method: "DELETE" })
      ).text(),
    ];
    for (const text of texts) {
      expect(text).not.toContain(listName);
      expect(text).not.toContain(taskTitle);
      expect(text).not.toContain(listId);
    }
    // No pair of users who share a list: the users answer holds no field that names another user
    // but the inviter's name, and there is none here.
    expect(texts[0]).not.toContain("members");
  });
});

describe("GET /api/admin/usage (feature 7 US5)", () => {
  it("matches the test data and parses with usageResponse", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    await signedIn(t, siri);
    const listId = await createList(owner, "Shared");
    const { token } = await invite(owner, listId);
    await accept(editor, token);
    const a = newTask(listId, "A");
    const b = newTask(listId, "B", "a1");
    await push(owner, [a, b]);
    await push(owner, [
      { type: "task.setCompleted", taskId: a.taskId, completed: true, completedAt: Date.now() },
    ]);

    const res = await administrator.request("/api/admin/usage?timeZone=Europe%2FOslo");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { stats } = usageResponse.parse(await res.json());
    expect(stats.users).toEqual({ total: 4, active: 4, blocked: 0 });
    expect(stats.activeUsers).toEqual({ day: 4, week: 4, month: 4 });
    expect(stats.lists).toBe(1);
    expect(stats.openTasks).toBe(1);
    expect(stats.completedTasks).toBe(1);
    expect(stats.completedPerDay.reduce((sum, day) => sum + day.count, 0)).toBe(1);
    expect(stats.features.sharing).toBe(2);
    expect(stats.completedPerDay).toHaveLength(7);
    expect(
      stats.devices.other + stats.devices.desktop + stats.devices.android + stats.devices.ios,
    ).toBe(4);
  });

  it("answers 400 for an unknown time zone, and treats no time zone as UTC", async () => {
    const t = createTestApp(fake());
    const administrator = await signedIn(t, admin);
    const bad = await administrator.request("/api/admin/usage?timeZone=Nowhere%2FElse");
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid" });
    const none = usageResponse.parse(
      await (await administrator.request("/api/admin/usage")).json(),
    );
    expect(none.stats.completedPerDay.at(-1)!.date).toBe(new Date().toISOString().slice(0, 10));
  });

  it("holds none of the names, addresses, list names or task titles", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const owner = await signedIn(t, kari);
    const listId = await createList(owner, "Hidden-list-name-1");
    await push(owner, [newTask(listId, "Hidden-task-title-2")]);
    const text = await (await administrator.request("/api/admin/usage")).text();
    for (const secret of [
      kari.name,
      kari.email,
      admin.email,
      "Hidden-list-name-1",
      "Hidden-task-title-2",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("holds the health figures, with no user or device ID, subscription or resource group (FR-027)", async () => {
    const budget =
      "/subscriptions/00000000-0000-4000-8000-000000000000/resourceGroups/rg-secret/providers/Microsoft.Consumption/budgets/budget-muni-prod";
    const t = createTestApp(fake(), {
      allowedEmails: sharingAllowlist,
      healthSources: {
        cost: () => ({
          state: "ok",
          spent: 4,
          forecast: null,
          budget: 100,
          currency: "NOK",
          readAt: 1,
        }),
      },
    });
    const administrator = await signedIn(t, admin);
    await signedIn(t, kari);
    const res = await administrator.request("/api/admin/usage");
    const text = await res.text();
    const { health } = usageResponse.parse(JSON.parse(text));
    expect(health.release).toBe("test");
    expect(health.cost.state).toBe("ok");
    expect(health.backup.state).toBe("off");
    for (const secret of [
      kari.name,
      kari.email,
      admin.email,
      userId(t, kari.email),
      budget,
      "rg-secret",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  });
});

describe("last active and the device platform (feature 7 R8, R10)", () => {
  it("writes last active when it is more than an hour old, and not within the hour", async () => {
    const t = createTestApp(fake());
    const user = await signedIn(t, kari);
    const id = userId(t, kari.email);
    const read = () =>
      t.db
        .select({ at: schema.user.lastActiveAt })
        .from(schema.user)
        .where(eq(schema.user.id, id))
        .get()!
        .at!.getTime();

    const recent = Date.now() - 30 * 60 * 1000;
    t.db
      .update(schema.user)
      .set({ lastActiveAt: new Date(recent) })
      .where(eq(schema.user.id, id))
      .run();
    await user.request("/api/me");
    expect(read()).toBe(recent);

    const old = Date.now() - 2 * 60 * 60 * 1000;
    t.db
      .update(schema.user)
      .set({ lastActiveAt: new Date(old) })
      .where(eq(schema.user.id, id))
      .run();
    await user.request("/api/me");
    expect(read()).toBeGreaterThan(Date.now() - 60_000);
  });

  it("still answers on an instance that cannot write", async () => {
    let open = true;
    const t = createTestApp(fake(), { gate: new WriteGate(() => open) });
    const user = await signedIn(t, kari);
    const id = userId(t, kari.email);
    t.db
      .update(schema.user)
      .set({ lastActiveAt: new Date(Date.now() - 5 * 60 * 60 * 1000) })
      .where(eq(schema.user.id, id))
      .run();
    open = false;
    const res = await user.request("/api/me");
    expect(res.status).toBe(200);
  });

  it("stores the platform and leaves the user agent empty", async () => {
    const t = createTestApp(fake());
    const browser = t.browser();
    const { microsoftUrl } = await browser.startSignIn();
    const callback = await browser.approveAtMicrosoft(microsoftUrl, kari);
    await browser.request(callback, {
      headers: { "user-agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120" },
    });
    const row = t.db.select().from(schema.session).get()!;
    expect(row.platform).toBe("android");
    expect(row.userAgent).toBeNull();
  });
});
