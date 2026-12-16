import { describe, expect, it } from "vitest";
import { platformFrom } from "../../../src/auth/platform.js";

const headers = (values: Record<string, string>) => new Headers(values);

describe("platformFrom (feature 7 research R10)", () => {
  it.each([
    ["Android", "android"],
    ["iOS", "ios"],
    ["Windows", "desktop"],
    ["macOS", "desktop"],
    ["Linux", "desktop"],
    ["Chrome OS", "desktop"],
    ["Plan 9", "other"],
  ])("reads the client hint %s as %s", (hint, expected) => {
    expect(platformFrom(headers({ "sec-ch-ua-platform": `"${hint}"` }))).toBe(expected);
  });

  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Safari", "ios"],
    ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit Safari", "ios"],
    ["Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile", "android"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120", "desktop"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari", "desktop"],
    ["Mozilla/5.0 (X11; Linux x86_64) Firefox/120", "desktop"],
    ["Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/120", "desktop"],
    ["curl/8.0", "other"],
  ])("reads the User-Agent %s as %s", (agent, expected) => {
    expect(platformFrom(headers({ "user-agent": agent }))).toBe(expected);
  });

  it("lets the client hint win over the User-Agent", () => {
    expect(
      platformFrom(
        headers({
          "sec-ch-ua-platform": '"Android"',
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        }),
      ),
    ).toBe("android");
  });

  it("gives other for no headers", () => {
    expect(platformFrom(headers({}))).toBe("other");
    expect(platformFrom(null)).toBe("other");
  });
});
