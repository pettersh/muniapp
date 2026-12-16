import { describe, expect, it } from "vitest";
import {
  addAllowlistBody,
  adminResponse,
  usageResponse,
  signInErrorMessageKey,
  allowlistEmail,
  completedPage,
  completedQuery,
  decodeCompletedCursor,
  deleteAccountBody,
  encodeCompletedCursor,
  healthResponse,
  invitationLookupResponse,
  invitationTokenBody,
  liveEventData,
  pullResponse,
  pushPayload,
  pushRequest,
  pushStatus,
  pushSubscriptionBody,
  pushUnsubscribeBody,
  pushResponse,
  sessionStatusResponse,
  syncChange,
  syncChangeTypes,
  transferOwnershipBody,
  versionResponse,
  type SyncChange,
} from "../src/index.js";

describe("versionResponse", () => {
  it("accepts the example from the contract", () => {
    expect(versionResponse.safeParse({ version: "muniapp-2026-12-09_1432" }).success).toBe(true);
    expect(versionResponse.safeParse({ version: "dev" }).success).toBe(true);
  });

  it.each([{}, { version: "" }, { version: 1 }, null])("rejects %j", (value) => {
    expect(versionResponse.safeParse(value).success).toBe(false);
  });
});

describe("healthResponse", () => {
  const ok = {
    status: "ok",
    version: "muniapp-2026-12-09_1432",
    checks: { restored: true, writable: true, writerLease: true, replicating: true },
  };

  it("accepts the example from the contract", () => {
    expect(healthResponse.safeParse(ok).success).toBe(true);
  });

  it.each(["starting", "drained"])("accepts status %s", (status) => {
    expect(healthResponse.safeParse({ ...ok, status }).success).toBe(true);
  });

  it("rejects an unknown status", () => {
    expect(healthResponse.safeParse({ ...ok, status: "ready" }).success).toBe(false);
  });

  it("rejects a missing check", () => {
    const { replicating: _, ...checks } = ok.checks;
    expect(healthResponse.safeParse({ ...ok, checks }).success).toBe(false);
  });

  it("rejects a check that is not a boolean", () => {
    expect(
      healthResponse.safeParse({ ...ok, checks: { ...ok.checks, writable: "yes" } }).success,
    ).toBe(false);
  });

  it("rejects extra fields, so nothing leaks into the body", () => {
    expect(healthResponse.safeParse({ ...ok, error: "/data/muni.db" }).success).toBe(false);
  });
});

describe("sync schemas (contracts/sync-api.md)", () => {
  const id = () => crypto.randomUUID();
  const listId = id();
  const taskId = id();

  const examples: SyncChange[] = [
    { id: id(), type: "list.create", listId, name: "Groceries", color: "blue" },
    { id: id(), type: "list.update", listId, name: "Weekend" },
    { id: id(), type: "list.delete", listId },
    { id: id(), type: "list.setTaskSort", listId, taskSort: "alphabetical" },
    {
      id: id(),
      type: "task.create",
      taskId,
      listId,
      title: "Milk",
      sortKey: "a0",
      dueDate: null,
      important: false,
    },
    { id: id(), type: "task.update", taskId, dueDate: "2026-12-24" },
    { id: id(), type: "task.setCompleted", taskId, completed: true, completedAt: 1765450000000 },
    { id: id(), type: "task.setCompleted", taskId, completed: false },
    { id: id(), type: "task.delete", taskId },
    { id: id(), type: "task.restore", taskId },
    { id: id(), type: "settings.update", confirmDelete: false },
    { id: id(), type: "myDay.add", taskId, date: "2026-12-14" },
    { id: id(), type: "myDay.remove", taskId },
    { id: id(), type: "reminder.set", taskId, remindAt: 1765450000000 },
    { id: id(), type: "reminder.remove", taskId },
  ];

  it("accepts every change type", () => {
    expect(new Set(examples.map((c) => c.type))).toEqual(new Set(syncChangeTypes));
    for (const change of examples) {
      expect(syncChange.safeParse(change).success, change.type).toBe(true);
    }
    expect(pushRequest.safeParse({ changes: examples }).success).toBe(true);
  });

  it("normalizes names and titles", () => {
    const parsed = syncChange.parse({
      id: id(),
      type: "task.update",
      taskId,
      title: " Milk\nand bread ",
    });
    expect(parsed).toMatchObject({ title: "Milk and bread" });
  });

  it.each([
    ["an unknown type", { id: id(), type: "list.archive", listId }],
    ["an unknown field", { id: id(), type: "list.delete", listId, extra: 1 }],
    ["a name of 101 code points", { id: id(), type: "list.update", listId, name: "a".repeat(101) }],
    [
      "a title of 256 code points",
      { id: id(), type: "task.update", taskId, title: "a".repeat(256) },
    ],
    ["a task.update with no field", { id: id(), type: "task.update", taskId }],
    [
      "a completion without a time",
      { id: id(), type: "task.setCompleted", taskId, completed: true },
    ],
    [
      "a date that does not exist",
      { id: id(), type: "task.update", taskId, dueDate: "2026-02-30" },
    ],
    ["an unknown color", { id: id(), type: "list.create", listId, name: "x", color: "gold" }],
    ["an ID that is not a UUID", { id: "c1", type: "list.delete", listId }],
  ])("refuses %s", (_label, change) => {
    expect(syncChange.safeParse(change).success).toBe(false);
  });

  it("allows 1–100 changes in a push", () => {
    const many = Array.from({ length: 101 }, () => ({ ...examples[2]!, id: id() }));
    expect(pushRequest.safeParse({ changes: [] }).success).toBe(false);
    expect(pushRequest.safeParse({ changes: many.slice(0, 100) }).success).toBe(true);
    expect(pushRequest.safeParse({ changes: many }).success).toBe(false);
  });

  it("reads applied and rejected results", () => {
    const body = pushResponse.parse({
      results: [
        { id: "c1", outcome: "applied" },
        { id: "c2", outcome: "rejected", reason: "task_deleted" },
      ],
    });
    expect(body.results[1]).toMatchObject({ outcome: "rejected", reason: "task_deleted" });
    expect(
      pushResponse.safeParse({ results: [{ id: "c", outcome: "rejected", reason: "oops" }] })
        .success,
    ).toBe(false);
  });

  it("reads a pull page and a completed page", () => {
    const task = {
      id: taskId,
      listId,
      title: "Milk",
      dueDate: null,
      important: false,
      sortKey: "a0",
      completedAt: 1,
      completedBy: "u1",
      createdBy: "u1",
      createdAt: 0,
      updatedAt: 0,
      deletedAt: null,
    };
    expect(
      pullResponse.safeParse({
        lists: [],
        memberships: [],
        tasks: [task],
        completedCounts: { [listId]: 1 },
        settings: { confirmDelete: true },
        people: [],
        version: 3,
        hasMore: false,
      }).success,
    ).toBe(true);
    expect(completedPage.safeParse({ tasks: [task] }).success).toBe(true);
    expect(completedQuery.parse({})).toEqual({ limit: 50 });
    expect(completedQuery.safeParse({ limit: "101" }).success).toBe(false);
  });
});

describe("the completed cursor", () => {
  it("round-trips, and refuses garbage", () => {
    const cursor = encodeCompletedCursor(1765450000000, "t9");
    expect(cursor).not.toMatch(/[+/=]/);
    expect(decodeCompletedCursor(cursor)).toEqual({ completedAt: 1765450000000, id: "t9" });
    expect(decodeCompletedCursor("!!!")).toBeNull();
    expect(decodeCompletedCursor(encodeCompletedCursor(Number.NaN, "x"))).toBeNull();
  });
});

describe("feature 4 schemas", () => {
  const token = "A".repeat(42) + "_";

  it("takes a token of 43 base64url characters, and nothing else", () => {
    expect(invitationTokenBody.safeParse({ token }).success).toBe(true);
    expect(invitationTokenBody.safeParse({ token: "a-b_".repeat(10) + "xyz" }).success).toBe(true);
    for (const bad of [
      "A".repeat(42),
      "A".repeat(44),
      "A".repeat(42) + "=",
      "A".repeat(42) + "+",
    ]) {
      expect(invitationTokenBody.safeParse({ token: bad }).success).toBe(false);
    }
    expect(invitationTokenBody.safeParse({ token, extra: 1 }).success).toBe(false);
  });

  it("normalises an allowlist address, and refuses what is not one", () => {
    expect(addAllowlistBody.parse({ email: " Kari@Example.com " })).toEqual({
      email: "kari@example.com",
    });
    expect(allowlistEmail.safeParse("not an address").success).toBe(false);
    expect(allowlistEmail.safeParse("").success).toBe(false);
    const long = `${"a".repeat(255 - "@example.com".length)}@example.com`;
    expect(long).toHaveLength(255);
    expect(allowlistEmail.safeParse(long).success).toBe(false);
  });

  it("deletes an account only with confirm: true", () => {
    expect(deleteAccountBody.safeParse({ confirm: true }).success).toBe(true);
    expect(deleteAccountBody.safeParse({ confirm: "yes" }).success).toBe(false);
    expect(deleteAccountBody.safeParse({ confirm: false }).success).toBe(false);
    expect(deleteAccountBody.safeParse({}).success).toBe(false);
  });

  it("transfers ownership to a UUID", () => {
    expect(
      transferOwnershipBody.safeParse({ userId: "0b9b8f7e-5a3c-4c1e-9d6f-2a1b3c4d5e6f" }).success,
    ).toBe(true);
    expect(transferOwnershipBody.safeParse({ userId: "u2" }).success).toBe(false);
  });

  it("reads the lookup answers and the live events", () => {
    expect(
      invitationLookupResponse.parse({ status: "valid", listName: "G", inviterName: "A" }),
    ).toMatchObject({ status: "valid" });
    expect(invitationLookupResponse.safeParse({ status: "unavailable" }).success).toBe(true);
    expect(invitationLookupResponse.safeParse({ status: "expired" }).success).toBe(false);
    expect(liveEventData.safeParse({ version: 1043 }).success).toBe(true);
    expect(liveEventData.safeParse({ version: -1 }).success).toBe(false);
  });

  it("needs people in a pull answer, and removedBy on memberships", () => {
    const page = {
      lists: [],
      memberships: [
        {
          listId: "l1",
          userId: "u1",
          role: "editor",
          taskSort: "manual",
          addedAt: 0,
          updatedAt: 0,
          deletedAt: 5,
          removedBy: "u2",
        },
      ],
      tasks: [],
      completedCounts: {},
      settings: { confirmDelete: true },
      people: [{ id: "u2", name: "", deleted: true }],
      version: 3,
      hasMore: false,
    };
    expect(pullResponse.safeParse(page).success).toBe(true);
    const { people: _, ...withoutPeople } = page;
    expect(pullResponse.safeParse(withoutPeople).success).toBe(false);
    const { removedBy: __, ...membership } = page.memberships[0]!;
    expect(pullResponse.safeParse({ ...page, memberships: [membership] }).success).toBe(false);
  });

  it("marks a deleted account in the session status", () => {
    expect(sessionStatusResponse.parse({ signIn: "available", account: "deleted" })).toEqual({
      signIn: "available",
      account: "deleted",
    });
    expect(sessionStatusResponse.safeParse({ signIn: "available", account: "x" }).success).toBe(
      false,
    );
  });
});

describe("My Day schemas (feature 5 contracts/sync-api.md)", () => {
  const id = () => crypto.randomUUID();
  const taskId = id();

  it("accepts myDay.add with a calendar date, and myDay.remove", () => {
    expect(
      syncChange.safeParse({ id: id(), type: "myDay.add", taskId, date: "2028-02-29" }).success,
    ).toBe(true);
    expect(syncChange.safeParse({ id: id(), type: "myDay.remove", taskId }).success).toBe(true);
  });

  it.each([
    ["a month that does not exist", { id: id(), type: "myDay.add", taskId, date: "2026-13-01" }],
    ["a date in another format", { id: id(), type: "myDay.add", taskId, date: "14.12.2026" }],
    ["no date", { id: id(), type: "myDay.add", taskId }],
    ["a user ID", { id: id(), type: "myDay.add", taskId, date: "2026-12-14", userId: id() }],
    ["a user ID on remove", { id: id(), type: "myDay.remove", taskId, userId: id() }],
    ["a task ID that is not a UUID", { id: id(), type: "myDay.remove", taskId: "x" }],
  ])("refuses %s", (_, change) => {
    expect(syncChange.safeParse(change).success).toBe(false);
  });

  const page = {
    lists: [],
    memberships: [],
    tasks: [],
    completedCounts: {},
    settings: { confirmDelete: true },
    people: [],
    version: 3,
    hasMore: false,
  };

  it("reads a pull answer without myDay as an empty array", () => {
    expect(pullResponse.parse(page).myDay).toEqual([]);
  });

  it("reads the user's My Day rows from a pull answer", () => {
    const row = { taskId, date: "2026-12-14", addedAt: 5, updatedAt: 5, deletedAt: null };
    expect(pullResponse.parse({ ...page, myDay: [row] }).myDay).toEqual([row]);
  });
});

describe("reminder schemas (feature 6 contracts/sync-api.md)", () => {
  const id = () => crypto.randomUUID();
  const taskId = id();

  it("accepts reminder.set with an integer time, a past one included, and reminder.remove", () => {
    expect(
      syncChange.safeParse({ id: id(), type: "reminder.set", taskId, remindAt: 1765450000000 })
        .success,
    ).toBe(true);
    expect(
      syncChange.safeParse({ id: id(), type: "reminder.set", taskId, remindAt: 0 }).success,
    ).toBe(true);
    expect(syncChange.safeParse({ id: id(), type: "reminder.remove", taskId }).success).toBe(true);
  });

  it.each([
    ["a negative time", { id: id(), type: "reminder.set", taskId, remindAt: -1 }],
    ["a time as a string", { id: id(), type: "reminder.set", taskId, remindAt: "1765450000000" }],
    ["a fraction", { id: id(), type: "reminder.set", taskId, remindAt: 1.5 }],
    ["no time", { id: id(), type: "reminder.set", taskId }],
    ["a user ID", { id: id(), type: "reminder.set", taskId, remindAt: 5, userId: id() }],
    ["a user ID on remove", { id: id(), type: "reminder.remove", taskId, userId: id() }],
    ["a task ID that is not a UUID", { id: id(), type: "reminder.remove", taskId: "x" }],
  ])("refuses %s", (_, change) => {
    expect(syncChange.safeParse(change).success).toBe(false);
  });

  const page = {
    lists: [],
    memberships: [],
    tasks: [],
    completedCounts: {},
    settings: { confirmDelete: true },
    people: [],
    version: 3,
    hasMore: false,
  };

  it("reads a pull answer without reminders as an empty array", () => {
    expect(pullResponse.parse(page).reminders).toEqual([]);
  });

  it("reads the user's reminders from a pull answer", () => {
    const row = {
      taskId,
      remindAt: 10,
      outcome: "sent",
      outcomeAt: 11,
      updatedAt: 11,
      deletedAt: null,
    };
    expect(pullResponse.parse({ ...page, reminders: [row] }).reminders).toEqual([row]);
    expect(
      pullResponse.safeParse({ ...page, reminders: [{ ...row, outcome: "late" }] }).success,
    ).toBe(false);
  });
});

describe("push schemas (feature 6 contracts/push-api.md)", () => {
  const p256dh = "B" + "A".repeat(86);
  const auth = "A".repeat(22);
  const body = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    keys: { p256dh, auth },
    language: "nb",
  };

  it("accepts a browser's subscription", () => {
    expect(pushSubscriptionBody.safeParse(body).success).toBe(true);
    expect(
      pushSubscriptionBody.safeParse({ ...body, keys: { p256dh: p256dh + "=", auth: auth + "==" } })
        .success,
    ).toBe(true);
  });

  it.each([
    ["an http: endpoint", { ...body, endpoint: "http://push.example.com/abc" }],
    [
      "an endpoint over 2,048 characters",
      { ...body, endpoint: `https://push.example.com/${"a".repeat(2048)}` },
    ],
    ["a short p256dh key", { ...body, keys: { p256dh: "AAAA", auth } }],
    ["a long auth secret", { ...body, keys: { p256dh, auth: "A".repeat(40) } }],
    ["a key with other characters", { ...body, keys: { p256dh: p256dh.slice(1) + "+", auth } }],
    ["an extra field", { ...body, userId: "u1" }],
    ["an extra key", { ...body, keys: { p256dh, auth, other: "x" } }],
    ["another language", { ...body, language: "de" }],
    ["no language", { endpoint: body.endpoint, keys: body.keys }],
  ])("refuses %s", (_, value) => {
    expect(pushSubscriptionBody.safeParse(value).success).toBe(false);
  });

  it("reads the unsubscribe body strictly", () => {
    expect(pushUnsubscribeBody.safeParse({ endpoint: body.endpoint }).success).toBe(true);
    expect(pushUnsubscribeBody.safeParse({ endpoint: body.endpoint, x: 1 }).success).toBe(false);
  });

  it("reads the status and the payload", () => {
    expect(pushStatus.parse({ publicKey: null, devices: 0 })).toEqual({
      publicKey: null,
      devices: 0,
    });
    const payload = {
      kind: "reminder",
      title: "Call the dentist",
      body: "Home",
      tag: "reminder:x",
      url: "/lists/l/tasks/t",
      lang: "en",
    };
    expect(pushPayload.parse(payload)).toEqual(payload);
    expect(pushPayload.safeParse({ ...payload, url: "https://evil.example" }).success).toBe(false);
  });
});

describe("adminResponse (feature 7)", () => {
  const user = {
    id: "0b7d7f6e-6f3a-4d5e-9b52-2f3f1c0a7e11",
    name: "Ada",
    email: "ada@example.com",
    methods: ["microsoft"],
    signedUpAt: 1_700_000_000_000,
    lastActiveAt: null,
    listCount: 2,
    isAdmin: false,
    via: { kind: "invitation", inviterName: null },
    blockedAt: null,
  };

  it("accepts the example, with a null inviter and a null last active", () => {
    expect(adminResponse.safeParse({ users: [user] }).success).toBe(true);
    expect(
      adminResponse.safeParse({ users: [{ ...user, via: { kind: "allowlist" } }] }).success,
    ).toBe(true);
  });

  it("refuses extra fields on a user, a via and the answer", () => {
    expect(adminResponse.safeParse({ users: [{ ...user, listNames: [] }] }).success).toBe(false);
    expect(
      adminResponse.safeParse({ users: [{ ...user, via: { kind: "admin", extra: 1 } }] }).success,
    ).toBe(false);
    expect(adminResponse.safeParse({ users: [], extra: 1 }).success).toBe(false);
  });

  it("refuses a negative or fractional list count", () => {
    expect(adminResponse.safeParse({ users: [{ ...user, listCount: -1 }] }).success).toBe(false);
    expect(adminResponse.safeParse({ users: [{ ...user, listCount: 1.5 }] }).success).toBe(false);
  });
});

describe("usageResponse (feature 7)", () => {
  const day = (n: number) => ({ date: `2026-12-${String(n).padStart(2, "0")}`, count: n });
  const stats = {
    users: { total: 12, active: 11, blocked: 1 },
    activeUsers: { day: 3, week: 8, month: 10 },
    lists: 20,
    openTasks: 40,
    completedTasks: 90,
    completedPerDay: [9, 10, 11, 12, 13, 14, 15].map(day),
    features: { sharing: 5, myDay: 6, reminders: 2 },
    devices: { ios: 4, android: 3, desktop: 2, other: 1 },
  };
  const health = {
    release: "muniapp-2026-12-16_1200",
    startedAt: 1_765_800_000_000,
    databaseBytes: 3_400_000,
    backup: { state: "on", lastCopyAt: null, lagSeconds: 0, lastErrorAt: null },
    reminders: { lastCheckAt: null, late: 0, missed: 0 },
    errors: { server: 0, client: 0, pushFailed: 0, countedSince: null },
    liveConnections: 1,
    cost: { state: "not_configured" },
    assessment: { warnings: [] },
  };

  it("accepts the example", () => {
    expect(usageResponse.safeParse({ stats, health }).success).toBe(true);
  });

  it("needs the health figures, and refuses extra ones", () => {
    expect(usageResponse.safeParse({ stats }).success).toBe(false);
    expect(usageResponse.safeParse({ stats, health: { ...health, user: "x" } }).success).toBe(
      false,
    );
  });

  it("refuses extra fields on the answer and on the stats", () => {
    expect(usageResponse.safeParse({ stats, health, extra: 1 }).success).toBe(false);
    expect(usageResponse.safeParse({ stats: { ...stats, extra: 1 }, health }).success).toBe(false);
  });

  it("needs exactly 7 days", () => {
    const six = stats.completedPerDay.slice(1);
    const eight = [day(8), ...stats.completedPerDay];
    expect(
      usageResponse.safeParse({ stats: { ...stats, completedPerDay: six }, health }).success,
    ).toBe(false);
    expect(
      usageResponse.safeParse({ stats: { ...stats, completedPerDay: eight }, health }).success,
    ).toBe(false);
  });

  it("refuses a negative count, a fraction and a date that is not YYYY-MM-DD", () => {
    expect(usageResponse.safeParse({ stats: { ...stats, lists: -1 }, health }).success).toBe(false);
    expect(usageResponse.safeParse({ stats: { ...stats, openTasks: 0.5 }, health }).success).toBe(
      false,
    );
    const badDate = [{ date: "15/12/2026", count: 1 }, ...stats.completedPerDay.slice(1)];
    expect(
      usageResponse.safeParse({ stats: { ...stats, completedPerDay: badDate }, health }).success,
    ).toBe(false);
  });
});

describe("account_blocked", () => {
  it("has its own message", () => {
    expect(signInErrorMessageKey("account_blocked")).toBe("signIn.error.blocked");
  });
});
