import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { notificationState, readSupport, type DeviceSupport } from "../src/notifications/support";
import { keyBytes, refreshSubscription, turnOff, turnOn } from "../src/notifications/subscribe";
import { db, getMeta, setMeta } from "../src/store/db";
import { fakePushBrowser, serverKey } from "./push-support";
import { ownedBy } from "./store-support";
import { mockApi, type Call } from "./support";

const able: DeviceSupport = {
  serviceWorker: true,
  pushManager: true,
  notification: true,
  appleMobile: false,
  standalone: false,
  permission: "default",
};
const state = (
  support: Partial<DeviceSupport>,
  extra: { turnedOn?: boolean; subscribed?: boolean; publicKey?: string | null } = {},
) =>
  notificationState({
    publicKey: "publicKey" in extra ? extra.publicKey : serverKey,
    support: { ...able, ...support },
    turnedOn: extra.turnedOn ?? false,
    subscribed: extra.subscribed ?? false,
  });

describe("notificationState (feature 6 research R12)", () => {
  it("is notConfigured when the server has no key, before anything else", () => {
    expect(state({ notification: false }, { publicKey: null })).toBe("notConfigured");
  });

  it("asks for the home screen on an iPhone or iPad not started from it", () => {
    expect(state({ appleMobile: true })).toBe("needsHomeScreen");
    expect(state({ appleMobile: true, standalone: true, pushManager: false })).toBe(
      "needsHomeScreen",
    );
    expect(state({ appleMobile: true, standalone: true })).toBe("off");
  });

  it("is unsupported without a service worker, PushManager or Notification", () => {
    expect(state({ serviceWorker: false })).toBe("unsupported");
    expect(state({ pushManager: false })).toBe("unsupported");
    expect(state({ notification: false })).toBe("unsupported");
  });

  it("is blocked when permission is denied", () => {
    expect(state({ permission: "denied" }, { turnedOn: true, subscribed: true })).toBe("blocked");
  });

  it("is on only with permission, a subscription and the device's choice", () => {
    expect(state({ permission: "granted" }, { turnedOn: true, subscribed: true })).toBe("on");
    expect(state({ permission: "granted" }, { turnedOn: false, subscribed: true })).toBe("off");
    expect(state({ permission: "granted" }, { turnedOn: true, subscribed: false })).toBe("off");
    expect(state({ permission: "default" }, { turnedOn: true, subscribed: true })).toBe("off");
  });

  it("reads an iPad that reports itself as a Mac with touch as an iPad", () => {
    fakePushBrowser({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
      maxTouchPoints: 5,
    });
    expect(readSupport().appleMobile).toBe(true);
  });

  it("reads the faked browser's abilities", () => {
    fakePushBrowser({ permission: "granted", standalone: true });
    expect(readSupport()).toMatchObject({
      serviceWorker: true,
      pushManager: true,
      notification: true,
      standalone: true,
      permission: "granted",
    });
  });
});

function pushApi(publicKey: string | null = serverKey) {
  return mockApi({
    "GET /api/push": () => Response.json({ publicKey, devices: 1 }),
    "PUT /api/push/subscription": () => new Response(null, { status: 204 }),
    "DELETE /api/push/subscription": () => new Response(null, { status: 204 }),
  });
}
const sent = (calls: Call[], method: string) =>
  calls.filter((call) => call.method === method && call.path === "/api/push/subscription");

describe("turning notifications on and off", () => {
  it("asks, subscribes with the server's key, saves the subscription and remembers it", async () => {
    await ownedBy();
    const browser = fakePushBrowser();
    const calls = pushApi();
    expect(await turnOn("nb")).toBe("on");
    expect(browser.requestPermission).toHaveBeenCalledTimes(1);
    expect(browser.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(serverKey),
    });
    expect(sent(calls, "PUT")[0]!.body).toEqual({
      endpoint: browser.subscription!.endpoint,
      keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) },
      language: "nb",
    });
    expect(await getMeta("notifications")).toBe("on");
    expect(await getMeta("push")).toMatchObject({ publicKey: serverKey, devices: 1 });
  });

  it("subscribes nothing when the question is answered no", async () => {
    await ownedBy();
    const browser = fakePushBrowser({ answer: "denied" });
    const calls = pushApi();
    expect(await turnOn("en")).toBe("blocked");
    expect(browser.subscribe).not.toHaveBeenCalled();
    expect(sent(calls, "PUT")).toEqual([]);
    expect(await getMeta("notifications")).toBeUndefined();
  });

  it("ends the subscription and tells the server", async () => {
    await ownedBy();
    const browser = fakePushBrowser();
    const calls = pushApi();
    await turnOn("en");
    const { endpoint } = browser.subscription!;
    await turnOff();
    expect(browser.subscription).toBeNull();
    expect(sent(calls, "DELETE")[0]!.body).toEqual({ endpoint });
    expect(await getMeta("notifications")).toBe("off");
  });

  it("turns off offline too, without the server", async () => {
    await ownedBy();
    const browser = fakePushBrowser();
    pushApi();
    await turnOn("en");
    mockApi({ "DELETE /api/push/subscription": () => "offline", "GET /api/push": () => "offline" });
    await turnOff();
    expect(browser.subscription).toBeNull();
    expect(await getMeta("notifications")).toBe("off");
  });

  it("sends the subscription again at start, and subscribes again when the key changed", async () => {
    await ownedBy();
    const browser = fakePushBrowser();
    pushApi();
    await turnOn("en");
    const first = browser.subscription!.endpoint;

    const calls = pushApi();
    await refreshSubscription("en");
    expect(sent(calls, "PUT")[0]!.body).toMatchObject({ endpoint: first });

    const otherKey = serverKey.slice(0, -2) + "AA";
    const later = pushApi(otherKey);
    await refreshSubscription("en");
    expect(browser.subscribe).toHaveBeenCalledTimes(2);
    expect(browser.subscription!.endpoint).not.toBe(first);
    expect(sent(later, "PUT")[0]!.body).toMatchObject({ endpoint: browser.subscription!.endpoint });
  });

  it("sends nothing at start when the user did not turn them on here", async () => {
    await ownedBy();
    fakePushBrowser({ permission: "granted" });
    const calls = pushApi();
    await setMeta("notifications", "off");
    await refreshSubscription("en");
    expect(calls).toEqual([]);
    expect(await db.meta.get("push")).toBeUndefined();
  });
});

describe("asking for permission (FR-001)", () => {
  it("happens only in turnOn: no other module calls requestPermission", () => {
    const root = path.resolve(__dirname, "../src");
    const callers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          /\.(ts|tsx)$/.test(entry.name) &&
          fs.readFileSync(full, "utf8").includes("requestPermission(")
        ) {
          callers.push(path.relative(root, full));
        }
      }
    };
    walk(root);
    expect(callers).toEqual([path.join("notifications", "subscribe.ts")]);
    const source = fs.readFileSync(path.join(root, "notifications", "subscribe.ts"), "utf8");
    expect(source.match(/requestPermission\(/g)).toHaveLength(1);
  });
});
