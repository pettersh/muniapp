import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setMeta } from "../src/store/db";
import { liveOpen, startLive, stopLive } from "../src/store/live";
import * as sync from "../src/store/sync";
import { getSyncState } from "../src/store/sync";
import "./support";

class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readyState = FakeEventSource.CONNECTING;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(name: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  emit(name: string, data: unknown) {
    for (const listener of this.listeners.get(name) ?? []) {
      listener(new MessageEvent(name, { data: JSON.stringify(data) }));
    }
  }
  fail(closed: boolean) {
    this.readyState = closed ? FakeEventSource.CLOSED : FakeEventSource.CONNECTING;
    this.onerror?.();
  }
  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
}

let visibility: DocumentVisibilityState = "visible";
let online = true;
const last = () => FakeEventSource.instances.at(-1)!;
const open = () => FakeEventSource.instances.filter((s) => !s.closed);

function setVisible(value: DocumentVisibilityState) {
  visibility = value;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  FakeEventSource.instances = [];
  visibility = "visible";
  online = true;
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});

afterEach(() => {
  stopLive();
  vi.useRealTimers();
});

describe("the live client (feature 4 contracts/live-updates.md)", () => {
  it("opens one stream to /api/live while visible and online", () => {
    startLive();
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(last().url).toBe("/api/live");
    expect(liveOpen()).toBe(true);
  });

  it("does not open while offline or hidden, and opens when both change", () => {
    online = false;
    startLive();
    expect(FakeEventSource.instances).toHaveLength(0);
    online = true;
    window.dispatchEvent(new Event("online"));
    expect(open()).toHaveLength(1);
    setVisible("hidden");
    expect(open()).toHaveLength(0);
    setVisible("visible");
    expect(open()).toHaveLength(1);
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it("starts a sync at once for hello or changed above the device's version, and not below", async () => {
    const syncNow = vi.spyOn(sync, "syncNow").mockResolvedValue();
    await setMeta("version", 10);
    startLive();
    last().emit("hello", { version: 10 });
    await vi.waitFor(async () => expect((await db.meta.get("liveVersion"))?.value).toBe(10));
    expect(syncNow).not.toHaveBeenCalled();
    last().emit("changed", { version: 11 });
    await vi.waitFor(() => expect(syncNow).toHaveBeenCalledTimes(1));
  });

  it("starts a sync on an error, and reconnects with the back-off once the stream is closed", async () => {
    vi.useFakeTimers();
    const syncNow = vi.spyOn(sync, "syncNow").mockResolvedValue();
    startLive();
    last().fail(false);
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(FakeEventSource.instances).toHaveLength(1);
    last().fail(true);
    expect(syncNow).toHaveBeenCalledTimes(2);
    expect(open()).toHaveLength(0);
    vi.advanceTimersByTime(sync.retryDelay(1) - 1);
    expect(open()).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(open()).toHaveLength(1);
  });

  it("holds the Web Lock muni-live, so only one tab keeps a stream", async () => {
    const held: string[] = [];
    let release: (() => void) | undefined;
    vi.stubGlobal("navigator", {
      ...navigator,
      onLine: true,
      locks: {
        request: (name: string, _options: unknown, callback: () => Promise<void>) => {
          held.push(name);
          // Another tab holds the lock until `release` is called.
          return new Promise<void>((resolve) => {
            release = () => void callback().then(resolve);
          });
        },
      },
    });
    startLive();
    expect(held).toEqual(["muni-live"]);
    expect(FakeEventSource.instances).toHaveLength(0);
    release?.();
    await vi.waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
  });

  it("does not change the sync status", () => {
    const before = getSyncState();
    startLive();
    last().fail(true);
    expect(getSyncState().failing).toBe(before.failing);
  });
});
