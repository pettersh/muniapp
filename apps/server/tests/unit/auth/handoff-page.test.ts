// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { handoffPageCsp, renderHandoffPage } from "../../../src/auth/handoff-page.js";

function load(html: string) {
  document.open();
  document.write(html);
  document.close();
}

afterEach(() => {
  document.documentElement.innerHTML = "";
});

describe("the handoff code page (contracts/http-api.md)", () => {
  it.each([
    ["nb", "Gå tilbake til Muni og skriv inn denne koden", "Kode: 4 8 2 9 1 3"],
    ["en", "Go back to Muni and enter this code", "Code: 4 8 2 9 1 3"],
  ] as const)(
    "in %s: lang, h1, the grouped code and its digit-by-digit label",
    (language, heading, label) => {
      load(renderHandoffPage(language, "482913"));
      expect(document.documentElement.lang).toBe(language);
      expect(document.querySelector("h1")?.textContent).toBe(heading);
      expect(document.querySelector(".code [aria-hidden=true]")?.textContent).toBe("482 913");
      expect(document.querySelector(".code .visually-hidden")?.textContent).toBe(label);
      expect(document.querySelector("button")?.getAttribute("onclick")).toBe("window.close()");
      expect(document.querySelectorAll("script")).toHaveLength(0);
    },
  );

  it.each(["nb", "en"] as const)("has no axe violations in %s", async (language) => {
    load(renderHandoffPage(language, "012345"));
    const results = await axe(document.documentElement, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    expect(results.violations).toEqual([]);
  });

  it("keeps a leading zero", () => {
    load(renderHandoffPage("en", "001234"));
    expect(document.querySelector(".code [aria-hidden=true]")?.textContent).toBe("001 234");
  });

  it("allows only the Close button's script", () => {
    expect(handoffPageCsp).toContain("default-src 'none'");
    expect(handoffPageCsp).toMatch(/script-src 'unsafe-hashes' 'sha256-[A-Za-z0-9+/=]+'/);
  });
});
