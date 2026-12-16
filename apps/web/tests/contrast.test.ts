// @vitest-environment node
import fs from "node:fs";
import { listColors } from "@muni/shared";
import { describe, expect, it } from "vitest";
import { smartListColors } from "../src/lists/smart-colors";

// jsdom does no layout, so axe cannot check colour contrast. This test checks the colour tokens in
// styles.css against WCAG 2.1 AA (4.5:1 for normal text) in light and dark mode (NF-17).

const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

function tokens(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]),
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
const modes = {
  light: tokens(css.slice(0, darkStart)),
  dark: tokens(css.slice(darkStart)),
};

describe.each(Object.entries(modes))("%s mode", (_mode, colors) => {
  it.each(["text", "muted", "accent", "danger"])("%s has at least 4.5:1 contrast", (name) => {
    expect(colors[name], name).toBeDefined();
    expect(contrast(colors[name]!, colors.background!)).toBeGreaterThanOrEqual(4.5);
  });

  it("has at least 4.5:1 for text on the accent colour, as on buttons and initials", () => {
    expect(contrast(colors["on-accent"]!, colors.accent!)).toBeGreaterThanOrEqual(4.5);
  });

  it("has at least 4.5:1 for text on the surface colour, as in the offline notice", () => {
    expect(contrast(colors.text!, colors.surface!)).toBeGreaterThanOrEqual(4.5);
  });

  // Task cards, the input card and its chips are on the surface colour: titles, due dates,
  // "Overdue" and the placeholder (feature 3b, Microsoft To Do layout).
  it.each(["muted", "danger"])("%s text has at least 4.5:1 on the surface colour", (name) => {
    expect(contrast(colors[name]!, colors.surface!)).toBeGreaterThanOrEqual(4.5);
  });

  // Icons are drawn in these colors, on the background or on the hover and pressed surface
  // (feature 3b FR-012, WCAG 1.4.11).
  it.each(["text", "muted", "accent"])(
    "%s icons have at least 3:1 on background and surface",
    (name) => {
      expect(contrast(colors[name]!, colors.background!)).toBeGreaterThanOrEqual(3);
      expect(contrast(colors[name]!, colors.surface!)).toBeGreaterThanOrEqual(3);
    },
  );

  // The bars of the Usage and health charts (feature 7 research R13, WCAG 1.4.11): the accent on
  // the track, and the track's outline against the page.
  it("has at least 3:1 for the bar of a chart on its track and the track's outline", () => {
    expect(contrast(colors.accent!, colors.surface!)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.border!, colors.background!)).toBeGreaterThanOrEqual(3);
  });

  it("has at least 3:1 for borders of fields and cards (WCAG 1.4.11)", () => {
    expect(contrast(colors.border!, colors.background!)).toBeGreaterThanOrEqual(3);
  });
});

// The list colors (feature 3 research R14, UX-03, FR-024): the title in the list's color needs
// 4.5:1 against the background, buttons and the plus button 3:1 (WCAG 1.4.11), and text on a
// button in the list's color 4.5:1.
describe.each(Object.entries(modes))("list colors in %s mode", (_mode, colors) => {
  it.each(listColors)("%s has 4.5:1 against the background, so 3:1 for buttons too", (name) => {
    const color = colors[`list-${name}`];
    expect(color, name).toBeDefined();
    expect(contrast(color!, colors.background!)).toBeGreaterThanOrEqual(4.5);
  });

  // The check circle, the star and the arrow square sit on task cards in the surface colour.
  it.each(listColors)("%s has 3:1 on the surface colour, for icons on cards", (name) => {
    expect(contrast(colors[`list-${name}`]!, colors.surface!)).toBeGreaterThanOrEqual(3);
  });

  it.each(listColors)("%s has 4.5:1 for text on a button in that color", (name) => {
    expect(contrast(colors["on-list"]!, colors[`list-${name}`]!)).toBeGreaterThanOrEqual(4.5);
  });
});

// My Day, Important and Planned use list colors for their titles and controls (feature 5 FR-012,
// FR-039): the title needs 4.5:1 on the background, icons 3:1 on the task cards.
describe.each(Object.entries(modes))("smart list colors in %s mode", (_mode, colors) => {
  it.each(Object.entries(smartListColors))(
    "%s (%s) meets the title and icon contrast",
    (_, name) => {
      const color = colors[`list-${name}`];
      expect(color, name).toBeDefined();
      expect(contrast(color!, colors.background!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color!, colors.surface!)).toBeGreaterThanOrEqual(3);
    },
  );
});

// Feature 7b (FR-035): the badge on the Admin link is text on the accent colour, and the verdict's
// icons and words sit on the surface colour: the check in the accent colour, the warning in the
// danger colour. Icons need 3:1 (WCAG 1.4.11) and the words 4.5:1.
describe.each(Object.entries(modes))("the badge and the verdict in %s mode", (_mode, colors) => {
  it("has at least 4.5:1 for the count on the badge", () => {
    expect(contrast(colors["on-accent"]!, colors.accent!)).toBeGreaterThanOrEqual(4.5);
  });

  it("has at least 3:1 for the check and the warning on the verdict's surface", () => {
    expect(contrast(colors.accent!, colors.surface!)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.danger!, colors.surface!)).toBeGreaterThanOrEqual(3);
  });

  it("has at least 4.5:1 for the verdict's words, in both colours, and for the notes", () => {
    expect(contrast(colors.accent!, colors.surface!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.danger!, colors.surface!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.muted!, colors.surface!)).toBeGreaterThanOrEqual(4.5);
  });

  it("has at least 3:1 for the quote's bar, which is a border", () => {
    expect(contrast(colors.border!, colors.background!)).toBeGreaterThanOrEqual(3);
  });
});
