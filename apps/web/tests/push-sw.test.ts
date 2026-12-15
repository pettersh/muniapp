// @vitest-environment node
import { translations } from "@muni/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The push script (feature 6 contracts/service-worker.md), run in a fake service worker scope.
 */

type Listener = (event: unknown) => void;

function fakeScope(
  windows: Array<{ focus: () => Promise<void>; postMessage: (m: unknown) => void }>,
) {
  const listeners = new Map<string, Listener>();
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: {
      showNotification: vi.fn(async () => undefined),
      pushManager: { subscribe: vi.fn() },
    },
    clients: {
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async () => undefined),
    },
  };
  return { scope, listeners };
}

async function load(windows: Parameters<typeof fakeScope>[0] = []) {
  const fake = fakeScope(windows);
  vi.stubGlobal("self", fake.scope);
  vi.resetModules();
  await import("../src/push-sw");
  return fake;
}

/** Fires an event and waits for what it passed to waitUntil. */
async function fire(listeners: Map<string, Listener>, type: string, event: object) {
  let waited: Promise<unknown> = Promise.resolve();
  listeners.get(type)!({ ...event, waitUntil: (p: Promise<unknown>) => (waited = p) });
  await waited;
}

const payload = {
  kind: "reminder",
  title: "Buy milk",
  body: "Groceries",
  tag: "reminder:t1",
  url: "/lists/l1/tasks/t1",
  lang: "en",
};

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.spyOn(navigator, "language", "get").mockReturnValue("nb-NO");
});

describe("push", () => {
  it("shows the payload's title, body, tag and path", async () => {
    const { scope, listeners } = await load();
    await fire(listeners, "push", { data: { json: () => payload } });
    expect(scope.registration.showNotification).toHaveBeenCalledWith("Buy milk", {
      body: "Groceries",
      tag: "reminder:t1",
      lang: "en",
      data: { url: "/lists/l1/tasks/t1" },
    });
  });

  it.each([
    ["no data", null],
    ["broken JSON", { json: () => JSON.parse("{") }],
    ["missing fields", { json: () => ({ title: "x" }) }],
  ])("shows the fallback in the device's language for %s", async (_, data) => {
    const { scope, listeners } = await load();
    await fire(listeners, "push", { data });
    expect(scope.registration.showNotification).toHaveBeenCalledWith(
      translations.nb["notification.title"],
      {
        body: translations.nb["notification.fallback"],
        lang: "nb",
        data: { url: "/" },
      },
    );
  });

  it("opens / for a payload whose path is not the app's", async () => {
    const { scope, listeners } = await load();
    await fire(listeners, "push", {
      data: { json: () => ({ ...payload, url: "https://example.com/" }) },
    });
    expect(scope.registration.showNotification).toHaveBeenCalledWith(
      "Buy milk",
      expect.objectContaining({ data: { url: "/" } }),
    );
  });
});

describe("notificationclick", () => {
  it("focuses an open window and posts the path to it", async () => {
    const window = { focus: vi.fn(async () => undefined), postMessage: vi.fn() };
    const { scope, listeners } = await load([window]);
    const close = vi.fn();
    await fire(listeners, "notificationclick", {
      notification: { close, data: { url: "/lists/l1/tasks/t1" } },
    });
    expect(close).toHaveBeenCalled();
    expect(window.focus).toHaveBeenCalled();
    expect(window.postMessage).toHaveBeenCalledWith({
      type: "muni:navigate",
      url: "/lists/l1/tasks/t1",
    });
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  it("opens a new window when none is open", async () => {
    const { scope, listeners } = await load();
    await fire(listeners, "notificationclick", {
      notification: { close: vi.fn(), data: { url: "/lists/l1/tasks/t1" } },
    });
    expect(scope.clients.openWindow).toHaveBeenCalledWith("/lists/l1/tasks/t1");
  });

  it.each(["https://example.com/", "//example.com/", undefined])("opens / for %s", async (url) => {
    const { scope, listeners } = await load();
    await fire(listeners, "notificationclick", { notification: { close: vi.fn(), data: { url } } });
    expect(scope.clients.openWindow).toHaveBeenCalledWith("/");
  });
});

describe("the script", () => {
  it("has no imports, so the built file is plain code for importScripts", async () => {
    const fs = await import("node:fs");
    const source = fs.readFileSync(new URL("../src/push-sw.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\bimport\(/);
  });
});
