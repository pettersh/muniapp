import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

export interface TestUser {
  email: string;
  name: string;
}

/** The administrator, from ADMIN_EMAIL in playwright.config.ts. */
export const admin: TestUser = { email: "admin@example.com", name: "Ada Admin" };

/** The users e2e/global-setup.ts puts on the allowlist. Each test file uses its own. */
export const users = {
  kari: { email: "kari@example.com", name: "Kari Nordmann" },
  ola: { email: "ola@example.com", name: "Ola Nordmann" },
  nora: { email: "nora@example.com", name: "Nora Nordmann" },
  per: { email: "per@example.com", name: "Per Nordmann" },
  siri: { email: "siri@example.com", name: "Siri Berg" },
  tor: { email: "tor@example.com", name: "Tor Lie" },
  una: { email: "una@example.com", name: "Una Dahl" },
  liv: { email: "liv@example.com", name: "Liv Moe" },
  mons: { email: "mons@example.com", name: "Mons Vik" },
  vera: { email: "vera@example.com", name: "Vera Lund" },
  bo: { email: "bo@example.com", name: "Bo Strand" },
  rita: { email: "rita@example.com", name: "Rita Holm" },
  sam: { email: "sam@example.com", name: "Sam Berg" },
  bea: { email: "bea@example.com", name: "Bea Aas" },
  ivar: { email: "ivar@example.com", name: "Ivar Moen" },
  elin: { email: "elin@example.com", name: "Elin Dahl" },
} satisfies Record<string, TestUser>;

/**
 * Signs in through the sign-in page and the fake Microsoft, and waits for the home page. The
 * callback lands in the same browser, so no code is needed.
 */
export async function signIn(page: Page, user: TestUser): Promise<void> {
  await signInAtMicrosoft(page, user);
  // The home page's profile header names the user (feature 3b FR-001).
  await expect(page.getByRole("button", { name: `Account menu, ${user.name}` })).toBeVisible();
}

/**
 * The same sign-in, up to the callback: the page then shows whatever the app answers, which is the
 * home page, or a refusal such as the blocked message (feature 7 FR-010).
 */
export async function signInAtMicrosoft(page: Page, user: TestUser): Promise<void> {
  await page.goto("/sign-in");
  // Better Auth allows 3 sign-ins per 10 seconds from one address; the tests sign in more often
  // than that, so a refused attempt waits and tries again.
  for (let attempt = 0; ; attempt++) {
    const response = page.waitForResponse((r) => r.url().includes("/api/auth/sign-in/"));
    await page.getByRole("button", { name: /Microsoft/ }).click();
    const answer = await response;
    if (answer.status() !== 429 || attempt === 3) break;
    const wait = Number(answer.headers()["x-retry-after"] ?? answer.headers()["retry-after"] ?? 10);
    await page.waitForTimeout((wait + 1) * 1000);
    await page.goto("/sign-in");
  }
  await page.waitForURL(/127\.0\.0\.1/);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Name").fill(user.name);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** A new browser context (another device) signed in as `user`, with English as its language. */
export async function device(
  browser: Browser,
  user: TestUser,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: "en-GB" });
  const page = await context.newPage();
  await signIn(page, user);
  return { context, page };
}

/** Creates a list from the home page, and waits for the list page. */
export async function createList(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "New list" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Create list" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** Adds tasks through the input field at the bottom of the list, with Enter after each. */
export async function addTasks(page: Page, titles: string[]): Promise<void> {
  const input = page.getByRole("textbox", { name: "Add a task" });
  for (const title of titles) {
    await input.fill(title);
    await input.press("Enter");
    await expect(page.getByRole("listitem").filter({ hasText: title }).first()).toBeVisible();
  }
}

/**
 * Waits until nothing is waiting to be sent. The banner shows waiting changes only after 2 seconds,
 * so its state is read rather than its text.
 */
export async function waitForSynced(page: Page): Promise<void> {
  await expect(page.locator(".sync-banner")).toHaveAttribute("data-kind", "synced", {
    timeout: 10_000,
  });
}

/** Goes up one page with the back arrow (feature 3b FR-011). */
export async function goBack(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Back", exact: true }).click();
}

/**
 * The titles of a list's incomplete tasks, top to bottom. Waits until the list shows `count`
 * tasks, so a list still filling up is not read too early.
 */
export async function taskTitles(page: Page, count: number): Promise<string[]> {
  const titles = page.locator("ul.tasks").first().locator(".task-title");
  await expect(titles).toHaveCount(count);
  return titles.allTextContents();
}

/** Taps a task's check circle, as a person does: the visible circle, not the hidden checkbox. */
export async function tapCheckCircle(page: Page, title: string): Promise<void> {
  await page
    .locator("label.check")
    .filter({ has: page.getByRole("checkbox", { name: `${title}, completed` }) })
    .click();
}

/**
 * Fakes the browser's push API in every page of the context (feature 6): `Notification` answers
 * "granted", and the service worker registration's push manager makes a subscription with a real
 * P-256 key to an address that does not exist, so nothing is ever delivered.
 */
export async function fakePushApi(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const state: { permission: NotificationPermission; subscription: object | null } = {
      permission: "default",
      subscription: null,
    };
    const base64url = (bytes: ArrayBuffer | Uint8Array) =>
      btoa(String.fromCharCode(...new Uint8Array(bytes)))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    const pushManager = {
      getSubscription: async () => state.subscription,
      subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
        const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
          "deriveBits",
        ]);
        const p256dh = base64url(await crypto.subtle.exportKey("raw", pair.publicKey));
        const auth = base64url(crypto.getRandomValues(new Uint8Array(16)));
        const endpoint = `https://push.example.invalid/${crypto.randomUUID()}`;
        const subscription = {
          endpoint,
          options: { applicationServerKey: new Uint8Array(applicationServerKey).buffer },
          toJSON: () => ({ endpoint, keys: { p256dh, auth } }),
          unsubscribe: async () => {
            if (state.subscription === subscription) state.subscription = null;
            return true;
          },
        };
        state.subscription = subscription;
        return subscription;
      },
    };
    const registration = { pushManager };
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: {
        get permission() {
          return state.permission;
        },
        requestPermission: async () => (state.permission = "granted"),
      },
    });
    Object.defineProperty(window, "PushManager", {
      configurable: true,
      value: function PushManager() {},
    });
    if (navigator.serviceWorker) {
      Object.defineProperty(navigator.serviceWorker, "ready", {
        configurable: true,
        get: () => Promise.resolve(registration),
      });
      Object.defineProperty(navigator.serviceWorker, "getRegistration", {
        configurable: true,
        value: async () => registration,
      });
    }
  });
}
