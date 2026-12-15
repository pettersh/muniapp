import type { PullResponse, PushStatus } from "@muni/shared";
import { expect, test, type Page } from "@playwright/test";
import {
  addTasks,
  createList,
  device,
  fakePushApi,
  goBack,
  signIn,
  users,
  waitForSynced,
} from "./support";

// Feature 6: reminders on the device, offline and online, and turning notifications on with the
// browser's push API faked (e2e/support.ts). Nothing is delivered: the fake subscription's address
// does not exist.

const reminderRow = (page: Page) => page.locator(".reminder-row");

async function pull(page: Page): Promise<PullResponse> {
  return (await (await page.request.get("/api/sync/pull?since=0")).json()) as PullResponse;
}

async function openTask(page: Page, title: string) {
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeAttached();
}

test("sets, changes and removes a reminder, and adds a task with one (US2, US3, FR-009)", async ({
  browser,
}) => {
  const { context, page } = await device(browser, users.rita);
  await createList(page, "Errands");
  await addTasks(page, ["Call the bank"]);
  await openTask(page, "Call the bank");

  // "Tomorrow" from the menu.
  await page.getByRole("button", { name: "Remind me", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Tomorrow, / }).click();
  await expect(reminderRow(page)).toContainText("Remind me at 09:00");
  await expect(reminderRow(page)).toContainText("Tomorrow");

  // The row in the list shows the bell and the time.
  await goBack(page);
  const row = page.locator(".task").filter({ hasText: "Call the bank" });
  await expect(row.locator(".reminder-mark")).toContainText("09:00");

  // Changed with "Pick a date and time": the dialog starts from the reminder, a day later saves.
  await openTask(page, "Call the bank");
  await page.getByRole("button", { name: /^Reminder: .*, change$/ }).click();
  await page.getByRole("menuitem", { name: "Pick a date and time" }).click();
  const dialog = page.getByRole("dialog", { name: "Pick a date and time" });
  await expect(dialog.getByTestId("reminder-when")).toContainText("at 09:00");
  // The calendar works by keyboard: from the chosen day, one day on.
  await dialog.locator(".calendar-cell[data-selected]").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await waitForSynced(page);
  const taskId = page.url().split("/").at(-1)!;
  const set = (await pull(page)).reminders.find((r) => r.taskId === taskId);
  expect(set?.remindAt).toBeGreaterThan(Date.now() + 24 * 60 * 60 * 1000);

  // Removed with the close icon.
  await page.getByRole("button", { name: "Remove reminder" }).click();
  await expect(page.getByRole("button", { name: "Remind me", exact: true })).toBeVisible();
  await waitForSynced(page);
  expect((await pull(page)).reminders.find((r) => r.taskId === taskId)).toBeUndefined();

  // A new task with the "Remind me" chip: the task and its reminder together.
  await goBack(page);
  await page.getByRole("textbox", { name: "Add a task" }).fill("Pay rent");
  await page.getByRole("button", { name: "Remind me", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Next week, / }).click();
  await expect(page.getByRole("button", { name: /^Reminder: / })).toContainText("09:00");
  await page.getByRole("textbox", { name: "Add a task" }).press("Enter");
  const rent = page.locator(".task").filter({ hasText: "Pay rent" });
  await expect(rent.locator(".reminder-mark")).toBeVisible();
  await waitForSynced(page);
  const after = await pull(page);
  const rentTask = after.tasks.find((t) => t.title === "Pay rent")!;
  expect(after.reminders.find((r) => r.taskId === rentTask.id)).toBeTruthy();
  await context.close();
});

test("keeps reminders set offline, and another device follows within 2 seconds (US4, SC-008)", async ({
  browser,
}) => {
  const { context, page } = await device(browser, users.sam);
  await createList(page, "Home");
  await addTasks(page, ["Water plants", "Fix the door"]);
  await waitForSynced(page);
  const other = await device(browser, users.sam);
  await other.page.getByRole("link", { name: /^Home/ }).click();
  await expect(other.page.getByRole("link", { name: "Water plants" })).toBeVisible();

  await context.setOffline(true);
  await openTask(page, "Water plants");
  await page.getByRole("button", { name: "Remind me", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Tomorrow, / }).click();
  await page.getByRole("button", { name: /^Reminder: .*, change$/ }).click();
  await page.getByRole("menuitem", { name: /^Next week, / }).click();
  await goBack(page);
  await openTask(page, "Fix the door");
  await page.getByRole("button", { name: "Remind me", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Tomorrow, / }).click();
  await page.getByRole("button", { name: "Remove reminder" }).click();
  await goBack(page);

  // The page starts offline from the cache, with the reminders from the device's copy.
  await page.reload();
  const plants = page.locator(".task").filter({ hasText: "Water plants" });
  await expect(plants.locator(".reminder-mark")).toBeVisible();
  await expect(page.locator(".sync-banner")).toContainText("4 changes are waiting");

  await context.setOffline(false);
  await waitForSynced(page);
  const otherRow = other.page.locator(".task").filter({ hasText: "Water plants" });
  await expect(otherRow.locator(".reminder-mark")).toBeVisible({ timeout: 2_000 });
  await expect(
    other.page.locator(".task").filter({ hasText: "Fix the door" }).locator(".reminder-mark"),
  ).toHaveCount(0);
  await other.context.close();
  await context.close();
});

test("says a reminder that passed while the device was offline was not sent (FR-028)", async ({
  browser,
}) => {
  const { context, page } = await device(browser, users.rita);
  await page.clock.install();
  await createList(page, "Clock");
  await addTasks(page, ["Feed the cat"]);
  await waitForSynced(page);
  await openTask(page, "Feed the cat");

  await context.setOffline(true);
  await page.getByRole("button", { name: "Remind me", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Tomorrow, / }).click();
  await expect(reminderRow(page)).toContainText("Remind me at 09:00");
  // Past tomorrow 09:00, with the change still waiting on this device.
  await page.clock.fastForward("34:00:00");
  await expect(reminderRow(page)).toContainText("Not sent: this device was offline");
  await context.close();
});

test("turns notifications on, saves the subscription, and signing out removes it (US1, FR-030)", async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: "en-GB" });
  await fakePushApi(context);
  const page = await context.newPage();
  await signIn(page, users.sam);
  await page.goto("/settings");
  await expect(page.getByTestId("notifications-state")).toHaveAttribute("data-state", "off");
  await page.getByRole("button", { name: "Turn on notifications" }).click();
  await expect(page.getByTestId("notifications-state")).toHaveAttribute("data-state", "on");
  await expect(page.getByText(/Notifications are on on \d of your devices/)).toBeVisible();
  const status = (await (await page.request.get("/api/push")).json()) as PushStatus;
  expect(status.publicKey).toBeTruthy();
  expect(status.devices).toBeGreaterThanOrEqual(1);
  const before = status.devices;

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL(/\/sign-in/);
  await signIn(page, users.sam);
  const later = (await (await page.request.get("/api/push")).json()) as PushStatus;
  expect(later.devices).toBe(before - 1);
  await context.close();
});
