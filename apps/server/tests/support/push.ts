import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { generateVAPIDKeys } from "web-push";
import * as schema from "../../src/db/schema.js";
import { PushSender } from "../../src/push/send.js";
import { ReminderSender } from "../../src/reminders/sender.js";
import { deviceKeys, type DeviceKeys } from "./fake-push-service.js";
import type { TestApp } from "./fake-microsoft.js";
import { userId } from "./sync.js";

/** A push sender with keys made at run time, so the secret scan never finds one in the repo. */
export function testPushSender(options: { maxInFlight?: number; timeoutMs?: number } = {}) {
  const keys = generateVAPIDKeys();
  return new PushSender(
    {
      mode: "configured",
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      subject: "https://muni.example.com",
    },
    options,
  );
}

/** A browser's subscription body, with an endpoint at a real push service's address. */
export function subscriptionBody(language: "nb" | "en" = "en", endpoint?: string) {
  const keys = deviceKeys();
  return {
    endpoint: endpoint ?? `https://push.example.com/send/${randomUUID()}`,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    language,
  };
}

/**
 * Saves a subscription to the fake push service for the user's newest session, as `PUT
 * /api/push/subscription` would. The route accepts only `https:` endpoints; the fake is `http:`, so
 * the row is written directly. Returns the device's keys, to decrypt what it receives.
 */
export function subscribeDevice(
  t: TestApp,
  email: string,
  push: PushSender,
  endpoint: string,
  language: "nb" | "en" = "en",
): DeviceKeys & { id: string } {
  const user = userId(t, email);
  const session = t.db
    .select({ id: schema.session.id })
    .from(schema.session)
    .where(eq(schema.session.userId, user))
    .orderBy(desc(schema.session.createdAt))
    .get();
  if (!session) throw new Error("The user has no session");
  const keys = deviceKeys();
  const id = randomUUID();
  t.db
    .insert(schema.pushSubscription)
    .values({
      id,
      userId: user,
      sessionId: session.id,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      language,
      vapidKey: push.vapidKey!,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })
    .run();
  return { ...keys, id };
}

/** A reminder sender on the test app's database, with its clock in the test's hands. */
export function testReminderSender(t: TestApp, push: PushSender, clock: { now: number }) {
  return new ReminderSender({
    db: t.db,
    gate: t.gate,
    push,
    logger: t.logger,
    now: () => clock.now,
  });
}
