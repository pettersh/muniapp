import { translations, type ReminderRow } from "@muni/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setMeta } from "../src/store/db";
import { listsApi, seed } from "./lists-support";
import { fakePushBrowser, serverKey } from "./push-support";
import { expectNoAxeViolations, json, renderApp } from "./support";

const en = translations.en;

/** Tuesday 15 December 2026, 10:20, in the machine's time zone. */
const now = new Date(2026, 11, 15, 10, 20).getTime();
const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

beforeEach(() => {
  // Only the clock is faked; timers run as usual.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.useRealTimers();
});

async function openTask(
  reminder?: Partial<ReminderRow>,
  push = { publicKey: serverKey, devices: 0 },
) {
  const api = listsApi({
    "GET /api/push": json(push),
    "PUT /api/push/subscription": () => new Response(null, { status: 204 }),
  });
  const [{ list, tasks }] = await seed([{ name: "Groceries", tasks: [{ title: "Milk" }] }]);
  const taskId = tasks[0]!.id;
  if (reminder) {
    await db.reminders.put({
      taskId,
      remindAt: local(15, 13),
      outcome: null,
      outcomeAt: null,
      updatedAt: 1,
      deletedAt: null,
      ...reminder,
    });
  }
  await renderApp(`/lists/${list.id}/tasks/${taskId}`);
  await screen.findByRole("heading", { level: 1, name: "Milk" });
  return { api, taskId };
}

const remindMe = () => screen.findByRole("button", { name: en["reminder.remindMe"] });

describe("the reminder picker (feature 6 contracts/screens.md)", () => {
  it("offers the quick picks with their times", async () => {
    await openTask();
    await userEvent.click(await remindMe());
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Later today, 14:00",
      "Tomorrow, Wed 09:00",
      "Next week, Mon 09:00",
      en["reminder.pick"],
    ]);
  });

  it("sets a reminder from a quick pick, writes it to the outbox and says when", async () => {
    const { api, taskId } = await openTask();
    await userEvent.click(await remindMe());
    await userEvent.click(await screen.findByRole("menuitem", { name: "Tomorrow, Wed 09:00" }));
    await waitFor(async () =>
      expect((await db.reminders.get(taskId))?.remindAt).toBe(local(16, 9)),
    );
    expect(document.body.textContent).toContain("Reminder set for Wednesday 16 December at 09:00");
    await waitFor(() =>
      expect(api.pushed()).toEqual([
        expect.objectContaining({ type: "reminder.set", taskId, remindAt: local(16, 9) }),
      ]),
    );
    expect(
      await screen.findByRole("button", {
        name: "Reminder: Wednesday 16 December at 09:00, change",
      }),
    ).toBeTruthy();
  });

  it("picks a date and time in the dialog, and refuses a time that has passed", async () => {
    const { taskId } = await openTask();
    await userEvent.click(await remindMe());
    await userEvent.click(await screen.findByRole("menuitem", { name: en["reminder.pick"] }));
    const dialog = await screen.findByRole("dialog", { name: en["reminder.pick"] });
    expect(within(dialog).getByTestId("reminder-when").textContent).toBe(
      "Wednesday 16 December at 09:00",
    );
    const save = within(dialog).getByRole("button", { name: en["reminder.save"] });
    expect(save.hasAttribute("disabled")).toBe(false);

    // Today at 09:00 has passed.
    await userEvent.click(
      within(dialog).getByRole("button", { name: /Tuesday, 15 December 2026/ }),
    );
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(true));
    expect(within(dialog).getByText(en["reminder.pastTime"]).id).toBe(
      save.getAttribute("aria-describedby"),
    );

    await userEvent.click(
      within(dialog).getByRole("button", { name: /Thursday, 17 December 2026/ }),
    );
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
    expect(await expectNoAxeViolations()).toEqual([]);
    await userEvent.click(save);
    await waitFor(async () =>
      expect((await db.reminders.get(taskId))?.remindAt).toBe(local(17, 9)),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes the menu with Escape and gives the focus back", async () => {
    await openTask();
    const button = await remindMe();
    await userEvent.click(button);
    await screen.findByRole("menu");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });
});

describe("the task page's reminder row (feature 6 contracts/screens.md)", () => {
  it("shows a pending reminder with its day, and removes it with the close icon", async () => {
    const { taskId } = await openTask();
    await db.reminders.put({
      taskId,
      remindAt: local(15, 13),
      outcome: null,
      outcomeAt: null,
      updatedAt: 1,
      deletedAt: null,
    });
    const row = await screen.findByRole("button", {
      name: "Reminder: Tuesday 15 December at 13:00, change",
    });
    expect(row.textContent).toContain("Remind me at 13:00");
    expect(row.textContent).toContain(en["reminder.today"]);
    await userEvent.click(screen.getByRole("button", { name: en["reminder.remove"] }));
    await waitFor(async () => expect((await db.reminders.get(taskId))?.deletedAt).not.toBeNull());
    expect(document.body.textContent).toContain(en["reminder.removed"]);
    expect(await remindMe()).toBeTruthy();
  });

  it("changes a pending reminder through the picker (FR-013)", async () => {
    const { taskId } = await openTask({ remindAt: local(15, 13) });
    await userEvent.click(
      await screen.findByRole("button", { name: /^Reminder: Tuesday 15 December at 13:00/ }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "Next week, Mon 09:00" }));
    await waitFor(async () =>
      expect((await db.reminders.get(taskId))?.remindAt).toBe(local(21, 9)),
    );
  });

  it.each([
    ["sent", "Reminded at 13:00"],
    ["missed", "Missed reminder at 13:00"],
  ] as const)("shows a %s reminder, and offers a new one", async (outcome, text) => {
    await openTask({ remindAt: local(14, 13), outcome, outcomeAt: local(14, 13) });
    const row = await screen.findByRole("button", { name: new RegExp(`^${text}`) });
    expect(row.textContent).toContain("Monday 14 December");
    await userEvent.click(row);
    expect(await screen.findByRole("menu")).toBeTruthy();
  });

  it("shows a skipped reminder as no reminder", async () => {
    await openTask({ remindAt: local(14, 13), outcome: "skipped", outcomeAt: local(14, 13) });
    expect(await remindMe()).toBeTruthy();
  });

  it("shows a passed reminder as being sent, without a button", async () => {
    await openTask({ remindAt: local(15, 10) });
    await waitFor(() => expect(document.body.textContent).toContain(en["reminder.beingSent"]));
    expect(screen.queryByRole("button", { name: /Reminder at/ })).toBeNull();
  });

  it("says a passed reminder still waiting on this device was not sent (FR-028)", async () => {
    const { taskId } = await openTask({ remindAt: local(15, 10) });
    await db.outbox.add({
      change: { id: crypto.randomUUID(), type: "reminder.set", taskId, remindAt: local(15, 10) },
      rowKey: `reminder:${taskId}`,
      createdAt: 1,
    });
    await waitFor(() => expect(document.body.textContent).toContain(en["reminder.notSent"]));
  });
});

describe("after saving on a device without notifications (FR-005)", () => {
  it("says this device will not show it, offers to turn them on, and counts the others", async () => {
    const browser = fakePushBrowser();
    await openTask(undefined, { publicKey: serverKey, devices: 1 });
    await userEvent.click(await remindMe());
    await userEvent.click(await screen.findByRole("menuitem", { name: "Tomorrow, Wed 09:00" }));
    const notice = await screen.findByTestId("reminder-notice");
    expect(notice.textContent).toContain(en["reminder.notice.noDevice"]);
    await waitFor(() => expect(notice.textContent).toContain(en["reminder.notice.others_one"]));
    await userEvent.click(within(notice).getByRole("button", { name: en["notifications.turnOn"] }));
    await waitFor(() => expect(screen.queryByTestId("reminder-notice")).toBeNull());
    expect(browser.requestPermission).toHaveBeenCalledTimes(1);
  });

  it("says when none of the user's devices shows reminders", async () => {
    fakePushBrowser();
    await openTask(undefined, { publicKey: serverKey, devices: 0 });
    await userEvent.click(await remindMe());
    await userEvent.click(await screen.findByRole("menuitem", { name: "Tomorrow, Wed 09:00" }));
    const notice = await screen.findByTestId("reminder-notice");
    await waitFor(() => expect(notice.textContent).toContain(en["reminder.notice.none"]));
  });

  it("shows nothing when notifications are on here", async () => {
    const browser = fakePushBrowser({ permission: "granted" });
    await browser.subscribe({ applicationServerKey: new Uint8Array(65) });
    const { taskId } = await openTask();
    await setMeta("notifications", "on");
    await userEvent.click(await remindMe());
    await userEvent.click(await screen.findByRole("menuitem", { name: "Tomorrow, Wed 09:00" }));
    await waitFor(async () => expect(await db.reminders.get(taskId)).toBeDefined());
    expect(screen.queryByTestId("reminder-notice")).toBeNull();
  });
});
