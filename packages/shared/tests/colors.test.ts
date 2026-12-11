import { describe, expect, it } from "vitest";
import { listColor, listColors, nextColor } from "../src/index.js";

describe("list colors (research R14, FR-002)", () => {
  it("has 8 distinct colors", () => {
    expect(new Set(listColors).size).toBe(8);
  });

  it("gives the first color to the first list", () => {
    expect(nextColor(null)).toBe(listColors[0]);
  });

  it("gives the color after the newest list's, and wraps around", () => {
    expect(nextColor(listColors[0])).toBe(listColors[1]);
    expect(nextColor(listColors[7])).toBe(listColors[0]);
  });

  it("starts over after an unknown color", () => {
    expect(nextColor("chartreuse")).toBe(listColors[0]);
  });

  it("accepts only the 8 names", () => {
    expect(listColor.safeParse("blue").success).toBe(true);
    expect(listColor.safeParse("#0000ff").success).toBe(false);
  });
});
