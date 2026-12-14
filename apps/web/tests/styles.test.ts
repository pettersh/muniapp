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

  // Only names and email addresses may end with an ellipsis; their controls carry the whole text
  // for screen readers (feature 3b FR-006, SC-006). A task's list name on the smart lists is one
  // (feature 5 FR-008).
  it("cuts no text off, apart from names and email addresses with an ellipsis", () => {
    const ellipsis = ".profile-name, .profile-email, .list-row-name, .task-list-name";
    const oneLine = (selector: string) => selector.replace(/\s+/g, " ");
    for (const [selector, value] of declarations("white-space")) {
      if (value === "nowrap") expect([".visually-hidden", ellipsis]).toContain(oneLine(selector));
    }
    for (const [selector, value] of declarations("text-overflow")) {
      expect(value).toBe("ellipsis");
      expect(oneLine(selector)).toBe(ellipsis);
    }
  });

  it("tells completed tasks, overdue dates, list colors and offline by more than color", () => {
    expect(ruleFor(".task[data-completed] .task-title")).toMatch(/text-decoration:\s*line-through/);
    expect(ruleFor('.due[data-state="overdue"]')).toMatch(/font-weight:\s*600/);
    expect(ruleFor('.sync-banner[data-kind="offline"]::before')).toMatch(/content:/);
    // Lists show their color on the list icon next to the name; in grayscale the names tell them
    // apart.
    expect(ruleFor(".list-row-icon")).toMatch(/color:\s*var\(--list-color\)/);
    expect(ruleFor(".menu-item-check[data-selected]::before")).toMatch(/content:\s*"✓"/);
  });

  it("shows a focus ring on every new control", () => {
    for (const selector of [
      ".check[data-focus-visible]",
      ".icon-button[data-focus-visible]",
      ".drag-handle:focus-visible",
      ".disclosure[data-focus-visible]",
      ".switch[data-focus-visible]",
      ".profile-header[data-focus-visible]",
      ".list-row[data-focus-visible]",
      ".new-list-row[data-focus-visible]",
      ".menu-link[data-focus-visible]",
      ".row-button[data-focus-visible]",
      ".task-title[data-focus-visible]",
      ".calendar-cell[data-focus-visible]",
    ]) {
      expect(ruleFor(selector), selector).toMatch(/outline:\s*3px solid/);
    }
  });

  it("gives icon controls a 44 × 44 px target, and hover and pressed states (FR-012)", () => {
    const iconButton = ruleFor(".icon-button");
    expect(iconButton).toMatch(/min-width:\s*2\.75rem/);
    expect(iconButton).toMatch(/min-height:\s*2\.75rem/);
    expect(iconButton).toMatch(/background:\s*transparent/);
    expect(ruleFor(".icon-button[data-hovered]")).toMatch(/background:/);
    expect(ruleFor(".icon-button[data-pressed]")).toMatch(/background:/);
  });
});
