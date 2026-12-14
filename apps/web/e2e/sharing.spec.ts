import { expect, test, type Page } from "@playwright/test";
import { addTasks, createList, device, goBack, users, waitForSynced } from "./support";

/** What the app does when it comes to the foreground: sync. */
async function toForeground(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

/** Opens the members page from an open list, makes a link, and returns its token. */
async function inviteLink(page: Page): Promise<string> {
  await page.getByRole("link", { name: /Add person|members/ }).click();
  const created = page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/invitations$/.test(r.url()),
  );
  await page.getByRole("button", { name: "Invite with link" }).click();
  const { token } = (await (await created).json()) as { token: string };
  return token;
}

/** Renames the open task through its title field. */
async function rename(page: Page, title: string) {
  const field = page.getByRole("textbox", { name: "Title" });
  await field.fill(title);
  await field.press("Enter");
}

// Feature 4 US1 to US3: invite, join, live updates, a change at once, and removal (SC-001, SC-003,
// SC-004, FR-013).
test("two people share a list, see each other's changes live, and one is removed", async ({
  browser,
}) => {
  const a = await device(browser, users.siri);
  await createList(a.page, "Shared groceries");
  await waitForSynced(a.page);
  const listUrl = a.page.url();
  const token = await inviteLink(a.page);

  // B opens the link, and joins.
  const b = await device(browser, users.tor);
  await b.page.goto(`/invite#${token}`);
  await b.page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(b.page.getByRole("heading", { level: 1, name: "Shared groceries" })).toBeVisible();

  // A's list now says it has 2 members.
  await a.page.goto(listUrl);
  await expect(a.page.getByRole("link", { name: "2 members" })).toBeVisible();

  // A task B adds shows on A's page within 2 seconds, without a reload (SC-003).
  await addTasks(b.page, ["Bread"]);
  await expect(a.page.getByRole("link", { name: "Bread" })).toBeVisible({ timeout: 2_000 });

  // Both rename the same task at once, and both end with the same title (SC-004).
  await a.page.getByRole("link", { name: "Bread" }).click();
  await b.page.getByRole("link", { name: "Bread" }).click();
  await Promise.all([rename(a.page, "Rye bread"), rename(b.page, "White bread")]);
  await goBack(a.page);
  await goBack(b.page);
  await waitForSynced(a.page);
  await waitForSynced(b.page);
  await toForeground(a.page);
  await toForeground(b.page);
  const titleOn = (page: Page) =>
    page.locator("ul.tasks").first().locator(".task-title").first().textContent();
  await expect.poll(async () => (await titleOn(a.page)) === (await titleOn(b.page))).toBe(true);

  // A removes B. B's device drops the list at its next sync, and says so once.
  await a.page.getByRole("link", { name: "2 members" }).click();
  await a.page.getByRole("button", { name: `Remove ${users.tor.name}` }).click();
  await a.page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(a.page.getByRole("button", { name: `Remove ${users.tor.name}` })).toHaveCount(0);
  await toForeground(b.page);
  await expect(b.page.getByText("You no longer have access to “Shared groceries”.")).toBeVisible();
  await expect(b.page).toHaveURL(/\/$/);
  await expect(b.page.getByRole("link", { name: /Shared groceries/ })).toHaveCount(0);

  await a.context.close();
  await b.context.close();
});

// Feature 4 US5: a person deletes their account, and is signed out (FR-032, FR-036).
test("a person deletes their account and is signed out", async ({ browser }) => {
  const c = await device(browser, users.una);
  await createList(c.page, "Private");
  await waitForSynced(c.page);
  await c.page.goto("/settings");
  await c.page.getByRole("link", { name: "Delete account" }).click();
  await c.page.getByRole("checkbox", { name: /I understand/ }).check();
  await c.page.getByRole("button", { name: "Delete my account" }).click();
  await expect(c.page.getByText("Your account has been deleted.")).toBeVisible();
  await expect(c.page).toHaveURL(/\/sign-in/);
  await c.context.close();
});
