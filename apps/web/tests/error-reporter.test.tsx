import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, OfflineError } from "../src/api";
import {
  errorQueueKey,
  errorQueueMax,
  readQueue,
  reportError,
  sendQueue,
  startErrorReporter,
} from "../src/errors/reporter";

// The error reporter (feature 8 US8, contracts/error-reports.md; data-model.md Queued error
// reports.key and Queued error reports.queuedAt).

const day = 24 * 60 * 60 * 1000;
let stop: (() => void) | undefined;
let fetchMock: ReturnType<typeof vi.fn>;

function answer(status: number | "network") {
  fetchMock.mockImplementation(async () => {
    if (status === "network") throw new TypeError("Failed to fetch");
    return new Response(null, { status });
  });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function appError(message: string, name = "TypeError") {
  const error = new Error(message);
  error.name = name;
  error.stack = `${name}: ${message}\n    at f (${location.origin}/assets/index-abc.js:10:20)\n    at g (${location.origin}/assets/vendor.js:1:1)`;
  return error;
}

function throwFromApp(error: Error, filename = `${location.origin}/assets/index-abc.js`) {
  window.dispatchEvent(new ErrorEvent("error", { error, message: error.message, filename }));
}

function rejectWith(reason: unknown) {
  window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
}

// jsdom reports an error event nobody prevented as an uncaught error of the test run. The tests
// throw on purpose, so a listener added first marks each one as seen.
const seen = (event: Event) => event.preventDefault();

beforeEach(() => {
  window.addEventListener("error", seen);
  localStorage.clear();
  fetchMock = vi.fn();
  answer(202);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  window.removeEventListener("error", seen);
  stop?.();
  stop = undefined;
  await flush();
  vi.unstubAllGlobals();
});

const sentReports = (call = 0) => JSON.parse(fetchMock.mock.calls[call]![1].body).reports;

describe("what the reporter catches", () => {
  it("catches an uncaught error from the app's own file", async () => {
    answer("network");
    stop = startErrorReporter();
    throwFromApp(appError("Cannot read properties of undefined (reading 'title')"));
    const [report] = readQueue();
    expect(report).toMatchObject({
      source: "error",
      kind: "TypeError",
      message: "Cannot read properties of undefined (reading ‹text›)",
      frame: "index-abc.js:10:20",
      route: "/",
      installed: false,
      count: 1,
    });
    expect(["ios", "android", "desktop", "other"]).toContain(report!.platform);
  });

  it("catches a promise that failed and nothing handled", () => {
    answer("network");
    stop = startErrorReporter();
    rejectWith(appError("boom", "RangeError"));
    expect(readQueue()[0]).toMatchObject({ source: "rejection", kind: "RangeError" });
  });

  it("ignores errors from other origins, and errors without a file", () => {
    stop = startErrorReporter();
    throwFromApp(appError("x"), "https://extension.example/script.js");
    throwFromApp(appError("x"), "");
    expect(readQueue()).toEqual([]);
  });

  it("ignores ResizeObserver loop, and errors the app already handles", () => {
    stop = startErrorReporter();
    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "ResizeObserver loop completed with undelivered notifications.",
        filename: `${location.origin}/assets/index-abc.js`,
      }),
    );
    rejectWith(new OfflineError("No connection"));
    rejectWith(new ApiError(500, null));
    expect(readQueue()).toEqual([]);
  });

  it("stops listening when stopped", () => {
    stop = startErrorReporter();
    stop();
    stop = undefined;
    throwFromApp(appError("x"));
    expect(readQueue()).toEqual([]);
  });

  it("does not throw, nor report, when its own work fails", () => {
    stop = startErrorReporter();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => throwFromApp(appError("x"))).not.toThrow();
    vi.restoreAllMocks();
  });
});

describe("what a report holds", () => {
  it("scrubs the message, and keeps the route as a pattern", () => {
    answer("network");
    history.pushState({}, "", "/lists/1b0c3a4e-5f60-4718-8a9b-0c1d2e3f4a5b/tasks?x=1");
    stop = startErrorReporter();
    throwFromApp(appError("Failed for ola@example.com with 12345678 at https://x.example/y"));
    const [report] = readQueue();
    expect(report!.message).toBe("Failed for ‹email› with ‹n› at ‹url›");
    expect(report!.route).toBe("/lists/:id/tasks");
    history.pushState({}, "", "/");
  });

  it("merges repeats by key into count and lastAt", () => {
    answer("network");
    reportError("error", appError("same"), 1_000);
    reportError("error", appError("same"), 2_000);
    reportError("error", appError("other"), 3_000);
    const queue = readQueue(3_000);
    expect(queue).toHaveLength(2);
    expect(queue[0]).toMatchObject({ count: 2, firstAt: 1_000, lastAt: 2_000, queuedAt: 1_000 });
    expect(queue[1]).toMatchObject({ count: 1 });
  });
});

describe("the queue", () => {
  it("keeps at most 50 reports, dropping the oldest", () => {
    answer("network");
    for (let i = 0; i < errorQueueMax + 5; i++) reportError("error", appError(`e${i}`), 1_000 + i);
    const queue = readQueue(2_000);
    expect(queue).toHaveLength(errorQueueMax);
    expect(queue[0]!.message).toBe("e5");
  });

  it("drops reports older than 7 days", () => {
    answer("network");
    const now = Date.now();
    reportError("error", appError("old"), now - 8 * day);
    reportError("error", appError("new"), now);
    expect(readQueue(now).map((report) => report.message)).toEqual(["new"]);
  });

  it("ignores something in the storage that is not a queue", () => {
    localStorage.setItem(errorQueueKey, "not json");
    expect(readQueue()).toEqual([]);
    localStorage.setItem(errorQueueKey, JSON.stringify({ a: 1 }));
    expect(readQueue()).toEqual([]);
  });
});

describe("sending", () => {
  it("sends at start, without the queue's own fields", async () => {
    answer("network");
    reportError("error", appError("early"));
    await flush();
    answer(202);
    stop = startErrorReporter();
    await flush();
    expect(fetchMock).toHaveBeenCalled();
    const [report] = sentReports();
    expect(report).toMatchObject({ kind: "TypeError", message: "early" });
    expect(report).not.toHaveProperty("key");
    expect(report).not.toHaveProperty("queuedAt");
    expect(readQueue()).toEqual([]);
  });

  it("sends right after a new report", async () => {
    stop = startErrorReporter();
    await flush();
    fetchMock.mockClear();
    throwFromApp(appError("fresh"));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readQueue()).toEqual([]);
  });

  it("sends when the device comes online", async () => {
    answer("network");
    stop = startErrorReporter();
    throwFromApp(appError("offline"));
    await flush();
    expect(readQueue()).toHaveLength(1);
    answer(202);
    window.dispatchEvent(new Event("online"));
    await flush();
    expect(readQueue()).toEqual([]);
  });

  it("keeps the batch on a network failure, and on another server answer", async () => {
    answer("network");
    reportError("error", appError("a"));
    await flush();
    answer(500);
    await sendQueue();
    expect(readQueue()).toHaveLength(1);
  });

  it.each([[400], [429]])("drops the batch on %s, and never retries it", async (status) => {
    answer(status);
    reportError("error", appError("a"));
    await flush();
    expect(readQueue()).toEqual([]);
    fetchMock.mockClear();
    await sendQueue();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends in batches of 10", async () => {
    answer("network");
    for (let i = 0; i < 25; i++) reportError("error", appError(`e${i}`));
    await flush();
    answer(202);
    fetchMock.mockClear();
    await sendQueue();
    expect(fetchMock.mock.calls.map((_, call) => sentReports(call).length)).toEqual([10, 10, 5]);
  });

  it("never changes what the user sees: no offline state, no throw", async () => {
    answer("network");
    await expect(sendQueue()).resolves.toBeUndefined();
    reportError("error", appError("a"));
    await expect(sendQueue()).resolves.toBeUndefined();
  });
});
