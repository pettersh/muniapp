import { expect, test, type Browser, type Page } from "@playwright/test";
import { admin, createList, device, users, type TestUser, waitForSynced } from "./support";

/** A person who is not on the allowlist, so Muni asks them to join (feature 7b). */
const newcomer: TestUser = { email: "nina.new@example.com", name: "Nina Newcomer" };
const guest: TestUser = { email: "gro.guest@example.com", name: "Gro Guest" };

/**
 * Presses a button that starts a sign-in, then completes it at the fake Microsoft. Better Auth
 * allows 3 sign-in starts per 10 seconds from one address, so a refused attempt waits and tries
 * again (as `signInAtMicrosoft` does).
 */
async function signInFrom(page: Page, user: TestUser, press: () => Promise<void>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const response = page.waitForResponse((r) => r.url().includes("/api/auth/sign-in/"));
    await press();
    const answer = await response;
    if (answer.status() !== 429 || attempt === 3) break;
    const wait = Number(answer.headers()["x-retry-after"] ?? answer.headers()["retry-after"] ?? 10);
    await page.waitForTimeout((wait + 1) * 1000);
  }
  await page.waitForURL(/127\.0\.0\.1/);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Name").fill(user.name);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function newContext(browser: Browser) {
  const context = await browser.newContext({ locale: "en-GB" });
  return { context, page: await context.newPage() };
}

// Feature 7b US2 and US3 (SC-001, SC-004): an owner invites a person who has no account. They sign
// in, are told Muni is by invitation only, and ask to join. The owner sees "Waiting for approval",
// the administrator approves, and the person signs in again and finds the list.
test("a backed request is approved, and the new person finds the list", async ({ browser }) => {
  const owner = await device(browser, users.vera);
  await createList(owner.page, "Holiday packing");
  await waitForSynced(owner.page);
  await owner.page.getByRole("link", { name: /Add person|members/ }).click();
  // The note shows once the members page has loaded: wait for it, rather than count at once.
  await expect(owner.page.getByText(/need the administrator's approval/).first()).toBeVisible();
  const created = owner.page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/invitations$/.test(r.url()),
  );
  await owner.page.getByRole("button", { name: "Invite with link" }).click();
  const { token } = (await (await created).json()) as { token: string };
  const membersUrl = owner.page.url();

  // The new person opens the link, signs in, and is refused with a way to ask.
  const person = await newContext(browser);
  await person.page.goto(`/invite#${token}`);
  await signInFrom(person.page, newcomer, async () => {
    await person.page.getByRole("button", { name: /Microsoft/ }).click();
  });
  await expect(
    person.page.getByRole("heading", { level: 1, name: "Muni is by invitation only" }),
  ).toBeVisible();
  await expect(
    person.page.getByText(
      /Vera Lund has invited you to “Holiday packing”|has invited you to “Holiday packing”/,
    ),
  ).toBeVisible();
  // No account was made: the app has no session for them.
  expect((await person.page.request.get("/api/me")).status()).toBe(401);
  await person.page.getByLabel("Message to the administrator (optional)").fill("Vera's friend");
  await person.page.getByRole("button", { name: "Ask to join" }).click();
  await expect(
    person.page.getByText(/Your request is waiting for the administrator/),
  ).toBeVisible();

  // The owner sees the invitation waiting for approval.
  await owner.page.goto(membersUrl);
  await expect(owner.page.getByText(`${newcomer.name} · Waiting for approval`)).toBeVisible();

  // The administrator reads the request, with the verdict first, and approves it.
  const administrator = await device(browser, admin);
  await administrator.page.goto("/admin");
  const heading = administrator.page.getByRole("heading", { level: 3, name: newcomer.name });
  await expect(heading).toBeVisible();
  const card = administrator.page.locator("li.request-card").filter({ has: heading });
  await expect(card.getByText("Vera's friend")).toBeVisible();
  await expect(card.locator(".verdict")).toBeVisible();
  await administrator.page
    .getByRole("button", { name: `Approve request from ${newcomer.name}` })
    .click();
  const over = administrator.page.getByRole("alertdialog");
  if (await over.isVisible().catch(() => false)) {
    await over.getByRole("button", { name: "Approve anyway" }).click();
  }
  await expect(heading).toHaveCount(0);

  // The new person comes back, signs in, and the list is there (SC-004).
  await person.page.goto("/sign-in");
  await signInFrom(person.page, newcomer, async () => {
    await person.page.getByRole("button", { name: /Microsoft/ }).click();
  });
  await expect(
    person.page.getByRole("button", { name: `Account menu, ${newcomer.name}` }),
  ).toBeVisible();
  await expect(person.page.getByRole("link", { name: /Holiday packing/ })).toBeVisible();

  await owner.context.close();
  await administrator.context.close();
  await person.context.close();
});

// Feature 7b US5 (FR-025 to FR-027): the administrator invites a person to Muni without a list. The
// person opens the link, signs in, taps "Join", and lands on an empty home page.
test("a person joins through the administrator's invitation to Muni", async ({ browser }) => {
  const administrator = await device(browser, admin);
  await administrator.page.goto("/admin");
  const created = administrator.page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/api\/admin\/invitations$/.test(r.url()),
  );
  await administrator.page.getByRole("button", { name: "Invite to Muni" }).click();
  const { token } = (await (await created).json()) as { token: string };
  await expect(administrator.page.getByText(/^Created .*, expires /)).toBeVisible();

  const person = await newContext(browser);
  await person.page.goto(`/welcome#${token}`);
  await expect(person.page.getByText(/You have been invited to Muni/)).toBeVisible();
  // The token is out of the address bar.
  await expect(person.page).toHaveURL(/\/welcome$/);
  await signInFrom(person.page, guest, async () => {
    await person.page.getByRole("button", { name: "Sign in", exact: true }).click();
  });
  await expect(person.page.getByText(`${admin.name} has invited you to Muni.`)).toBeVisible();
  await person.page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(
    person.page.getByRole("button", { name: `Account menu, ${guest.name}` }),
  ).toBeVisible();
  await expect(person.page.getByText(/You have no lists yet/)).toBeVisible();

  // The link is used up, and the user shows how they got in.
  await administrator.page.goto("/admin");
  await expect(administrator.page.getByText(/Invited to Muni/).first()).toBeVisible();
  await expect(administrator.page.getByText(/^Created .*, expires /)).toHaveCount(0);

  await administrator.context.close();
  await person.context.close();
});

test("the sign-in page says Muni is by invitation only", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByText("Muni is by invitation only.")).toBeVisible();
});
