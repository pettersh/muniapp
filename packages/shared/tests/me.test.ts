import { describe, expect, it } from "vitest";
import { meResponse, updateMeRequest } from "../src/index.js";

describe("updateMeRequest (data-model.md User.name, User.language)", () => {
  it.each([
    ["one character", "K", "K"],
    ["50 characters", "a".repeat(50), "a".repeat(50)],
    ["trimmed to 50", `  ${"a".repeat(50)}  `, "a".repeat(50)],
    ["50 emoji, one code point each", "😀".repeat(50), "😀".repeat(50)],
  ])("accepts %s", (_label, input, expected) => {
    expect(updateMeRequest.parse({ displayName: input })).toEqual({ displayName: expected });
  });

  it.each([
    ["empty", ""],
    ["only spaces", "    "],
    ["51 characters", "a".repeat(51)],
    ["51 emoji", "😀".repeat(51)],
  ])("refuses %s", (_label, input) => {
    expect(updateMeRequest.safeParse({ displayName: input }).success).toBe(false);
  });

  it("reports too_big for a long name", () => {
    const result = updateMeRequest.safeParse({ displayName: "a".repeat(51) });
    expect(result.error?.issues[0]).toMatchObject({ code: "too_big", path: ["displayName"] });
  });

  it("accepts nb and en, and refuses other languages", () => {
    expect(updateMeRequest.parse({ language: "en" })).toEqual({ language: "en" });
    expect(updateMeRequest.safeParse({ language: "fr" }).success).toBe(false);
  });

  it("requires at least one field, and refuses unknown fields", () => {
    expect(updateMeRequest.safeParse({}).success).toBe(false);
    expect(updateMeRequest.safeParse({ email: "x@example.com" }).success).toBe(false);
  });
});

describe("meResponse", () => {
  it("allows a null language", () => {
    expect(
      meResponse.parse({
        id: "1",
        displayName: "Kari",
        initials: "K",
        email: "kari@example.com",
        language: null,
        isAdmin: false,
        confirmDelete: true,
      }).language,
    ).toBeNull();
  });
});
