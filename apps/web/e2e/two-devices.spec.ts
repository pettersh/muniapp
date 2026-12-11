import { expect, test, type Page } from "@playwright/test";
import { addTasks, createList, device, tapCheckCircle, users, waitForSynced } from "./support";

/** What the app does when it comes to the foreground: sync. */
async function toForeground(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

// FR-032, SC-009: changes to different fields of the same task from two devices both stand.
test("a rename offline on one device and a completion on the other both stand", async ({
  browser,
}) => {
  const a = await device(browser, users.nora);
  await createList(a.page, "Shared");
  await addTasks(a.page, ["Milk"]);
  await waitForSynced(a.page);
  const listUrl = a.page.url();

  const b = await device(browser, users.nora);
  await b.page.goto(listUrl);
  await expect(b.page.getByRole("link", { name: "Milk" })).toBeVisible();

  // A renames the task offline.
  await a.context.setOffline(true);
  await a.page.getByRole("link", { name: "Milk" }).click();
  const title = a.page.getByRole("textbox", { name: "Title" });
  await title.fill("Oat milk");
  await title.press("Enter");
  await expect(a.page.getByText("Saved.")).toBeVisible();
  await a.page.getByRole("link", { name: "Back to Shared" }).click();

  // B completes it, online.
  await tapCheckCircle(b.page, "Milk");
  await waitForSynced(b.page);

  // A comes back and sends the rename; then B pulls.
  await a.context.setOffline(false);
  await waitForSynced(a.page);
  await toForeground(a.page);
  await toForeground(b.page);

  for (const page of [a.page, b.page]) {
    await page.getByRole("button", { name: /Completed/ }).click();
    await expect(page.getByRole("checkbox", { name: "Oat milk, completed" })).toBeChecked({
      timeout: 10_000,
    });
  }
  await a.context.close();
  await b.context.close();
});

// FR-004: a list deleted on one device disappears from the other when it comes to the foreground.
test("a list deleted on one device disappears from the other", async ({ browser }) => {
  const a = await device(browser, users.nora);
  await createList(a.page, "Temporary");
  await waitForSynced(a.page);

  const b = await device(browser, users.nora);
  const listUrl = a.page.url();
  await b.page.goto(listUrl);
  await expect(b.page.getByRole("heading", { level: 1, name: "Temporary" })).toBeVisible();

  await a.page.getByRole("button", { name: "List options" }).click();
  await a.page.getByRole("menuitem", { name: "Delete list" }).click();
  await a.page.getByRole("alertdialog").getByRole("button", { name: "Delete list" }).click();
  await expect(a.page).toHaveURL(/\/$/);
  await waitForSynced(a.page);

  await toForeground(b.page);
  await expect(b.page).toHaveURL(/\/$/, { timeout: 10_000 });
  await expect(b.page.getByText("The list “Temporary” was deleted.")).toBeVisible();
  await expect(b.page.getByRole("link", { name: /Temporary/ })).toHaveCount(0);
  await a.context.close();
  await b.context.close();
});
