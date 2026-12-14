import { expect, test } from "@playwright/test";
import { addTasks, createList, device, taskTitles, users, waitForSynced } from "./support";

// Feature 3b SC-007: in a manually sorted list, new tasks go to the top, also after a reload and on
// a second device.
test("puts new tasks at the top, also after a reload and on another device", async ({
  browser,
}) => {
  const a = await device(browser, users.per);
  await createList(a.page, "Groceries");
  await addTasks(a.page, ["Eggs", "Jam", "Tea"]);
  await addTasks(a.page, ["Milk", "Bread"]);
  expect(await taskTitles(a.page, 5)).toEqual(["Bread", "Milk", "Tea", "Jam", "Eggs"]);
  // The field is empty and keeps the focus (FR-015).
  const input = a.page.getByRole("textbox", { name: "Add a task" });
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await waitForSynced(a.page);

  await a.page.reload();
  expect(await taskTitles(a.page, 5)).toEqual(["Bread", "Milk", "Tea", "Jam", "Eggs"]);

  const b = await device(browser, users.per);
  await b.page.goto(a.page.url());
  expect(await taskTitles(b.page, 5)).toEqual(["Bread", "Milk", "Tea", "Jam", "Eggs"]);
  await a.context.close();
  await b.context.close();
});
