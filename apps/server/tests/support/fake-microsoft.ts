// Drives sign-in against the fake Microsoft (research R12). The app runs in-process; the fake runs
// as a real HTTP server, because Better Auth calls its token endpoint over the network. Each
// `Browser` keeps its own cookies, like a browser or the iPhone Safari sheet.
import { randomUUID } from "node:crypto";
import type { PushSender } from "../../src/push/send.js";
import type { AppOptions } from "../../src/app.js";
import type { AlertTargets } from "../../src/admin/alert-test.js";
import type { HealthCounters } from "../../src/health/counters.js";
import type { LiveHub } from "../../src/live/hub.js";
import { afterAll, beforeAll, beforeEach } from "vitest";
import {
  startFakeMicrosoft,
  type FakeIdentity,
  type FakeMicrosoft,
} from "../../scripts/fake-microsoft.js";
import { createApp } from "../../src/app.js";
import * as schema from "../../src/db/schema.js";
import { AccessRules } from "../../src/auth/access-rules.js";
import { AllowlistStore } from "../../src/auth/allowlist-store.js";
import { createAuth } from "../../src/auth/auth.js";
import { loadConfig } from "../../src/config.js";
import { WriteGate } from "../../src/db/write-gate.js";
import { Health } from "../../src/health.js";
import { createLogger } from "../../src/logger.js";
import { temporaryDatabase } from "../unit/helpers.js";

export { personalAccountTenant, oidFor } from "../../scripts/fake-microsoft.js";

export const appUrl = "http://muni.test";

/**
 * Each browser gets its own client address, so Better Auth's rate limit (3 sign-in starts per 10 s
 * per address, research R17) counts them apart, as it would count real devices.
 */
let addressCounter = 0;
export function nextAddress(): string {
  addressCounter++;
  return `10.${(addressCounter >> 16) & 255}.${(addressCounter >> 8) & 255}.${addressCounter & 255}`;
}

/**
 * Microsoft Graph, where Better Auth fetches the user's picture during sign-in (feature 3b research
 * R3). The fake Microsoft's tokens mean nothing to the real Graph, so it is answered here: by default
 * with 404, no picture. A test sets `answer` to give a picture, an error, or to throw as a network
 * error does. `requests` counts the calls.
 */
export const graph = {
  answer: (_url: string): Response | Promise<Response> => new Response(null, { status: 404 }),
  requests: 0,
};

const graphOrigin = "https://graph.microsoft.com/";

/** Starts the fake Microsoft once for the test file, and answers for Microsoft Graph. */
export function useFakeMicrosoft(): () => FakeMicrosoft {
  let fake: FakeMicrosoft | undefined;
  const realFetch = globalThis.fetch;
  beforeAll(async () => {
    fake = await startFakeMicrosoft({ port: 0 });
    globalThis.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith(graphOrigin)) return realFetch(input, init);
      graph.requests++;
      return graph.answer(url);
    };
  });
  beforeEach(() => {
    graph.answer = () => new Response(null, { status: 404 });
    graph.requests = 0;
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await fake?.close();
  });
  return () => {
    if (!fake) throw new Error("The fake Microsoft has not started");
    return fake;
  };
}

export interface TestAppOptions {
  adminEmail?: string;
  allowedEmails?: string;
  /** Set false to run without sign-in configured. */
  signIn?: boolean;
  gate?: WriteGate;
  /** Reuse a database, as a new app instance with new configuration would. */
  database?: ReturnType<typeof temporaryDatabase>;
  /** Shorter ping and session-check intervals for the live stream. */
  liveTimings?: { pingMs?: number; sessionCheckMs?: number };
  /** Web push (feature 6). Default: turned off. */
  push?: PushSender;
  /** The error counters of the health section (feature 8). */
  counters?: HealthCounters;
  /** The live hub, to read the number of open streams (feature 8). */
  liveHub?: LiveHub;
  /** What the alert test acts on (feature 8). */
  alertTargets?: AlertTargets;
  /** The sources of the health section (feature 8). */
  healthSources?: AppOptions["healthSources"];
}

/** Who added the seeded addresses: no user, since the tests start with none (ADR-024). */
export const seededBy = "00000000-0000-4000-8000-00000000a11e";

/**
 * Puts addresses on the allowlist, as the administrator would on the admin page (feature 4,
 * ADR-024). The rows name no real user, so the foreign key is turned off while they are written.
 * A database reused from an earlier app keeps its rows.
 */
export function seedAllowlist(
  database: ReturnType<typeof temporaryDatabase>,
  emails: string,
): void {
  const listed = new Set(
    database.db
      .select({ email: schema.allowedEmail.email })
      .from(schema.allowedEmail)
      .all()
      .map((row) => row.email),
  );
  const fresh = emails
    .split(/[\s,;]+/)
    .filter((email) => email !== "" && !listed.has(email.toLowerCase()));
  if (fresh.length === 0) return;
  database.sqlite.pragma("foreign_keys = OFF");
  try {
    for (const email of fresh) {
      database.db
        .insert(schema.allowedEmail)
        .values({ id: randomUUID(), email: email.toLowerCase(), addedBy: seededBy, addedAt: 1 })
        .run();
    }
  } finally {
    database.sqlite.pragma("foreign_keys = ON");
  }
}

/** A migrated database, the app with sign-in against the fake, and the captured log lines. */
export function createTestApp(fake: FakeMicrosoft, options: TestAppOptions = {}) {
  const database = options.database ?? temporaryDatabase();
  const logLines: string[] = [];
  const logger = createLogger("debug", { write: (line: string) => logLines.push(line) });
  const config = loadConfig({
    APP_URL: appUrl,
    ...(options.signIn === false
      ? {}
      : {
          // Built, not written out, so the secret scan does not take a test value for a key.
          BETTER_AUTH_SECRET: "test".repeat(12),
          MICROSOFT_CLIENT_ID: "fake-client",
          MICROSOFT_CLIENT_SECRET: "fake-client-secret",
          MICROSOFT_AUTHORITY: fake.url,
        }),
    ADMIN_EMAIL: options.adminEmail ?? "admin@example.com",
  });
  const gate = options.gate ?? WriteGate.alwaysOpen();
  const alertTargets: AlertTargets = options.alertTargets ?? {};
  seedAllowlist(database, options.allowedEmails ?? "kari@example.com");
  const rules = new AccessRules({
    adminEmail: config.access.adminEmail,
    allowlist: new AllowlistStore(database.db, gate),
  });
  const auth = createAuth({ config, db: database.db, gate, logger, rules });
  const health = new Health({
    version: "test",
    writerLease: () => true,
    replicating: () => true,
    mayWrite: () => gate.isOpen(),
  });
  const app = createApp({
    version: "test",
    health,
    logger,
    webDistPath: "/nonexistent",
    auth,
    rules,
    appUrl,
    db: database.db,
    gate,
    liveTimings: options.liveTimings,
    push: options.push,
    counters: options.counters,
    liveHub: options.liveHub,
    alertTargets,
    healthSources: options.healthSources,
  });
  return {
    app,
    auth,
    rules,
    database,
    db: database.db,
    sqlite: database.sqlite,
    logLines,
    logger,
    alertTargets,
    gate,
    fake,
    /** A new browser with its own cookies and its own client address. */
    browser: (address = nextAddress()) => new Browser(app, fake, address),
  };
}

export type TestApp = ReturnType<typeof createTestApp>;

interface StoredCookie {
  value: string;
  path: string;
}

export interface FollowResult {
  status: number;
  /** Where the browser ended up outside `/api`, such as `/settings` or `/sign-in?error=…`. */
  location: string | null;
  response: Response;
  /** Every `set-cookie` header seen on the way. */
  setCookies: string[];
}

export class Browser {
  readonly cookies = new Map<string, StoredCookie>();

  constructor(
    /** The app this browser talks to. Can be swapped for a new instance on the same database. */
    public app: ReturnType<typeof createApp>,
    private readonly fake: FakeMicrosoft,
    /** The address the ingress puts in `x-forwarded-for`. */
    readonly address: string,
  ) {}

  cookieHeader(path: string): string {
    return [...this.cookies.entries()]
      .filter(([, cookie]) => path.startsWith(cookie.path))
      .map(([name, cookie]) => `${name}=${cookie.value}`)
      .join("; ");
  }

  /** The session cookie's value, if any. */
  sessionCookie(): string | undefined {
    return [...this.cookies.entries()].find(([name]) => name.endsWith("session_token"))?.[1].value;
  }

  /** The session token in the session cookie, without its signature. */
  sessionToken(): string | undefined {
    const value = this.sessionCookie();
    return value ? decodeURIComponent(value).split(".")[0] : undefined;
  }

  /**
   * Runs a sign-in up to Better Auth's callback, and stops there: the browser then holds an
   * unconfirmed session.
   */
  async signInUnconfirmed(identity: FakeIdentity, callbackURL?: string): Promise<Response> {
    const { microsoftUrl } = callbackURL
      ? await this.startSocial(callbackURL)
      : await this.startSignIn();
    const callback = await this.approveAtMicrosoft(microsoftUrl, identity);
    return this.request(callback);
  }

  /** Better Auth's social sign-in with any callback URL, without a handoff. */
  async startSocial(callbackURL: string): Promise<{ microsoftUrl: URL }> {
    const social = await this.request("/api/auth/sign-in/social", {
      method: "POST",
      json: { provider: "microsoft", callbackURL, errorCallbackURL: "/sign-in" },
    });
    if (social.status !== 200) throw new Error(`sign-in/social answered ${social.status}`);
    const { url } = (await social.json()) as { url: string };
    return { microsoftUrl: new URL(url) };
  }

  private store(response: Response): string[] {
    const setCookies = response.headers.getSetCookie();
    for (const header of setCookies) {
      const [pair = "", ...attributes] = header.split(";").map((part) => part.trim());
      const index = pair.indexOf("=");
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      const attr = (key: string) =>
        attributes.find((a) => a.toLowerCase().startsWith(`${key.toLowerCase()}=`))?.split("=")[1];
      const maxAge = attr("Max-Age");
      const expires = attr("Expires");
      const expired =
        value === "" ||
        (maxAge !== undefined && Number(maxAge) <= 0) ||
        (expires !== undefined && new Date(expires).getTime() <= Date.now());
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, { value, path: attr("Path") ?? "/" });
    }
    return setCookies;
  }

  /** A request to the app from this browser. JSON bodies are sent as the app's own `fetch` would. */
  async request(
    path: string,
    init: { method?: string; json?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    const cookie = this.cookieHeader(path.split("?")[0] ?? path);
    if (cookie && !headers.has("cookie")) headers.set("cookie", cookie);
    if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", this.address);
    if (init.json !== undefined) headers.set("content-type", "application/json");
    if (method !== "GET" && !headers.has("origin") && !init.headers?.["origin"]) {
      headers.set("origin", appUrl);
    }
    const response = await this.app.request(`${appUrl}${path}`, {
      method,
      headers,
      body: init.json === undefined ? undefined : JSON.stringify(init.json),
    });
    this.store(response);
    return response;
  }

  /** Follows redirects inside `/api`, as a browser navigation would. */
  async follow(path: string): Promise<FollowResult> {
    const setCookies: string[] = [];
    let next = path;
    for (let hop = 0; hop < 10; hop++) {
      const response = await this.request(next);
      setCookies.push(...response.headers.getSetCookie());
      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || !location) {
        return { status: response.status, location: null, response, setCookies };
      }
      const target = new URL(location, appUrl);
      const relative = `${target.pathname}${target.search}`;
      if (target.origin !== appUrl || !target.pathname.startsWith("/api/")) {
        return { status: response.status, location: relative, response, setCookies };
      }
      next = relative;
    }
    throw new Error("Too many redirects");
  }

  /**
   * Starts a sign-in as the app does: a handoff, then Better Auth's social sign-in, with an
   * invitation token in `additionalData` when one is given (feature 4 research R5).
   */
  async startSignIn(
    returnTo = "/",
    invitation?: string,
    extra: { muniInvitation?: string } = {},
  ): Promise<{ handoffId: string; microsoftUrl: URL }> {
    const start = await this.request("/api/auth/handoff/start", {
      method: "POST",
      json: { returnTo },
    });
    if (start.status !== 200) throw new Error(`handoff/start answered ${start.status}`);
    const { handoffId } = (await start.json()) as { handoffId: string };
    const social = await this.request("/api/auth/sign-in/social", {
      method: "POST",
      json: {
        provider: "microsoft",
        callbackURL: `/api/auth/handoff/complete?h=${handoffId}`,
        errorCallbackURL: "/sign-in",
        ...(invitation || extra.muniInvitation
          ? {
              additionalData: {
                ...(invitation ? { invitation } : {}),
                ...(extra.muniInvitation ? { muniInvitation: extra.muniInvitation } : {}),
              },
            }
          : {}),
      },
    });
    if (social.status !== 200) throw new Error(`sign-in/social answered ${social.status}`);
    const { url } = (await social.json()) as { url: string };
    return { handoffId, microsoftUrl: new URL(url) };
  }

  /** Signs in at the fake Microsoft, and returns the callback URL Microsoft redirects to. */
  async approveAtMicrosoft(
    microsoftUrl: URL,
    identity: FakeIdentity & { cancel?: boolean },
  ): Promise<string> {
    if (!microsoftUrl.toString().startsWith(this.fake.url)) {
      throw new Error("The sign-in does not go to the fake Microsoft");
    }
    const form = new URLSearchParams();
    for (const name of ["redirect_uri", "state", "code_challenge", "client_id"]) {
      form.set(name, microsoftUrl.searchParams.get(name) ?? "");
    }
    for (const [name, value] of Object.entries(identity)) {
      if (value !== undefined && name !== "cancel") form.set(name, String(value));
    }
    if (identity.cancel) form.set("cancel", "1");
    const response = await fetch(`${microsoftUrl.origin}${microsoftUrl.pathname}`, {
      method: "POST",
      body: form,
      redirect: "manual",
    });
    const location = response.headers.get("location");
    if (response.status !== 302 || !location)
      throw new Error("The fake Microsoft did not redirect");
    const callback = new URL(location);
    return `${callback.pathname}${callback.search}`;
  }

  /**
   * The whole sign-in. The callback runs in `callbackIn`, which is this browser unless another is
   * given (the iPhone Safari sheet case).
   */
  async signIn(
    identity: FakeIdentity & { cancel?: boolean },
    options: {
      returnTo?: string;
      callbackIn?: Browser;
      invitation?: string;
      muniInvitation?: string;
    } = {},
  ): Promise<FollowResult & { handoffId: string }> {
    const { handoffId, microsoftUrl } = await this.startSignIn(
      options.returnTo,
      options.invitation,
      { muniInvitation: options.muniInvitation },
    );
    const callback = await this.approveAtMicrosoft(microsoftUrl, identity);
    const result = await (options.callbackIn ?? this).follow(callback);
    return { ...result, handoffId };
  }
}
