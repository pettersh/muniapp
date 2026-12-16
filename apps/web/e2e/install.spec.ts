import { expect, test } from "@playwright/test";
import { device, users } from "./support";

// Installing (feature 8 US1 to US4). The installability check is Chromium's own.

test.describe("installability (SC-001)", () => {
  test("has a full manifest, with icons that answer", async ({ page, request }) => {
    await page.goto("/sign-in");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const manifest = await (await request.get(href!)).json();
    expect(manifest.name).toBe("Muni");
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === "maskable")).toBe(
      true,
    );
    for (const icon of manifest.icons as Array<{ src: string; type: string }>) {
      const answer = await request.get(icon.src);
      expect(answer.status(), icon.src).toBe(200);
      expect(answer.headers()["content-type"], icon.src).toContain("image/");
    }
  });

  test("links the icons and both theme colors from index.html", async ({ page, request }) => {
    await page.goto("/sign-in");
    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
    expect(touch).toBeTruthy();
    expect((await request.get(touch!)).status()).toBe(200);
    for (const icon of await page
      .locator('link[rel="icon"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute("href")))) {
      expect((await request.get(icon!)).status(), icon!).toBe(200);
    }
    const media = await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((metas) => metas.map((meta) => meta.getAttribute("media")));
    expect(media).toEqual(
      expect.arrayContaining(["(prefers-color-scheme: light)", "(prefers-color-scheme: dark)"]),
    );
  });

  // Chromium's headless mode never fires `beforeinstallprompt`, so the check is the one behind it:
  // the installability errors that DevTools lists under Application → Manifest. An empty list means
  // Chrome and Edge offer to install Muni.
  test("passes Chromium's installability check", async ({ context, page }) => {
    await page.goto("/sign-in");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const client = await context.newCDPSession(page);
    const { installabilityErrors } = (await client.send("Page.getInstallabilityErrors")) as {
      installabilityErrors: Array<{ errorId: string }>;
    };
    expect(installabilityErrors).toEqual([]);
  });
});

// A `beforeinstallprompt` that Chromium would fire on a real install, given by hand, so that the
// card can be driven in a test browser.
async function offerInstall(page: import("@playwright/test").Page): Promise<void> {
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: string }>;
    };
    event.prompt = async () => undefined;
    event.userChoice = Promise.resolve({ outcome: "dismissed" });
    window.dispatchEvent(event);
  });
}

test.describe("the install card (US2)", () => {
  test("shows on the home page, and 'Not now' hides it across a reload", async ({ browser }) => {
    const { context, page } = await device(browser, users.ivar);
    await offerInstall(page);
    const card = page.getByRole("region", { name: "Install Muni" });
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "Not now" }).click();
    await expect(card).toBeHidden();
    await page.reload();
    await offerInstall(page);
    await expect(page.getByRole("button", { name: /^Account menu/ })).toBeVisible();
    await expect(card).toBeHidden();
    await context.close();
  });

  test("shows nothing about installing on the sign-in page", async ({ page }) => {
    await page.goto("/sign-in");
    await offerInstall(page);
    await expect(page.getByRole("button", { name: /Microsoft/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Install Muni" })).toHaveCount(0);
  });
});
