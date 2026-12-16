import { act, renderHook } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createI18n } from "../src/i18n";
import {
  hiddenAfterClose,
  installHiddenMs,
  installStorageKey,
  useInstallPrompt,
} from "../src/install/use-install-prompt";
import {
  agents,
  fakeAppleDevice,
  fakeDisplayMode,
  offerInstall,
  resetInstallTest,
} from "./install-support";

const day = 24 * 60 * 60 * 1000;

async function wrapper() {
  const i18n = await createI18n(["en"]);
  return ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
  );
}

async function hook() {
  return renderHook(() => useInstallPrompt(), { wrapper: await wrapper() });
}

const closedAgo = (key: "cardClosedAt" | "guideClosedAt", ago: number) =>
  localStorage.setItem(installStorageKey, JSON.stringify({ [key]: Date.now() - ago }));

beforeEach(() => resetInstallTest());
afterEach(() => resetInstallTest());

describe("useInstallPrompt: prompt and none (US2, research R2)", () => {
  it("is none without a kept event", async () => {
    const { result } = await hook();
    expect(result.current.mode).toBe("none");
    expect(result.current.showCard).toBe(false);
    expect(await result.current.install()).toBeNull();
  });

  it("is prompt once the browser fires beforeinstallprompt, and keeps it from the mini bar", async () => {
    const { result } = await hook();
    const event = offerInstall();
    expect(event.defaultPrevented).toBe(true);
    expect(result.current.mode).toBe("prompt");
    expect(result.current.showCard).toBe(true);
  });

  it("keeps an event that came before the hook was mounted", async () => {
    offerInstall();
    const { result } = await hook();
    expect(result.current.mode).toBe("prompt");
  });

  it("asks the browser, and clears the event once accepted", async () => {
    const { result } = await hook();
    const event = offerInstall("accepted");
    let outcome: string | null = null;
    await act(async () => {
      outcome = await result.current.install();
    });
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(outcome).toBe("accepted");
    expect(result.current.mode).toBe("none");
    expect(localStorage.getItem(installStorageKey)).toBeNull();
  });

  it("clears the event and closes the card when dismissed", async () => {
    const { result } = await hook();
    offerInstall("dismissed");
    await act(async () => {
      await result.current.install();
    });
    expect(result.current.mode).toBe("none");
    expect(JSON.parse(localStorage.getItem(installStorageKey)!).cardClosedAt).toBeTypeOf("number");
  });

  it("clears the event when the app is installed from the address bar", async () => {
    const { result } = await hook();
    offerInstall();
    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    expect(result.current.mode).toBe("none");
  });
});

describe("the 14 days (FR-005, FR-007, data-model.md)", () => {
  it("hides the card for 14 days after it was closed, and shows it again after", async () => {
    offerInstall();
    closedAgo("cardClosedAt", installHiddenMs - 1000);
    expect((await hook()).result.current.showCard).toBe(false);
    closedAgo("cardClosedAt", installHiddenMs);
    expect((await hook()).result.current.showCard).toBe(true);
  });

  it("closing sets the time, and the card goes", async () => {
    offerInstall();
    const { result } = await hook();
    act(() => result.current.closeCard());
    expect(result.current.showCard).toBe(false);
    expect(JSON.parse(localStorage.getItem(installStorageKey)!).cardClosedAt).toBeTypeOf("number");
  });

  it("keeps the card closed when the closing time is in the future, a clock moved back", async () => {
    offerInstall();
    localStorage.setItem(installStorageKey, JSON.stringify({ cardClosedAt: Date.now() + 5 * day }));
    expect((await hook()).result.current.showCard).toBe(false);
  });

  it("counts a broken stored value as absent", async () => {
    offerInstall();
    for (const broken of ["not json", '{"cardClosedAt":"yesterday"}', "[]", "null"]) {
      localStorage.setItem(installStorageKey, broken);
      expect((await hook()).result.current.showCard).toBe(true);
    }
  });

  it("keeps the card and the guide apart", () => {
    expect(hiddenAfterClose(undefined)).toBe(false);
    expect(hiddenAfterClose(Date.now() - day)).toBe(true);
  });
});

describe("useInstallPrompt: apple (US3, research R3)", () => {
  it("is apple on an iPhone, and on an iPad that asks for desktop pages", async () => {
    fakeAppleDevice(agents.safari26);
    expect((await hook()).result.current.mode).toBe("apple");
    resetInstallTest();
    fakeAppleDevice(agents.ipadDesktop, 5);
    expect((await hook()).result.current.mode).toBe("apple");
  });

  it("shows the guide, and hides it for 14 days after it was closed", async () => {
    fakeAppleDevice(agents.safari26);
    expect((await hook()).result.current.showGuide).toBe(true);
    closedAgo("guideClosedAt", day);
    expect((await hook()).result.current.showGuide).toBe(false);
    closedAgo("guideClosedAt", installHiddenMs);
    expect((await hook()).result.current.showGuide).toBe(true);
  });

  it("does not show the card on an iPhone", async () => {
    fakeAppleDevice(agents.safari26);
    expect((await hook()).result.current.showCard).toBe(false);
  });
});

describe("useInstallPrompt: installed (US4, research R4)", () => {
  it.each(["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"])(
    "is installed in display mode %s, even with a kept event or an iPhone agent",
    async (mode) => {
      fakeDisplayMode(mode);
      offerInstall();
      fakeAppleDevice(agents.safari26);
      const { result } = await hook();
      expect(result.current.mode).toBe("installed");
      expect(result.current.showCard).toBe(false);
      expect(result.current.showGuide).toBe(false);
    },
  );

  it("is installed when navigator.standalone is true", async () => {
    fakeAppleDevice(agents.safari26);
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    expect((await hook()).result.current.mode).toBe("installed");
  });

  it("follows a change of the display mode", async () => {
    const display = fakeDisplayMode(null);
    offerInstall();
    const { result } = await hook();
    expect(result.current.mode).toBe("prompt");
    display.set("standalone");
    expect(result.current.mode).toBe("installed");
    display.set(null);
    expect(result.current.mode).toBe("prompt");
  });
});
