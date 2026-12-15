import { pushStatus } from "@muni/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "../../src/db/schema.js";
import { createTestApp, useFakeMicrosoft, type TestApp } from "../support/fake-microsoft.js";
import { subscriptionBody, testPushSender } from "../support/push.js";
import { kari, ola, signedIn, userId } from "../support/sync.js";

const fake = useFakeMicrosoft();
const allowed = "kari@example.com ola@example.com";

const subscriptions = (t: TestApp) => t.db.select().from(schema.pushSubscription).all();

const sessionsOf = (t: TestApp, email: string) =>
  t.db
    .select({ id: schema.session.id })
    .from(schema.session)
    .where(eq(schema.session.userId, userId(t, email)))
    .all()
    .map((row) => row.id);

describe("turning notifications on and off (feature 6 contracts/push-api.md)", () => {
  it("gives the public key and the number of the user's devices", async () => {
    const push = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: allowed, push });
    const phone = await signedIn(t, kari);
    const laptop = await signedIn(t, kari);
    const other = await signedIn(t, ola);
    const status = async (browser: typeof phone) => {
      const res = await browser.request("/api/push");
      expect(res.status).toBe(200);
      return pushStatus.parse(await res.json());
    };
    expect(await status(phone)).toEqual({ publicKey: push.publicKey, devices: 0 });

    expect(
      (await phone.request("/api/push/subscription", { method: "PUT", json: subscriptionBody() }))
        .status,
    ).toBe(204);
    expect(
      (await laptop.request("/api/push/subscription", { method: "PUT", json: subscriptionBody() }))
        .status,
    ).toBe(204);
    expect(
      (await other.request("/api/push/subscription", { method: "PUT", json: subscriptionBody() }))
        .status,
    ).toBe(204);
    expect(await status(phone)).toEqual({ publicKey: push.publicKey, devices: 2 });
    expect(await status(other)).toEqual({ publicKey: push.publicKey, devices: 1 });
  });

  it("gives no key, and refuses to save, without keys on the server (FR-037)", async () => {
    const t = createTestApp(fake(), { allowedEmails: allowed });
    const phone = await signedIn(t, kari);
    expect(pushStatus.parse(await (await phone.request("/api/push")).json())).toEqual({
      publicKey: null,
      devices: 0,
    });
    const res = await phone.request("/api/push/subscription", {
      method: "PUT",
      json: subscriptionBody(),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "not_configured" });
    expect(subscriptions(t)).toEqual([]);
  });

  it("saves the subscription for the request's own session and the user", async () => {
    const push = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: allowed, push });
    const phone = await signedIn(t, kari);
    const body = subscriptionBody("nb");
    expect(
      (await phone.request("/api/push/subscription", { method: "PUT", json: body })).status,
    ).toBe(204);
    const [row] = subscriptions(t);
    expect(row).toMatchObject({
      userId: userId(t, kari.email),
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      language: "nb",
      vapidKey: push.vapidKey,
    });
    // The confirmed session's ID (T019), never one from the body.
    expect(sessionsOf(t, kari.email)).toContain(row!.sessionId);
  });

  it("moves an endpoint from another session and from another user", async () => {
    const push = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: allowed, push });
    const first = await signedIn(t, kari);
    const second = await signedIn(t, kari);
    const other = await signedIn(t, ola);
    const body = subscriptionBody();
    await first.request("/api/push/subscription", { method: "PUT", json: body });
    const before = subscriptions(t)[0]!;
    await second.request("/api/push/subscription", { method: "PUT", json: body });
    expect(subscriptions(t)).toHaveLength(1);
    expect(subscriptions(t)[0]!.sessionId).not.toBe(before.sessionId);

    await other.request("/api/push/subscription", {
      method: "PUT",
      json: { ...body, language: "en" },
    });
    expect(subscriptions(t)).toEqual([
      expect.objectContaining({ userId: userId(t, ola.email), endpoint: body.endpoint }),
    ]);
  });

  it("deletes the user's own subscription, and answers the same for another user's without deleting it", async () => {
    const push = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: allowed, push });
    const phone = await signedIn(t, kari);
    const other = await signedIn(t, ola);
    const mine = subscriptionBody();
    const theirs = subscriptionBody();
    await phone.request("/api/push/subscription", { method: "PUT", json: mine });
    await other.request("/api/push/subscription", { method: "PUT", json: theirs });

    const foreign = await phone.request("/api/push/subscription", {
      method: "DELETE",
      json: { endpoint: theirs.endpoint },
    });
    expect(foreign.status).toBe(204);
    expect(subscriptions(t)).toHaveLength(2);

    const own = await phone.request("/api/push/subscription", {
      method: "DELETE",
      json: { endpoint: mine.endpoint },
    });
    expect(own.status).toBe(204);
    expect(subscriptions(t).map((row) => row.endpoint)).toEqual([theirs.endpoint]);
  });

  it("deletes the session's subscriptions when the device signs out (FR-030)", async () => {
    const push = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: allowed, push });
    const phone = await signedIn(t, kari);
    const laptop = await signedIn(t, kari);
    await phone.request("/api/push/subscription", { method: "PUT", json: subscriptionBody() });
    await laptop.request("/api/push/subscription", { method: "PUT", json: subscriptionBody() });
    expect(subscriptions(t)).toHaveLength(2);
    expect((await phone.request("/api/auth/sign-out", { method: "POST", json: {} })).status).toBe(
      200,
    );
    expect(subscriptions(t)).toHaveLength(1);
  });

  it("refuses invalid bodies without echoing them", async () => {
    const push = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: allowed, push });
    const phone = await signedIn(t, kari);
    const body = subscriptionBody();
    for (const json of [
      { ...body, endpoint: "http://push.example.com/x" },
      { ...body, userId: "someone" },
      { ...body, keys: { ...body.keys, auth: "short" } },
    ]) {
      const res = await phone.request("/api/push/subscription", { method: "PUT", json });
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain(body.keys.p256dh);
    }
    expect(subscriptions(t)).toEqual([]);
  });

  it("answers 401 without a session, and refuses a request from another origin", async () => {
    const push = testPushSender();
    const t = createTestApp(fake(), { allowedEmails: allowed, push });
    const anonymous = t.browser();
    expect((await anonymous.request("/api/push")).status).toBe(401);
    expect(
      (
        await anonymous.request("/api/push/subscription", {
          method: "PUT",
          json: subscriptionBody(),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await anonymous.request("/api/push/subscription", {
          method: "DELETE",
          json: { endpoint: "https://push.example.com/x" },
        })
      ).status,
    ).toBe(401);

    const phone = await signedIn(t, kari);
    const foreign = await phone.request("/api/push/subscription", {
      method: "PUT",
      json: subscriptionBody(),
      headers: { origin: "https://evil.example" },
    });
    expect(foreign.status).toBe(403);
    expect(subscriptions(t)).toEqual([]);
  });
});
