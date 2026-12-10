// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";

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

  it("has at least 3:1 for borders of fields and cards (WCAG 1.4.11)", () => {
    expect(contrast(colors.border!, colors.background!)).toBeGreaterThanOrEqual(3);
  });
});
