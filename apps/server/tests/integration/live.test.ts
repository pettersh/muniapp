import { describe, expect, it } from "vitest";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import { openLive } from "../support/live.js";
import { accept, createList, invite, per, sharingAllowlist } from "../support/sharing.js";
import { admin, kari, newTask, ola, pull, push, signedIn } from "../support/sync.js";

const fake = useFakeMicrosoft();

async function setup() {
  const t = createTestApp(fake(), { allowedEmails: sharingAllowlist });
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const stranger = await signedIn(t, per);
  const administrator = await signedIn(t, admin);
  const listId = await createList(owner);
  return { t, owner, editor, stranger, administrator, listId };
}

describe("GET /api/live (feature 4 contracts/live-updates.md)", () => {
  it("says hello with the current version, and retry 3000", async () => {
    const { owner } = await setup();
    const version = (await pull(owner)).version;
    const live = await openLive(owner);
    expect(live.response.headers.get("content-type")).toMatch(/text\/event-stream/);
    expect(live.response.headers.get("cache-control")).toBe("no-store");
    expect(await live.next(1000, true)).toEqual({ event: "retry", data: "3000" });
    expect(await live.next()).toEqual({ event: "hello", data: JSON.stringify({ version }) });
    await live.close();
  });

  it("sends changed after another member's push and after an accept, only to members", async () => {
    const { owner, editor, stranger, administrator, listId } = await setup();
    const ownerLive = await openLive(owner);
    const strangerLive = await openLive(stranger);
    const adminLive = await openLive(administrator);
    for (const live of [ownerLive, strangerLive, adminLive]) await live.next();

    const { token } = await invite(owner, listId);
    expect((await accept(editor, token)).status).toBe(200);
    const afterAccept = await ownerLive.next();
    expect(afterAccept?.event).toBe("changed");
    const acceptVersion = JSON.parse(afterAccept!.data).version as number;
    expect(acceptVersion).toBe((await pull(owner)).version);

    await push(editor, [newTask(listId, "Milk")]);
    const afterPush = await ownerLive.next();
    expect(afterPush?.event).toBe("changed");
    expect(JSON.parse(afterPush!.data).version).toBeGreaterThan(acceptVersion);

    expect(await strangerLive.next(300)).toBeNull();
    expect(await adminLive.next(300)).toBeNull();
    for (const live of [ownerLive, strangerLive, adminLive]) await live.close();
  });

  it("reaches the writer's own other streams, and every member when the list is deleted", async () => {
    const { owner, editor, listId } = await setup();
    const { token } = await invite(owner, listId);
    await accept(editor, token);
    const ownerLive = await openLive(owner);
    const editorLive = await openLive(editor);
    await ownerLive.next();
    await editorLive.next();
    await push(owner, [{ type: "list.delete", listId }]);
    expect((await ownerLive.next())?.event).toBe("changed");
    expect((await editorLive.next())?.event).toBe("changed");
    await ownerLive.close();
    await editorLive.close();
  });

  it("refuses a stream without a session with 401", async () => {
    const { t } = await setup();
    expect((await t.browser().request("/api/live")).status).toBe(401);
  });

  it("pings every interval, and logs the stream once it ends, without events", async () => {
    const t = createTestApp(fake(), {
      allowedEmails: sharingAllowlist,
      liveTimings: { pingMs: 50 },
    });
    const owner = await signedIn(t, kari);
    const live = await openLive(owner);
    await live.next();
    expect(await live.next(1000, true)).toEqual({ event: "comment", data: "ping" });
    const before = t.logLines.filter((l) => l.includes('"/api/live"')).length;
    expect(before).toBe(0);
    await live.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const lines = t.logLines.filter((l) => l.includes('"/api/live"'));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ route: "/api/live", status: 200 });
    expect(lines[0]).not.toContain("version");
  });

  it("closes the stream when the session has ended", async () => {
    const t = createTestApp(fake(), {
      allowedEmails: sharingAllowlist,
      liveTimings: { sessionCheckMs: 50 },
    });
    const owner = await signedIn(t, kari);
    const live = await openLive(owner);
    await live.next();
    await owner.request("/api/auth/sign-out", { method: "POST", json: {} });
    expect(await live.next(1000)).toBeNull();
    expect(live.ended()).toBe(true);
    expect(live.raw()).not.toContain("changed");
  });

  it("closes a deleted user's streams, and tells the other members (feature 4 US5)", async () => {
    const { owner, editor, listId } = await setup();
    const { token } = await invite(owner, listId);
    await accept(editor, token);
    const ownerLive = await openLive(owner);
    const editorLive = await openLive(editor);
    await ownerLive.next();
    await editorLive.next();
    const res = await editor.request("/api/me", { method: "DELETE", json: { confirm: true } });
    expect(res.status).toBe(204);
    expect((await ownerLive.next())?.event).toBe("changed");
    expect(await editorLive.next(500)).toBeNull();
    expect(editorLive.ended()).toBe(true);
    await ownerLive.close();
  });
});
