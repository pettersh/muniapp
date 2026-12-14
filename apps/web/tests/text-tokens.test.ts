// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";

// The text sizes of feature 3b (research R2, FR-010, UX-18): every font-size in styles.css uses one
// of five tokens, the tokens hold the sizes the spec asks for, and on iPhone the system font
// (Dynamic Type) is used with a scale that keeps those sizes.

const css = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("text tokens (FR-010)", () => {
  it("uses a --text-* token for every font-size", () => {
    const sizes = [...plain.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1]!.trim());
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toMatch(/^var\(--text-(body|list|name|title|small)\)$/);
  });

  it.each([
    ["body", "0.9375rem"],
    ["list", "1rem"],
    ["name", "1.0625rem"],
    ["title", "1.5rem"],
    ["small", "0.8125rem"],
  ])("--text-%s is %s, scaled by --rem-scale", (name, size) => {
    expect(plain).toContain(`--text-${name}: calc(${size} * var(--rem-scale));`);
  });

  it("follows Dynamic Type on iPhone with the system font, scaled back to 16 px", () => {
    const block = plain.slice(plain.indexOf("@supports (font: -apple-system-body)"));
    expect(block).toMatch(/font:\s*-apple-system-body/);
    expect(block).toMatch(/--rem-scale:\s*calc\(16 \/ 17\)/);
    expect(plain).toMatch(/:root\s*\{[^}]*--rem-scale:\s*1;/);
  });
});
