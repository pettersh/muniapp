import { afterEach, describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft } from "../support/fake-microsoft.js";
import {
  decryptFor,
  startFakePushService,
  type FakePushService,
} from "../support/fake-push-service.js";
import { subscribeDevice, testPushSender } from "../support/push.js";
import { accept, createList, invite, per, sharingAllowlist } from "../support/sharing.js";
import { kari, ola, push, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();

let service: FakePushService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
});

/** Waits until the fake has `count` requests, or a moment has passed. */
async function requestsAfter(count: number, waitMs = 1000) {
  const end = Date.now() + waitMs;
  while (service!.requests.length < count && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return service!.requests;
}

/** Kari owns "Holiday packing"; Ola and Per have joined it; each has one device. */
async function setup(options: { timeoutMs?: number } = {}) {
  service = await startFakePushService();
  const pushSender = testPushSender({ timeoutMs: options.timeoutMs });
  const t = createTestApp(fake(), { allowedEmails: sharingAllowlist, push: pushSender });
  const owner = await signedIn(t, kari);
  const editor = await signedIn(t, ola);
  const third = await signedIn(t, per);
  const listId = await createList(owner, "Holiday packing");
  for (const member of [editor, third]) {
    const { token } = await invite(owner, listId);
    expect((await accept(member, token)).status).toBe(200);
  }
  const devices = {
    owner: subscribeDevice(t, kari.email, pushSender, service.endpoint(), "en"),
    editor: subscribeDevice(t, ola.email, pushSender, service.endpoint(), "nb"),
    third: subscribeDevice(t, per.email, pushSender, service.endpoint(), "en"),
  };
  return { t, owner, editor, third, listId, devices, pushSender };
}

describe("notifications when a list is taken away (NO-02, feature 6 R15)", () => {
  it("tells a removed member only, in their language, with the list's name (FR-020)", async () => {
    const { t, owner, listId, devices } = await setup();
    const res = await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(204);
    const requests = await requestsAfter(1);
    expect(requests).toHaveLength(1);
    expect(JSON.parse(decryptFor(devices.editor, requests[0]!.body))).toEqual({
      kind: "listRemoved",
      title: "Muni",
      body: "Du har ikke lenger tilgang til «Holiday packing»",
      tag: `list:${listId}`,
      url: "/",
      lang: "nb",
    });
    expect(requests[0]!.headers.urgency).toBe("normal");
    expect(requests[0]!.headers.ttl).toBe("3600");
  });

  it("uses the language the user chose in settings over the device's", async () => {
    const { t, owner, editor, listId, devices } = await setup();
    await editor.request("/api/me", { method: "PATCH", json: { language: "en" } });
    await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    const [request] = await requestsAfter(1);
    expect(JSON.parse(decryptFor(devices.editor, request!.body)).body).toBe(
      "You no longer have access to “Holiday packing”",
    );
  });

  it("tells every other member when the owner deletes the list, and never the owner (FR-021)", async () => {
    const { owner, listId, devices } = await setup();
    await push(owner, [{ type: "list.delete", listId }]);
    const requests = await requestsAfter(2);
    expect(requests).toHaveLength(2);
    const read = (device: typeof devices.owner) =>
      requests.flatMap((r) => {
        try {
          return [JSON.parse(decryptFor(device, r.body)) as { kind: string; body: string }];
        } catch {
          return [];
        }
      });
    expect(read(devices.editor)).toEqual([
      expect.objectContaining({
        kind: "listDeleted",
        body: "«Holiday packing» ble slettet av eieren",
      }),
    ]);
    expect(read(devices.third)).toEqual([
      expect.objectContaining({
        kind: "listDeleted",
        body: "“Holiday packing” was deleted by its owner",
      }),
    ]);
    expect(read(devices.owner)).toEqual([]);
  });

  it("sends nothing for leaving, transferring, joining or deleting an account (FR-022, FR-024)", async () => {
    const { t, owner, editor, third, listId } = await setup();
    expect(
      (await editor.request(`/api/lists/${listId}/leave`, { method: "POST", json: {} })).status,
    ).toBe(204);
    expect(
      (
        await owner.request(`/api/lists/${listId}/owner`, {
          method: "PUT",
          json: { userId: userId(t, per.email) },
        })
      ).status,
    ).toBe(204);
    const { token } = await invite(third, listId);
    expect((await accept(editor, token)).status).toBe(200);
    expect(
      (await owner.request("/api/me", { method: "DELETE", json: { confirm: true } })).status,
    ).toBe(204);
    expect(await requestsAfter(1, 300)).toEqual([]);
  });

  it("sends nothing when the removal fails", async () => {
    const { t, owner, editor, listId } = await setup();
    expect(
      (
        await editor.request(`/api/lists/${listId}/members/${userId(t, per.email)}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await owner.request(`/api/lists/${listId}/members/${userId(t, kari.email)}`, {
          method: "DELETE",
        })
      ).status,
    ).toBe(400);
    expect(await requestsAfter(1, 300)).toEqual([]);
  });

  it("answers the owner without waiting for the push services", async () => {
    service = await startFakePushService();
    const pushSender = testPushSender({ timeoutMs: 2000 });
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist, push: pushSender });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const listId = await createList(owner, "Holiday packing");
    const { token } = await invite(owner, listId);
    await accept(editor, token);
    subscribeDevice(t, ola.email, pushSender, service.endpoint("slow"));
    const started = performance.now();
    const res = await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(204);
    expect(performance.now() - started).toBeLessThan(1000);
    // Let the slow request time out before the test ends.
    await new Promise((resolve) => setTimeout(resolve, 2100));
  });

  it("deletes a device the push service calls gone (FR-031)", async () => {
    service = await startFakePushService();
    const pushSender = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: sharingAllowlist, push: pushSender });
    const owner = await signedIn(t, kari);
    const editor = await signedIn(t, ola);
    const listId = await createList(owner, "Holiday packing");
    const { token } = await invite(owner, listId);
    await accept(editor, token);
    const gone = subscribeDevice(t, ola.email, pushSender, service.endpoint("410"));
    await owner.request(`/api/lists/${listId}/members/${userId(t, ola.email)}`, {
      method: "DELETE",
    });
    await requestsAfter(1);
    const end = Date.now() + 1000;
    let left = t.db.select().from(schema.pushSubscription).all();
    while (left.length > 0 && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      left = t.db.select().from(schema.pushSubscription).all();
    }
    expect(left.map((row) => row.id)).not.toContain(gone.id);
  });
});
