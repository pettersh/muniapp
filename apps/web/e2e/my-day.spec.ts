import { expect, test, type Page } from "@playwright/test";
import {
  addTasks,
  createList,
  device,
  goBack,
  tapCheckCircle,
  users,
  waitForSynced,
} from "./support";

/** What the app does when it comes to the foreground: sync, and read today's date again. */
async function toForeground(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

/** Adds a task in the open list to My Day through its menu. */
async function addWithMenu(page: Page, title: string) {
  await page.getByRole("button", { name: `Options for “${title}”` }).click();
  await page.getByRole("menuitem", { name: "Add to My Day" }).click();
  await expect(
    page.locator(".task").filter({ hasText: title }).getByRole("img", { name: "In My Day" }),
  ).toBeVisible();
}

const myDayTitles = (page: Page) => page.locator("ul.tasks").first().locator(".task-title");

// Feature 5 US1 and US2: tasks from two lists in My Day, with their list names, and a completion
// in My Day that shows in the list.
test("plans the day from two lists, and completes in either place", async ({ browser }) => {
  const { context, page } = await device(browser, users.liv);
  await createList(page, "Groceries");
  await addTasks(page, ["Buy coffee", "Milk"]);
  await addWithMenu(page, "Buy coffee");
  await goBack(page);
  await createList(page, "Home");
  await addTasks(page, ["Call the plumber"]);
  await page.getByRole("link", { name: "Call the plumber" }).click();
  await page.getByRole("button", { name: "Add to My Day" }).click();
  await expect(page.getByRole("button", { name: "Added to My Day" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await goBack(page);
  await goBack(page);

  await page.getByRole("link", { name: "My Day, 2 open tasks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My Day" })).toBeVisible();
  await expect(myDayTitles(page)).toHaveText(["Call the plumber", "Buy coffee"]);
  await expect(page.locator(".task-list-name [aria-hidden]")).toHaveText(["Home", "Groceries"]);

  // Completed in My Day, it is completed in its list.
  await tapCheckCircle(page, "Buy coffee");
  await expect(myDayTitles(page)).toHaveText(["Call the plumber"]);
  await goBack(page);
  await page.getByRole("link", { name: /^Groceries/ }).click();
  await page.getByRole("button", { name: /Completed/ }).click();
  await expect(page.getByRole("checkbox", { name: "Buy coffee, completed" })).toBeChecked();

  // Completed in the list, it is completed in My Day.
  await goBack(page);
  await page.getByRole("link", { name: /^Home/ }).click();
  await tapCheckCircle(page, "Call the plumber");
  await goBack(page);
  await page.getByRole("link", { name: /^My Day/ }).click();
  // Both are completed: no open tasks, and the collapsed "Completed" section holds them.
  await expect(page.getByRole("button", { name: /Completed/ })).toBeVisible();
  await expect(page.locator(".task-title")).toHaveCount(0);
  await page.getByRole("button", { name: /Completed/ }).click();
  await expect(page.locator(".completed .task-title")).toHaveText([
    "Call the plumber",
    "Buy coffee",
  ]);
  await waitForSynced(page);
  await context.close();
});

// Feature 5 US4 (FR-022 to FR-025, SC-007): offline, after a reload, and on a second device.
test("works offline, and follows the user to a second device", async ({ browser }) => {
  const a = await device(browser, users.mons);
  await createList(a.page, "Trip");
  await addTasks(a.page, ["Passport", "Tickets", "Charger"]);
  await waitForSynced(a.page);
  const listUrl = a.page.url();
  await a.page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await a.page.reload();
  await expect
    .poll(() => a.page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);

  const b = await device(browser, users.mons);
  await b.page.goto("/my-day");
  await expect(b.page.getByRole("heading", { level: 1, name: "My Day" })).toBeVisible();

  // Offline: add three, remove one, complete one, and add one that B adds too.
  await a.context.setOffline(true);
  for (const title of ["Passport", "Tickets", "Charger"]) await addWithMenu(a.page, title);
  await a.page.getByRole("button", { name: "Options for “Tickets”" }).click();
  await a.page.getByRole("menuitem", { name: "Remove from My Day" }).click();
  await tapCheckCircle(a.page, "Passport");
  await expect(a.page.locator(".sync-banner")).toContainText("changes are waiting");

  await a.page.goto("/my-day");
  await expect(myDayTitles(a.page)).toHaveText(["Charger"]);
  await a.page.reload();
  await expect(myDayTitles(a.page)).toHaveText(["Charger"]);

  // The same task added on B while A is offline shows once after both sync (FR-025).
  await b.page.goto(listUrl);
  await addWithMenu(b.page, "Charger");
  await waitForSynced(b.page);
  await b.page.goto("/my-day");
  await expect(myDayTitles(b.page)).toHaveText(["Charger"]);

  // Back online: B, open on My Day, shows A's changes within 2 seconds without a reload.
  await a.context.setOffline(false);
  await waitForSynced(a.page);
  await expect(b.page.getByRole("button", { name: /Completed/ })).toBeVisible({ timeout: 2_000 });
  await expect(myDayTitles(b.page)).toHaveText(["Charger"]);
  await toForeground(a.page);
  await expect(myDayTitles(a.page)).toHaveText(["Charger"]);
  await a.context.close();
  await b.context.close();
});

// Feature 5 US3 and US6 (SC-006): past midnight, My Day is empty and Planned has moved on.
test("starts a new day at midnight", async ({ browser }) => {
  const { context, page } = await device(browser, users.vera);
  await page.clock.install({ time: new Date(2026, 11, 14, 23, 58, 0) });
  await page.reload();
  await createList(page, "Errands");
  await addTasks(page, ["Post the letter"]);
  // Due today, by the page's clock.
  await page.getByRole("link", { name: "Post the letter" }).click();
  await page.getByRole("button", { name: "Due date" }).click();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: "Add to My Day" }).click();
  // Saved on the device before the page is loaded again.
  await expect(page.getByRole("button", { name: "Added to My Day" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goto("/my-day");
  await expect(page.getByText("Monday 14 December")).toBeVisible();
  await expect(myDayTitles(page)).toHaveText(["Post the letter"]);

  await page.clock.runFor("03:00");
  await expect(page.getByText("Tuesday 15 December")).toBeVisible();
  await expect(myDayTitles(page)).toHaveCount(0);

  await goBack(page);
  await page.getByRole("link", { name: /^Planned/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Earlier" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Today" })).toHaveCount(0);
  await context.close();
});

// Feature 5 US7: from an empty My Day, plan the day from the suggestions.
test("adds tasks from the suggestions", async ({ browser }) => {
  const { context, page } = await device(browser, users.liv);
  await createList(page, "Baking");
  await addTasks(page, ["Rye flour", "Wheat flour", "Yeast"]);
  await goBack(page);
  await page.getByRole("link", { name: /^My Day/ }).click();
  await page.getByRole("button", { name: "Suggestions" }).click();
  const sheet = page.getByRole("dialog", { name: "Suggestions" });
  await expect(sheet.getByRole("heading", { level: 3, name: "Recently added" })).toBeVisible();
  await sheet.getByRole("button", { name: "Add “Rye flour” to My Day" }).click();
  await sheet.getByRole("button", { name: "Add “Yeast” to My Day" }).click();
  await expect(sheet.getByRole("button", { name: /Add “Rye flour”/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Suggestions" })).toBeFocused();
  await expect(myDayTitles(page)).toHaveText(["Yeast", "Rye flour"]);
  await context.close();
});

// Feature 5 MD-06, US5, US6: on a shared list, B never sees A's My Day, while A's star and due date
// show in B's Important and Planned.
test("keeps My Day private on a shared list, and shares the star and the due date", async ({
  browser,
}) => {
  const a = await device(browser, users.mons);
  await createList(a.page, "Family");
  await addTasks(a.page, ["Buy a birthday gift"]);
  await waitForSynced(a.page);
  await a.page.getByRole("link", { name: /Add person|members/ }).click();
  const created = a.page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/invitations$/.test(r.url()),
  );
  await a.page.getByRole("button", { name: "Invite with link" }).click();
  const { token } = (await (await created).json()) as { token: string };
  await goBack(a.page);

  const b = await device(browser, users.bo);
  await b.page.goto(`/invite#${token}`);
  await b.page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(b.page.getByRole("heading", { level: 1, name: "Family" })).toBeVisible();

  // A adds the task to My Day, stars it and gives it a due date.
  await waitForSynced(b.page);
  const live: string[] = [];
  b.page.on("response", (response) => {
    if (response.url().includes("/api/sync/pull")) live.push(response.url());
  });
  await addWithMenu(a.page, "Buy a birthday gift");
  await waitForSynced(a.page);
  await a.page.waitForTimeout(500);
  const pullsAfterMyDay = live.length;
  await a.page.getByRole("button", { name: "Buy a birthday gift, important" }).click();
  await a.page.getByRole("link", { name: "Buy a birthday gift" }).click();
  await a.page.getByRole("button", { name: "Due date" }).click();
  await a.page.getByRole("button", { name: "Tomorrow" }).click();
  await waitForSynced(a.page);

  // B: no sun mark, nothing in My Day, and no pull caused by A's My Day.
  expect(pullsAfterMyDay).toBe(0);
  await expect(b.page.getByRole("img", { name: "In My Day" })).toHaveCount(0);
  const pull = (await (await b.page.request.get("/api/sync/pull?since=0")).json()) as {
    myDay: unknown[];
  };
  expect(pull.myDay).toEqual([]);
  await goBack(b.page);
  await expect(b.page.getByRole("link", { name: "My Day, no open tasks" })).toBeVisible();
  await b.page.getByRole("link", { name: "Important, 1 open task" }).click();
  await expect(b.page.locator(".task-title")).toHaveText(["Buy a birthday gift"]);
  await goBack(b.page);
  await b.page.getByRole("link", { name: "Planned, 1 open task" }).click();
  await expect(b.page.getByRole("heading", { level: 2, name: "Tomorrow" })).toBeVisible();
  await a.context.close();
  await b.context.close();
});
