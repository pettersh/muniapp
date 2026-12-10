import { describe, expect, it } from "vitest";
import { handoffRedeemRequest, handoffStartRequest, handoffStatusResponse } from "../src/index.js";

describe("handoffStartRequest (data-model.md SignInHandoff.returnTo)", () => {
  it.each([
    [{ returnTo: "/settings" }, "/settings"],
    [{ returnTo: "/lists/1?x=2" }, "/lists/1?x=2"],
    [{ returnTo: "//evil.example" }, "/"],
    [{ returnTo: "/\\evil.example" }, "/"],
    [{ returnTo: "https://evil.example" }, "/"],
    [{ returnTo: "settings" }, "/"],
    [{ returnTo: 42 }, "/"],
    [{}, "/"],
  ])("%j returns to %s", (body, expected) => {
    expect(handoffStartRequest.parse(body)).toEqual({ returnTo: expected });
  });
});

describe("handoffRedeemRequest", () => {
  it("accepts exactly 6 digits", () => {
    expect(handoffRedeemRequest.parse({ code: "482913" })).toEqual({ code: "482913" });
  });

  it.each(["48291", "4829134", "48291a", " 482913", ""])("refuses %j", (code) => {
    expect(handoffRedeemRequest.safeParse({ code }).success).toBe(false);
  });
});

describe("handoffStatusResponse", () => {
  it.each(["waiting", "code_needed", "none"])("accepts %s", (state) => {
    expect(handoffStatusResponse.parse({ state })).toEqual({ state });
  });
});
