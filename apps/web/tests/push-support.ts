import { afterEach, vi, type Mock } from "vitest";

/**
 * A browser with the push API faked (feature 6): `Notification`, `PushManager` and a service worker
 * registration whose push manager keeps one subscription.
 */

/** A made-up public key, built from the byte 4 and the bytes 1 to 64. Not a real key. */
export const serverKey = Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]).toString(
  "base64url",
);

export interface FakeBrowser {
  permission: NotificationPermission;
  subscription: FakeSubscription | null;
  requestPermission: Mock<() => Promise<NotificationPermission>>;
  subscribe: Mock<(options: { applicationServerKey: Uint8Array }) => Promise<FakeSubscription>>;
}

export class FakeSubscription {
  readonly endpoint: string;
  readonly options: { applicationServerKey: ArrayBuffer | null };
  constructor(
    private readonly browser: FakeBrowser,
    key: Uint8Array | null,
    endpoint = `https://push.example.test/${crypto.randomUUID()}`,
  ) {
    this.endpoint = endpoint;
    this.options = { applicationServerKey: key ? key.slice().buffer : null };
  }
  toJSON() {
    return { endpoint: this.endpoint, keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } };
  }
  async unsubscribe() {
    if (this.browser.subscription === this) this.browser.subscription = null;
    return true;
  }
}

export function fakePushBrowser(
  options: {
    permission?: NotificationPermission;
    /** What the browser's question answers. */
    answer?: NotificationPermission;
    userAgent?: string;
    standalone?: boolean;
    maxTouchPoints?: number;
    pushManager?: boolean;
  } = {},
): FakeBrowser {
  const browser: FakeBrowser = {
    permission: options.permission ?? "default",
    subscription: null,
    requestPermission: vi.fn(async () => {
      browser.permission = options.answer ?? "granted";
      return browser.permission;
    }),
    subscribe: vi.fn(async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
      browser.subscription = new FakeSubscription(browser, applicationServerKey);
      return browser.subscription;
    }),
  };
  const registration = {
    pushManager: {
      getSubscription: async () => browser.subscription,
      subscribe: browser.subscribe,
    },
  };
  if (options.pushManager !== false) vi.stubGlobal("PushManager", function PushManager() {});
  vi.stubGlobal("Notification", {
    get permission() {
      return browser.permission;
    },
    requestPermission: browser.requestPermission,
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      ready: Promise.resolve(registration),
      getRegistration: async () => registration,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  });
  if (options.userAgent) vi.spyOn(navigator, "userAgent", "get").mockReturnValue(options.userAgent);
  if (options.maxTouchPoints !== undefined) {
    Object.defineProperty(navigator, "maxTouchPoints", {
      configurable: true,
      value: options.maxTouchPoints,
    });
  }
  if (options.standalone) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(display-mode: standalone)",
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }
  return browser;
}

afterEach(() => {
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  delete (navigator as { maxTouchPoints?: unknown }).maxTouchPoints;
});
