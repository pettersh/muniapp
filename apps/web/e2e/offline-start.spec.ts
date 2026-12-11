import { expect, test } from "@playwright/test";
import { addTasks, createList, device, users, waitForSynced } from "./support";

// FR-027, SC-004: after one visit online, the app starts with the network off and shows the lists.
test("starts offline after one visit online, and shows the lists", async ({ browser }) => {
  const { context, page } = await device(browser, users.kari);
  await createList(page, "Offline start");
  await addTasks(page, ["Milk"]);
  await waitForSynced(page);
  const listUrl = page.url();

  // The service worker is installed, and controls the page after a reload.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);

  await context.setOffline(true);
  const started = Date.now();
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Offline start/ })).toBeVisible();
  // SC-004: the lists show within 2 seconds of starting.
  expect(Date.now() - started).toBeLessThan(2000);
  await expect(page.locator(".sync-banner")).toContainText("offline");

  await page.goto(listUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Offline start" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Milk" })).toBeVisible();
  await context.close();
});
