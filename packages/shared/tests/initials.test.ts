import { describe, expect, it } from "vitest";
import { initials } from "../src/index.js";

describe("initials (data-model.md Derived values)", () => {
  it.each([
    ["Kari Nordmann", "KN"],
    ["kari anne nordmann", "KN"],
    ["Kari", "K"],
    ["  Øystein   Åsen  ", "ØÅ"],
    ["😀 Kari", "K"],
    ["Kari 😀", "K"],
    ["😀 🎉", "?"],
    ["   ", "?"],
    ["", "?"],
    ["123 456", "?"],
    ["(Kari) Nordmann", "KN"],
  ])("%j gives %s", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});
