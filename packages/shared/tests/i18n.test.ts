import { describe, expect, it } from "vitest";
import { supportedLanguages, translations } from "../src/index.js";

describe("translations (principle VIII)", () => {
  const nbKeys = Object.keys(translations.nb).sort();
  const enKeys = Object.keys(translations.en).sort();

  it("has the same keys in nb and en", () => {
    expect(nbKeys).toEqual(enKeys);
  });

  it.each(supportedLanguages)("has no empty values in %s", (language) => {
    for (const [key, value] of Object.entries(translations[language])) {
      expect(value.trim(), `${language}: ${key}`).not.toBe("");
    }
  });

  it("keeps the {{version}} placeholder in every language", () => {
    for (const language of supportedLanguages) {
      expect(translations[language]["placeholder.version"]).toContain("{{version}}");
    }
  });
});
