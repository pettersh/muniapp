import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HealthCounters } from "../../src/health/counters.js";
import { ReplicationWatch } from "../../src/storage/replication-watch.js";
import { sweepRequests } from "../../src/join/sweep.js";
import { PushSender } from "../../src/push/send.js";
import * as schema from "../../src/db/schema.js";
import { createTestApp, graph, oidFor, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { askToJoin, signInRefused } from "../support/join.js";
import { startFakePushService } from "../support/fake-push-service.js";
import { openLive } from "../support/live.js";
import {
  subscribeDevice,
  subscriptionBody,
  testPushSender,
  testReminderSender,
} from "../support/push.js";
import { accept, createList, invite, per, sharingAllowlist } from "../support/sharing.js";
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
} from "../support/sync.js";

const fake = useFakeMicrosoft();

/**
 * FR-033, SC-008: the logs carry IDs and reason codes, never email addresses, names, session tokens,
 * the handoff secret or the code. The log is captured through sign-ins, a rejected sign-in, the
 * handoff with a code, a profile change and sign-outs.
 */
describe("no personal data in the logs", () => {
  it("logs no email, name, token, handoff secret or code", async () => {
    const t = createTestApp(fake());
    const secrets = new Set<string>([
      "kari@example.com",
      "Kari Nordmann",
      "Nordmann",
      "ola@example.com",
      "Ola Stranger",
      "Kari Changed",
      "admin@example.com",
    ]);

    // A sign-in with a picture (feature 3b SC-009), the picture read back, and a profile change.
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 9)]);
    secrets.add(jpeg.toString("base64").slice(0, 40));
    graph.answer = () => new Response(new Uint8Array(jpeg));
    const laptop = t.browser();
    await laptop.signIn({ email: "kari@example.com", name: "Kari Nordmann" });
    secrets.add(laptop.sessionToken()!);
    expect(await (await laptop.request("/api/me")).text()).toContain("data:image/jpeg");
    graph.answer = () => new Response(null, { status: 404 });
    await laptop.request("/api/me", { method: "PATCH", json: { displayName: "Kari Changed" } });

    // A rejected sign-in.
    await t.browser().signIn({ email: "ola@example.com", name: "Ola Stranger" });

    // The handoff with a code, through another cookie store.
    const app = t.browser();
    const sheet = t.browser();
    const { microsoftUrl } = await app.startSignIn("/settings");
    secrets.add(app.cookies.get("muni.handoff")!.value.split(".")[1]!);
    const callback = await app.approveAtMicrosoft(microsoftUrl, {
      email: "admin@example.com",
      name: "Kari Nordmann",
    });
    const page = await sheet.follow(callback);
    const code = (await page.response.text()).match(/>(\d{3}) (\d{3})</)!;
    secrets.add(`${code[1]}${code[2]}`);
    secrets.add(`${code[1]} ${code[2]}`);
    await app.request("/api/auth/handoff/redeem", { method: "POST", json: { code: "000000" } });
    await app.request("/api/auth/handoff/redeem", {
      method: "POST",
      json: { code: `${code[1]}${code[2]}` },
    });
    secrets.add(app.sessionToken()!);

    // Sign-outs.
    await app.request("/api/auth/sign-out", { method: "POST", json: {} });
    await laptop.request("/api/auth/revoke-sessions", { method: "POST", json: {} });

    const log = t.logLines.join("");
    expect(t.logLines.length).toBeGreaterThan(10);
    for (const secret of secrets) {
      expect(log, `the log contains ${secret}`).not.toContain(secret);
    }
    expect(log).not.toMatch(/@example\.com/i);
    expect(log).not.toContain("data:image");
    expect(log).toContain('"reason":"join_needed"');
  });

  /**
   * FR-041, SC-014: list names and task titles are personal data too. The log is captured through
   * a push of every change type, rejections, an invalid push, pulls and the completed endpoint.
   */
  it("logs no list name or task title", async () => {
    const t = createTestApp(fake(), { allowedEmails });
    const phone = await signedIn(t, kari);
    const stranger = await signedIn(t, ola);
    const names = [
      "Secret groceries",
      "Renamed secret list",
      "Buy a ring for Kari",
      "Edited ring title",
      "Bread for the party",
      "Stranger's title",
      "Invalid title",
    ];

    const listId = randomUUID();
    const ring = newTask(listId, names[2]!, "a0");
    const bread = newTask(listId, names[4]!, "a1");
    await push(phone, [
      { type: "list.create", listId, name: names[0]!, color: "blue" },
      ring,
      bread,
      { type: "list.update", listId, name: names[1]! },
      { type: "list.setTaskSort", listId, taskSort: "alphabetical" },
      { type: "task.update", taskId: ring.taskId, title: names[3]!, dueDate: "2026-12-24" },
      { type: "task.setCompleted", taskId: ring.taskId, completed: true, completedAt: Date.now() },
      { type: "task.delete", taskId: bread.taskId },
      { type: "task.restore", taskId: bread.taskId },
      { type: "settings.update", confirmDelete: false },
    ]);

    // Rejections: a stranger's changes, and a change sent twice.
    const rejected = await push(stranger, [
      newTask(listId, names[5]!),
      { type: "task.update", taskId: ring.taskId, title: names[5]! },
    ]);
    expect(rejected.map((r) => r.outcome)).toEqual(["rejected", "rejected"]);
    // An invalid push: the title is too long, so the body is refused before it is applied.
    const invalid = await pushRaw(phone, [
      { id: randomUUID(), ...newTask(listId, `${names[6]!} ${"x".repeat(300)}`) },
    ]);
    expect(invalid.status).toBe(400);

    await pull(phone);
    await pull(stranger);
    expect((await phone.request(`/api/lists/${listId}/completed`)).status).toBe(200);
    expect((await stranger.request(`/api/lists/${listId}/completed`)).status).toBe(403);
    await push(phone, [{ type: "list.delete", listId }]);
    await pull(phone, 1);

    const log = t.logLines.join("");
    expect(log).toContain("completed page");
    for (const name of names) {
      expect(log, `the log contains ${name}`).not.toContain(name);
    }
    for (const word of ["Secret", "Bread", "Stranger", "Invalid"]) {
      expect(log).not.toContain(word);
    }
  });

  /**
   * Feature 4 FR-047, SC-013: inviting, joining, declining, revoking, removing, leaving, handing
   * over, live updates, deleting an account and changing the allowlist log no token, name, email
   * address, list name or task title.
   */
  it("logs nothing personal through sharing, live updates and account deletion", async () => {
    const t = createTestApp(fake(), {
      allowedEmails: sharingAllowlist,
      liveTimings: { pingMs: 50 },
    });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const third = await signedIn(t, per);
    const administrator = await signedIn(t, admin);
    const secrets = new Set<string>([
      kari.email,
      kari.name,
      ola.email,
      ola.name,
      per.email,
      per.name,
      admin.email,
      "Secret shared list",
      "Shared secret task",
      "nina@example.com",
      "Nina Newcomer",
    ]);

    const listId = await createList(owner, "Secret shared list");
    const live = await openLive(owner);
    await live.next();
    for (const member of [editor, third]) {
      const { token } = await invite(owner, listId);
      secrets.add(token);
      await member.request("/api/invitations/lookup", { method: "POST", json: { token } });
      await accept(member, token);
    }
    await push(editor, [newTask(listId, "Shared secret task")]);
    await live.next();

    // A newcomer signs in through a link, then declines it.
    const { token: declined } = await invite(owner, listId);
    secrets.add(declined);
    const newcomer = t.browser();
    await newcomer.signIn(
      { email: "nina@example.com", name: "Nina Newcomer" },
      { invitation: declined },
    );
    await newcomer.request("/api/invitations/decline", {
      method: "POST",
      json: { token: declined },
    });

    // Revoking, removing, handing over and leaving.
    const revoked = await invite(owner, listId);
    secrets.add(revoked.token);
    await owner.request(`/api/lists/${listId}/invitations/${revoked.id}`, { method: "DELETE" });
    await owner.request(`/api/lists/${listId}/members/${userId(t, per.email)}`, {
      method: "DELETE",
    });
    await owner.request(`/api/lists/${listId}/owner`, {
      method: "PUT",
      json: { userId: userId(t, ola.email) },
    });
    await owner.request(`/api/lists/${listId}/leave`, { method: "POST", json: {} });
    await live.close();

    // The allowlist, and deleting an account.
    const entry = await administrator.request("/api/admin/allowlist", {
      method: "POST",
      json: { email: "nina@example.com" },
    });
    const { id } = (await entry.json()) as { id: string };
    await administrator.request(`/api/admin/allowlist/${id}`, { method: "DELETE" });
    await editor.request("/api/me", { method: "DELETE", json: { confirm: true } });

    const log = t.logLines.join("");
    for (const secret of secrets) {
      expect(log, `the log contains ${secret}`).not.toContain(secret);
    }
    expect(log).not.toMatch(/@example\.com/i);
    expect(log).not.toContain("/invite#");
    expect(log).toContain('"msg":"invitation"');
    expect(log).toContain('"msg":"account"');
  });

  /**
   * Feature 5 FR-030: adding a task to My Day, removing it and pulling log no task ID, task title,
   * list name or date. Only the lines written from the first My Day push on are read, since earlier
   * features log the IDs of what is created.
   */
  it("logs no task, title, list name or date through My Day", async () => {
    const t = createTestApp(fake(), { allowedEmails });
    const phone = await signedIn(t, kari);
    const listId = randomUUID();
    const task = newTask(listId, "Private My Day task", "a0");
    await push(phone, [
      { type: "list.create", listId, name: "Private My Day list", color: "blue" },
      task,
    ]);

    const from = t.logLines.length;
    // Not today, so the timestamps on the log lines do not contain it.
    const date = "2031-07-19";
    await push(phone, [{ type: "myDay.add", taskId: task.taskId, date }]);
    await pull(phone);
    await push(phone, [{ type: "myDay.remove", taskId: task.taskId }]);
    await pull(phone);
    const rejected = await push(phone, [{ type: "myDay.add", taskId: randomUUID(), date }]);
    expect(rejected.map((r) => r.outcome)).toEqual(["rejected"]);

    const log = t.logLines.slice(from).join("");
    expect(t.logLines.length).toBeGreaterThan(from);
    for (const secret of [task.taskId, "Private My Day task", "Private My Day list", date]) {
      expect(log, `the log contains ${secret}`).not.toContain(secret);
    }
  });

  /**
   * Feature 6 FR-034: reminders pushed and pulled, a sender run, the subscription routes and the
   * list notifications log no task ID, title, list name, time, endpoint or key. Only the lines
   * written from the first reminder push on are read.
   */
  it("logs no task, title, list name, time, endpoint or key through reminders and push", async () => {
    const service = await startFakePushService();
    try {
      const pushSender = testPushSender();
      const t = createTestApp(fake(), { allowedEmails: sharingAllowlist, push: pushSender });
      const phone = await signedIn(t, kari);
      const member = await signedIn(t, ola);
      const listId = randomUUID();
      const task = newTask(listId, "Private reminder task", "a0");
      await push(phone, [
        { type: "list.create", listId, name: "Private reminder list", color: "blue" },
        task,
      ]);
      const { token } = await invite(phone, listId);
      await accept(member, token);

      const from = t.logLines.length;
      // A time far from now, so no timestamp on a log line contains it.
      const remindAt = Date.UTC(2031, 6, 19, 10, 7, 13, 0);
      await push(phone, [{ type: "reminder.set", taskId: task.taskId, remindAt }]);
      await pull(phone);
      const body = subscriptionBody();
      await phone.request("/api/push/subscription", { method: "PUT", json: body });
      await phone.request("/api/push", {});
      const device = subscribeDevice(t, kari.email, pushSender, service.endpoint());
      const memberDevice = subscribeDevice(t, ola.email, pushSender, service.endpoint("410"));
      await testReminderSender(t, pushSender, { now: remindAt + 2000 }).run();
      await phone.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
        method: "DELETE",
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      await push(phone, [{ type: "reminder.remove", taskId: task.taskId }]);
      await phone.request("/api/push/subscription", {
        method: "DELETE",
        json: { endpoint: body.endpoint },
      });

      const log = t.logLines.slice(from).join("");
      expect(log).toContain('"msg":"reminders"');
      expect(log).toContain('"msg":"push"');
      for (const secret of [
        task.taskId,
        "Private reminder task",
        "Private reminder list",
        String(remindAt),
        new Date(remindAt).toISOString(),
        body.endpoint,
        body.keys.p256dh,
        body.keys.auth,
        device.p256dh,
        device.auth,
        memberDevice.auth,
        service.url,
        pushSender.publicKey!,
      ]) {
        expect(log, `the log contains ${secret}`).not.toContain(secret);
      }
    } finally {
      await service.close();
    }
  });

  /**
   * Feature 7 FR-020, SC-009: opening the admin page and the Usage and health page, blocking,
   * unblocking and a refused sign-in log no name, address or user ID of the users shown or blocked.
   */
  it("logs no name, address or user ID through the admin page, blocking and a refused sign-in", async () => {
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
    const administrator = await signedIn(t, admin);
    const target = await signedIn(t, per);
    await signedIn(t, kari);
    const targetId = userId(t, per.email);
    const secrets = [
      per.email,
      per.name,
      kari.email,
      kari.name,
      admin.email,
      targetId,
      userId(t, kari.email),
      userId(t, admin.email),
    ];

    const from = t.logLines.length;
    await administrator.request("/api/admin");
    await administrator.request("/api/admin/usage?timeZone=Europe%2FOslo");
    await administrator.request(`/api/admin/users/${targetId}/block`, { method: "PUT", json: {} });
    await target.request("/api/me");
    await t.browser().signIn(per);
    await administrator.request(`/api/admin/users/${targetId}/block`, { method: "DELETE" });

    const log = t.logLines.slice(from).join("");
    expect(t.logLines.length).toBeGreaterThan(from);
    expect(log).toContain("account_blocked");
    for (const secret of secrets) {
      expect(log, `the log contains ${secret}`).not.toContain(secret);
    }
  });
});

/**
 * Feature 7b FR-032, SC-008: after refused sign-ins, requests, withdrawals, decisions, expiries,
 * invitations to Muni and setting changes, the logs hold no name, address, message, Microsoft
 * subject, fingerprint, token or list name.
 */
describe("no personal data in the logs: invite only (feature 7b)", () => {
  it("logs none of what a requester or an invitation carries", async () => {
    const t = createTestApp(fake(), { allowedEmails: "kari@example.com" });
    const administrator = await signedIn(t, { email: "admin@example.com", name: "Ada Admin" });
    const owner = await signedIn(t, { email: "kari@example.com", name: "Kari Nordmann" });
    const listId = await createList(owner, "Holiday packing");
    const link = await invite(owner, listId);

    const secrets = new Set<string>([
      "nina@example.com",
      "Nina Newcomer",
      "nils@example.com",
      "Nils Newcomer",
      "nora@example.com",
      "Nora Newcomer",
      "A secret message",
      "Another secret message",
      "Holiday packing",
      "Run by a secret family",
      link.token,
      oidFor("nina@example.com"),
      oidFor("nils@example.com"),
      oidFor("nora@example.com"),
    ]);

    // A backed request, approved. The person's link is spent.
    const nina = await signInRefused(
      t,
      { email: "nina@example.com", name: "Nina Newcomer" },
      {
        invitation: link.token,
      },
    );
    await askToJoin(nina, "A secret message");
    const [first] = t.db.select().from(schema.joinRequest).all();
    secrets.add(first!.identityFingerprint!);
    await administrator.request(`/api/admin/requests/${first!.id}/approve`, {
      method: "POST",
      json: {},
    });

    // A request without a backer, declined, and a withdrawn one.
    const nils = await signInRefused(t, { email: "nils@example.com", name: "Nils Newcomer" });
    await askToJoin(nils, "Another secret message");
    const second = t.db
      .select()
      .from(schema.joinRequest)
      .all()
      .find((r) => r.status === "open")!;
    secrets.add(second.identityFingerprint!);
    await administrator.request(`/api/admin/requests/${second.id}/decline`, {
      method: "POST",
      json: {},
    });
    const nora = await signInRefused(t, { email: "nora@example.com", name: "Nora Newcomer" });
    await askToJoin(nora, "A secret message");
    secrets.add(
      t.db
        .select()
        .from(schema.joinRequest)
        .all()
        .find((r) => r.status === "open")!.identityFingerprint!,
    );
    await nora.request("/api/join/request", { method: "DELETE" });
    await nora.request("/api/join", { method: "DELETE" });

    // An expiry, through the sweep.
    const late = await signInRefused(t, { email: "nils@example.com", name: "Nils Newcomer" });
    void late;
    await sweepRequests(
      {
        db: t.db,
        gate: t.gate,
        push: new PushSender({ mode: "not_configured" }),
        logger: t.logger,
        rules: t.rules,
      },
      Date.now() + 40 * 24 * 3600 * 1000,
    );

    // An invitation to Muni, used; and the settings changed.
    const created = await administrator.request("/api/admin/invitations", {
      method: "POST",
      json: {},
    });
    const muni = (await created.json()) as { token: string };
    secrets.add(muni.token);
    const joiner = await signInRefused(
      t,
      { email: "nora@example.com", name: "Nora Newcomer" },
      {
        muniInvitation: muni.token,
      },
    );
    await joiner.request("/api/auth/join/accept", { method: "POST", json: {} });
    await administrator.request("/api/admin/settings", {
      method: "PATCH",
      json: { runBy: "Run by a secret family", userLimit: 30 },
    });
    await administrator.request("/api/admin/settings");

    const log = t.logLines.join("\n");
    expect(t.logLines.length).toBeGreaterThan(20);
    for (const secret of secrets) {
      expect(log, `the log contains ${secret}`).not.toContain(secret);
    }
    expect(log).not.toMatch(/@example\.com/i);
    // The outcomes are there.
    for (const outcome of ["join_needed", "created", "declined", "approved", "updated"]) {
      expect(log, outcome).toContain(outcome);
    }
  });
});

describe("no personal data in the logs: install, monitoring and alerts (feature 8)", () => {
  it("logs none of what an error report, a health read, an alert test or a decision carries", async () => {
    const watch = new ReplicationWatch();
    const t = createTestApp(fake(), {
      allowedEmails: "kari@example.com",
      counters: new HealthCounters(),
      alertTargets: { watch },
    });
    const administrator = await signedIn(t, { email: "admin@example.com", name: "Ada Admin" });
    const owner = await signedIn(t, { email: "kari@example.com", name: "Kari Nordmann" });
    const listId = await createList(owner, "Holiday packing");
    await push(owner, [newTask(listId, "Secret surprise")]);
    const link = await invite(owner, listId);

    const secrets = new Set<string>([
      "kari@example.com",
      "Kari Nordmann",
      "Holiday packing",
      "Secret surprise",
      "nina@example.com",
      "Nina Newcomer",
      "A secret message",
      link.token,
      "203.0.113.77",
    ]);

    // Error reports: the app scrubs the message, and the server scrubs it again. One report holds
    // what a careless client might send.
    const report = (message: string) => ({
      source: "error",
      kind: "TypeError",
      message,
      frame: "index-abc.js:1:2",
      route: "/lists/:id",
      platform: "android",
      installed: false,
      firstAt: 1,
      lastAt: 2,
      count: 1,
    });
    const reporter = t.browser("203.0.113.77");
    await reporter.request("/api/client-errors", {
      method: "POST",
      json: {
        reports: [
          report("Cannot find 'Secret surprise' in \"Holiday packing\""),
          report(`Failed for kari@example.com with token ${link.token}`),
        ],
      },
    });
    await owner.request("/api/client-errors", {
      method: "POST",
      json: { reports: [report("Nothing special")] },
    });

    // The health section, the alert tests, and a decision on a request.
    await administrator.request("/api/admin/usage");
    for (const alert of ["replication", "late-reminder", "server-errors"]) {
      await administrator.request("/api/admin/alert-test", { method: "POST", json: { alert } });
    }
    const nina = await signInRefused(
      t,
      { email: "nina@example.com", name: "Nina Newcomer" },
      { invitation: link.token },
    );
    await askToJoin(nina, "A secret message");
    await administrator.request("/api/admin/requests");
    const [open] = t.db.select().from(schema.joinRequest).all();
    await administrator.request(`/api/admin/requests/${open!.id}/decline`, {
      method: "POST",
      json: {},
    });

    const log = t.logLines.join("\n");
    for (const secret of secrets) {
      expect(log, `the log contains ${secret}`).not.toContain(secret);
    }
    expect(log).not.toMatch(/@example\.com/i);
    // The events are there, with their kinds.
    expect(log).toContain("client error");
    expect(log).toContain("alert test");
    for (const kind of ["replication", "late-reminder", "server-errors"]) {
      expect(log, kind).toContain(kind);
    }
  });
});
