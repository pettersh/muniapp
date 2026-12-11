import type { PullResponse } from "@muni/shared";
import { expect, test } from "@playwright/test";
import { addTasks, createList, device, tapCheckCircle, users, waitForSynced } from "./support";

// SC-006, SC-007: changes made offline are kept, counted in the banner, and reach the server within
// 10 seconds of the network coming back.
test("keeps changes made offline, and sends them when the network is back", async ({ browser }) => {
  const { context, page } = await device(browser, users.ola);
  await createList(page, "Before");
  await waitForSynced(page);
  await page.getByRole("link", { name: "All lists" }).click();

  await context.setOffline(true);
  await createList(page, "Trip");
  await addTasks(page, ["Passport", "Tickets", "Charger", "Snacks"]);

  // Complete one, edit one, and delete one.
  await tapCheckCircle(page, "Passport");
  await page.getByRole("link", { name: "Tickets" }).click();
  const title = page.getByRole("textbox", { name: "Title" });
  await title.fill("Train tickets");
  await title.press("Enter");
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.getByRole("link", { name: "Back to Trip" }).click();
  await page.getByRole("button", { name: "Options for “Snacks”" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByRole("link", { name: "Snacks" })).toHaveCount(0);

  // 1 list, 4 tasks, 1 completed, 1 edited, 1 deleted.
  await expect(page.locator(".sync-banner")).toContainText("8 changes are waiting");

  await context.setOffline(false);
  const back = Date.now();
  await waitForSynced(page);
  expect(Date.now() - back).toBeLessThan(10_000);

  // The server has every change.
  const pull = (await (await page.request.get("/api/sync/pull?since=0")).json()) as PullResponse;
  const trip = pull.lists.find((list) => list.name === "Trip");
  expect(trip).toBeTruthy();
  const tasks = pull.tasks.filter((task) => task.listId === trip!.id);
  const byTitle = Object.fromEntries(tasks.map((task) => [task.title, task]));
  expect(Object.keys(byTitle).sort()).toEqual(["Charger", "Passport", "Train tickets"]);
  expect(byTitle.Passport!.completedAt).not.toBeNull();
  expect(byTitle.Charger!.completedAt).toBeNull();
  await context.close();
});
