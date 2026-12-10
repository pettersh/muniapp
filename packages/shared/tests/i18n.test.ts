import { describe, expect, it } from "vitest";
import {
  parseAcceptLanguage,
  pickLanguage,
  supportedLanguages,
  translate,
  translations,
} from "../src/index.js";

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

  it("keeps the placeholders of the English text in every language", () => {
    for (const [key, value] of Object.entries(translations.en)) {
      const placeholders = value.match(/\{\{\w+\}\}/g) ?? [];
      for (const language of supportedLanguages) {
        for (const placeholder of placeholders) {
          expect(translations[language][key as keyof typeof translations.en], key).toContain(
            placeholder,
          );
        }
      }
    }
  });
});

describe("parseAcceptLanguage and pickLanguage", () => {
  it.each([
    ["nb-NO,nb;q=0.9,en;q=0.8", "nb"],
    ["en-GB,en;q=0.9,nb;q=0.8", "en"],
    ["de;q=0.5, nn;q=0.9", "nb"],
    ["fr", "en"],
    ["", "en"],
  ])("%j gives %s", (header, expected) => {
    expect(pickLanguage(parseAcceptLanguage(header))).toBe(expected);
  });

  it("orders by quality", () => {
    expect(parseAcceptLanguage("en;q=0.2, nb, *;q=0.1")).toEqual(["nb", "en"]);
  });
});

describe("translate", () => {
  it("fills placeholders", () => {
    expect(translate("en", "handoffPage.codeLabel", { digits: "4 8 2" })).toBe("Code: 4 8 2");
  });
});
