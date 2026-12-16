import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appleBrowser,
  isAppleMobile,
  isInstalled,
  onInstalledChange,
  platformOf,
} from "../src/install/platform";
import { agents } from "./install-support";

function stubAgent(userAgent: string, maxTouchPoints?: number) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  if (maxTouchPoints !== undefined) {
    Object.defineProperty(navigator, "maxTouchPoints", {
      configurable: true,
      value: maxTouchPoints,
    });
  }
}

function stubDisplayMode(active: string | null) {
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: active !== null && query === `(display-mode: ${active})`,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return listeners;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (navigator as { maxTouchPoints?: unknown }).maxTouchPoints;
  delete (navigator as { standalone?: unknown }).standalone;
});

describe("isInstalled (research R4)", () => {
  it.each(["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"])(
    "is true in display mode %s",
    (mode) => {
      stubDisplayMode(mode);
      expect(isInstalled()).toBe(true);
    },
  );

  it("is false in a browser tab", () => {
    stubDisplayMode("browser");
    expect(isInstalled()).toBe(false);
  });

  it("is true when navigator.standalone is true, as on iPhone", () => {
    stubDisplayMode(null);
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    expect(isInstalled()).toBe(true);
  });

  it("is false without matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(isInstalled()).toBe(false);
  });
});

describe("onInstalledChange", () => {
  it("listens to the display modes and stops", () => {
    const listeners = stubDisplayMode(null);
    const listener = vi.fn();
    const stop = onInstalledChange(listener);
    expect(listeners.size).toBe(1);
    stop();
    expect(listeners.size).toBe(0);
  });
});

describe("isAppleMobile and platformOf", () => {
  it("recognizes an iPhone", () => {
    stubAgent(agents.safari26);
    expect(isAppleMobile()).toBe(true);
    expect(platformOf()).toBe("ios");
  });

  it("recognizes an iPad that asks for desktop pages by its touch points", () => {
    stubAgent(agents.ipadDesktop, 5);
    expect(isAppleMobile()).toBe(true);
    expect(platformOf()).toBe("ios");
  });

  it("does not take a Mac without touch for an iPad", () => {
    stubAgent(agents.ipadDesktop, 0);
    expect(isAppleMobile()).toBe(false);
    expect(platformOf()).toBe("desktop");
  });

  it("recognizes Android and a Windows computer", () => {
    stubAgent(agents.android);
    expect(platformOf()).toBe("android");
    stubAgent(agents.windows);
    expect(platformOf()).toBe("desktop");
  });

  it("gives other for an unknown agent", () => {
    stubAgent("SomethingElse/1.0");
    expect(platformOf()).toBe("other");
  });
});

describe("appleBrowser (research R3)", () => {
  it.each([
    [agents.safari26, "safari26"],
    [agents.safari18, "safari"],
    [agents.chromeIos, "chrome-edge"],
    [agents.edgeIos, "chrome-edge"],
    [agents.firefoxIos, "other"],
    ["SomethingElse/1.0", "other"],
  ])("tells %#", (agent, expected) => {
    stubAgent(agent);
    expect(appleBrowser()).toBe(expected);
  });
});
