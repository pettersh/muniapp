import { translations } from "@muni/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { getMeta, setMeta } from "../src/store/db";
import { claimLocalCopy } from "../src/store/owner";
import { fakePushBrowser, serverKey } from "./push-support";
import { emptyPage } from "./store-support";
import {
  current,
  expectNoAxeViolations,
  json,
  kari,
  mockApi,
  renderApp,
  type Call,
} from "./support";

const en = translations.en;

/** The settings page's server, with `GET /api/push` answering `publicKey` and `devices`. */
function api(
  push: { publicKey: string | null; devices: number } | "offline" = {
    publicKey: serverKey,
    devices: 0,
  },
): Call[] {
  return mockApi({
    "GET /api/me": json(kari),
    "GET /api/sync/pull": push === "offline" ? () => "offline" : json(emptyPage()),
    "GET /api/push": push === "offline" ? () => "offline" : json(push),
    "PUT /api/push/subscription": () => new Response(null, { status: 204 }),
    "DELETE /api/push/subscription": () => new Response(null, { status: 204 }),
    "POST /api/auth/sign-out": json({ success: true }),
  });
}

async function stateText() {
  const node = await screen.findByTestId("notifications-state");
  return { state: node.dataset.state, text: node.textContent };
}

describe("the Notifications card (feature 6 contracts/screens.md)", () => {
  it("sits between Lists and Sync, with its heading", async () => {
    fakePushBrowser();
    api();
    await renderApp("/settings");
    await screen.findByTestId("notifications-state");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    const at = headings.indexOf(en["notifications.heading"]);
    expect(headings[at - 1]).toBe(en["settings.lists"]);
    expect(headings[at + 1]).toBe(en["settings.sync"]);
  });

  it("says so when the server has no keys, with no button", async () => {
    fakePushBrowser();
    api({ publicKey: null, devices: 0 });
    await renderApp("/settings");
    await waitFor(async () => expect((await stateText()).state).toBe("notConfigured"));
    expect((await stateText()).text).toBe(en["notifications.state.notConfigured"]);
    expect(screen.queryByRole("button", { name: en["notifications.turnOn"] })).toBeNull();
  });

  it("tells an iPhone user to add Muni to the home screen", async () => {
    fakePushBrowser({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
    api();
    await renderApp("/settings");
    expect(await stateText()).toEqual({
      state: "needsHomeScreen",
      text: en["notifications.state.needsHomeScreen"],
    });
  });

  it("says when the browser cannot show notifications", async () => {
    api();
    await renderApp("/settings");
    expect((await stateText()).state).toBe("unsupported");
    expect(screen.queryByRole("button", { name: en["notifications.turnOn"] })).toBeNull();
  });

  it("explains how to allow blocked notifications, with no button", async () => {
    fakePushBrowser({ permission: "denied" });
    api();
    await renderApp("/settings");
    expect(await stateText()).toEqual({
      state: "blocked",
      text: en["notifications.state.blocked"],
    });
    expect(screen.queryByRole("button", { name: en["notifications.turnOn"] })).toBeNull();
  });

  it("turns them on with the button, says so, and then offers to turn them off", async () => {
    const browser = fakePushBrowser();
    const calls = api({ publicKey: serverKey, devices: 0 });
    await renderApp("/settings");
    expect((await stateText()).state).toBe("off");
    expect(browser.requestPermission).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: en["notifications.turnOn"] }));
    await waitFor(async () => expect((await stateText()).state).toBe("on"));
    expect(browser.requestPermission).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => c.method === "PUT" && c.path === "/api/push/subscription")).toBe(true);
    expect(await getMeta("notifications")).toBe("on");
    await waitFor(() =>
      expect(document.body.textContent).toContain(en["notifications.announce.on"]),
    );
    await userEvent.click(screen.getByRole("button", { name: en["notifications.turnOff"] }));
    await waitFor(async () => expect((await stateText()).state).toBe("off"));
    await waitFor(() =>
      expect(document.body.textContent).toContain(en["notifications.announce.off"]),
    );
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    expect(await expectNoAxeViolations()).toEqual([]);
  });

  it("says when the question was answered no", async () => {
    fakePushBrowser({ answer: "denied" });
    api();
    await renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: en["notifications.turnOn"] }));
    await waitFor(async () => expect((await stateText()).state).toBe("blocked"));
    expect(document.body.textContent).toContain(en["notifications.announce.blocked"]);
  });

  it("disables the button offline, with the reason linked to it (FR-006)", async () => {
    fakePushBrowser();
    await claimLocalCopy(kari);
    await setMeta("push", { publicKey: serverKey, devices: 0, at: 1 });
    api("offline");
    await renderApp("/settings");
    const button = await screen.findByRole("button", { name: en["notifications.turnOn"] });
    await waitFor(() =>
      expect(
        button.getAttribute("aria-disabled") ?? button.getAttribute("disabled"),
      ).not.toBeNull(),
    );
    const reason = screen.getByText(en["notifications.offline"]);
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
  });

  it("says how many of the user's devices have them on", async () => {
    fakePushBrowser();
    api({ publicKey: serverKey, devices: 2 });
    await renderApp("/settings");
    expect(await screen.findByText("Notifications are on on 2 of your devices")).toBeTruthy();
  });

  it("ends this device's subscription when the user signs out", async () => {
    const browser = fakePushBrowser();
    api();
    await renderApp("/settings");
    await userEvent.click(await screen.findByRole("button", { name: en["notifications.turnOn"] }));
    await waitFor(() => expect(browser.subscription).not.toBeNull());
    await userEvent.click(screen.getByRole("button", { name: en["settings.signOut"] }));
    await waitFor(() => expect(current.location).toBe("/sign-in"));
    expect(browser.subscription).toBeNull();
  });
});
