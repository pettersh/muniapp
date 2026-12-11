// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";

// jsdom does no layout, so these read styles.css (FR-043, SC-012, T063): text follows the system
// text size, nothing is cut off at 200 %, and states are told by more than color.

const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

/** Every rule, as [selector, declarations]. */
function rules(): Array<[string, string]> {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!]);
}

function declarations(property: string): Array<[string, string]> {
  return rules().flatMap(([selector, body]) =>
    [...body.matchAll(new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+)`, "g"))].map(
      (m): [string, string] => [selector, m[1]!.trim()],
    ),
  );
}

function ruleFor(selector: string): string {
  const found = rules().find(([s]) =>
    s
      .split(",")
      .map((x) => x.trim())
      .includes(selector),
  );
  expect(found, `a rule for ${selector}`).toBeTruthy();
  return found![1];
}

describe("styles (T063)", () => {
  it("sizes text, line heights and control heights in relative units", () => {
    for (const property of ["font-size", "line-height", "min-height", "max-width"]) {
      for (const [selector, value] of declarations(property)) {
        expect(value, `${property} in ${selector}`).not.toMatch(/\d+px/);
      }
    }
  });

  it("cuts no text off: no nowrap or ellipsis outside the visually hidden helper", () => {
    for (const [selector, value] of declarations("white-space")) {
      if (value === "nowrap") expect(selector).toBe(".visually-hidden");
    }
    expect(declarations("text-overflow")).toEqual([]);
  });

  it("tells completed tasks, overdue dates, list colors and offline by more than color", () => {
    expect(ruleFor(".task[data-completed] .task-title")).toMatch(/text-decoration:\s*line-through/);
    expect(ruleFor('.due[data-state="overdue"]')).toMatch(/font-weight:\s*600/);
    expect(ruleFor('.sync-banner[data-kind="offline"]::before')).toMatch(/content:/);
    // Lists show their color as a mark next to the name, and as the thick left border.
    expect(ruleFor(".list-mark")).toMatch(/border-radius/);
    expect(ruleFor(".menu-item-check[data-selected]::before")).toMatch(/content:\s*"✓"/);
  });

  it("shows a focus ring on every new control", () => {
    for (const selector of [
      ".check[data-focus-visible]",
      ".icon-button[data-focus-visible]",
      ".drag-handle:focus-visible",
      ".plus-button[data-focus-visible]",
      ".disclosure[data-focus-visible]",
      ".switch[data-focus-visible]",
      ".list-link[data-focus-visible]",
      ".task-title[data-focus-visible]",
      ".calendar-cell[data-focus-visible]",
    ]) {
      expect(ruleFor(selector), selector).toMatch(/outline:\s*3px solid/);
    }
  });
});
