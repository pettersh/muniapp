import type { MeResponse } from "@muni/shared";
import { cleanup, render } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, vi } from "vitest";
import { axe } from "vitest-axe";
import { resetOffline } from "../src/api";
import { resetAnnouncer } from "../src/components/announcer";
import { resetDatabase } from "../src/store/db";
import { idle, stopSync } from "../src/store/sync";
import { App } from "../src/app";
import { resetPageFocus } from "../src/components/page";
import { createI18n } from "../src/i18n";

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

type Handler = (call: Call) => Response | "offline" | Promise<Response | "offline">;

/** Answers the app's requests by "METHOD /path". Unknown requests get 404. */
export function mockApi(routes: Record<string, Handler>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = String(input);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      const call = { method, path, body };
      calls.push(call);
      const handler = routes[`${method} ${path.split("?")[0]}`];
      const answer = handler
        ? await handler(call)
        : Response.json({ error: "not_found" }, { status: 404 });
      if (answer === "offline") throw new TypeError("Failed to fetch");
      return answer;
    }),
  );
  return calls;
}

export const kari: MeResponse = {
  id: "6f1c0000-0000-4000-8000-000000000001",
  displayName: "Kari Nordmann",
  initials: "KN",
  email: "kari@example.com",
  language: null,
  isAdmin: false,
  confirmDelete: true,
};

export const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });

/** Where the app is now, read from the router. */
export const current = { location: "" };

function LocationProbe() {
  const location = useLocation();
  current.location = `${location.pathname}${location.search}`;
  return null;
}

/** Renders the app at `path`, on a device whose languages are `languages`. */
export async function renderApp(path: string, languages: string[] = ["en"]) {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
  const i18n = await createI18n(languages);
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <LocationProbe />
      </MemoryRouter>
    </I18nextProvider>,
  );
}

export async function expectNoAxeViolations() {
  const results = await axe(document.body, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
  });
  return results.violations;
}

beforeEach(async () => {
  stopSync();
  await idle();
  await resetDatabase();
  resetAnnouncer();
  localStorage.clear();
  sessionStorage.clear();
  resetOffline();
  resetPageFocus();
  current.location = "";
});

afterEach(async () => {
  cleanup();
  stopSync();
  await idle();
  // React Aria's live announcer leaves its region in the body, pointing at removed messages.
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
