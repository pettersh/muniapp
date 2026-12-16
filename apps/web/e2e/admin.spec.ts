import { expect, test } from "@playwright/test";
import {
  addTasks,
  admin,
  createList,
  device,
  signIn,
  signInAtMicrosoft,
  users,
  waitForSynced,
} from "./support";

// Feature 7 US3 (SC-002, SC-003): the administrator blocks a user who has a list open on another
// device. That device reaches the sign-in page within 5 seconds, sign-in says why it is refused,
// and after unblocking the user signs in and finds the list as before.
test("blocking signs a user out within 5 seconds, and unblocking gives everything back", async ({
  browser,
}) => {
  const user = await device(browser, users.bea);
  await createList(user.page, "Bea's groceries");
  await addTasks(user.page, ["Oats"]);
  await waitForSynced(user.page);

  const administrator = await device(browser, admin);
  await administrator.page.goto("/admin");
  const row = administrator.page
    .getByRole("region", { name: /^Users \(/ })
    .getByRole("listitem", { name: users.bea.name });
  await row.getByRole("button", { name: `Block ${users.bea.name}` }).click();
  await administrator.page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Block", exact: true })
    .click();
  await expect(row.getByText(/^Blocked /)).toBeVisible();

  // The open page finds out through its live stream (FR-009, SC-002).
  await expect(user.page).toHaveURL(/\/sign-in/, { timeout: 5_000 });

  // Signing in again says why it is refused (FR-010).
  await signInAtMicrosoft(user.page, users.bea);
  await expect(user.page.getByText(/Your account is blocked/)).toBeVisible();

  // Unblocked, the user signs in and finds the list and its task.
  await row.getByRole("button", { name: `Unblock ${users.bea.name}` }).click();
  await administrator.page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Unblock", exact: true })
    .click();
  await expect(row.getByRole("button", { name: `Block ${users.bea.name}` })).toBeVisible();

  await signIn(user.page, users.bea);
  await user.page.getByRole("link", { name: /Bea's groceries/ }).click();
  await expect(user.page.getByRole("link", { name: "Oats" })).toBeVisible();

  await user.context.close();
  await administrator.context.close();
});
