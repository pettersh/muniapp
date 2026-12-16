import { expect, test } from "@playwright/test";
import { admin, device, users } from "./support";

// SC-005: an error thrown in the app while offline reaches the server within a minute of going
// online. The administrator reads the server's count of app errors from the Usage and health
// page's answer, since the test cannot read the server's log.
test("an error thrown offline reaches the server after going online", async ({ browser }) => {
  const { context: adminContext, page: adminPage } = await device(browser, admin);
  const readCount = () =>
    adminPage.evaluate(async () => {
      const response = await fetch("/api/admin/usage?timeZone=UTC");
      return ((await response.json()) as { health: { errors: { client: number } } }).health.errors
        .client;
    });
  const before = await readCount();

  const { context, page } = await device(browser, users.kari);
  await context.setOffline(true);
  // An error from the app's own file, as a bug in the app would give.
  await page.evaluate(() => {
    const error = new TypeError("Cannot read properties of undefined (reading 'title')");
    window.dispatchEvent(
      new ErrorEvent("error", {
        error,
        message: error.message,
        filename: `${location.origin}/assets/index-e2e.js`,
      }),
    );
  });
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("muni.errors") ?? "[]").length))
    .toBe(1);

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(readCount, { timeout: 60_000 }).toBe(before + 1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("muni.errors"))).toBeNull();
  await context.close();
  await adminContext.close();
});
