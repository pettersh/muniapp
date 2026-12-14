import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTestApp, graph, useFakeMicrosoft } from "../support/fake-microsoft.js";
import {
  allowedEmails,
  kari,
  newTask,
  ola,
  pull,
  push,
  pushRaw,
  signedIn,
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
    expect(log).toContain('"reason":"not_invited"');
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
});
