import { translations } from "@muni/shared";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/errors/error-boundary";

// The root error boundary and the error page (feature 8 US8, contracts/screens.md). No i18next is
// set up in this file: the page must read the bundled translations by itself.

function Broken(): never {
  throw new TypeError("Cannot read properties of undefined (reading 'title')");
}

function languageIs(languages: string[]) {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 202 })),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the error boundary", () => {
  it("shows the error page, focuses its heading and offers Reload", async () => {
    languageIs(["en"]);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe(translations.en["errorPage.heading"]);
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByText(translations.en["errorPage.text"])).toBeTruthy();
    expect(screen.getByRole("button", { name: translations.en["errorPage.reload"] })).toBeTruthy();
  });

  it("reports the render error with the source render, scrubbed", async () => {
    languageIs(["en"]);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    const post = fetch as ReturnType<typeof vi.fn>;
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    const reports = JSON.parse(post.mock.calls[0]![1].body).reports;
    expect(reports[0]).toMatchObject({
      source: "render",
      kind: "TypeError",
      message: "Cannot read properties of undefined (reading ‹text›)",
    });
  });

  it("reloads the page with Reload", async () => {
    languageIs(["en"]);
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload, pathname: "/" });
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    await userEvent.click(
      screen.getByRole("button", { name: translations.en["errorPage.reload"] }),
    );
    expect(reload).toHaveBeenCalled();
  });

  it("shows its texts in the device's language, with no i18next set up", () => {
    languageIs(["nb-NO", "en"]);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      translations.nb["errorPage.heading"],
    );
    expect(screen.getByRole("button", { name: translations.nb["errorPage.reload"] })).toBeTruthy();
  });

  it("shows the children when nothing fails", () => {
    render(
      <ErrorBoundary>
        <p>All fine</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText("All fine")).toBeTruthy();
  });

  it("holds no text of its own", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const source = readFileSync(resolve(process.cwd(), "src/errors/error-boundary.tsx"), "utf8");
    // Every visible string comes from `t[...]`: no JSX text between tags apart from expressions.
    const jsx = source.slice(source.indexOf("return ("));
    expect(jsx.match(/>\s*[A-Za-z][^<{]*</g) ?? []).toEqual([]);
  });

  it.each([["en"], ["nb"]])("has no axe violations in %s", async (language) => {
    languageIs([language]);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    const results = await axe(document.body, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    expect(results.violations).toEqual([]);
  });
});
