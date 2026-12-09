import en from "./en.json" with { type: "json" };
import nb from "./nb.json" with { type: "json" };

/** The languages Muni supports (NF-18). The first is used when nothing else matches. */
export const supportedLanguages = ["nb", "en"] as const;

export type Language = (typeof supportedLanguages)[number];

export type TranslationKey = keyof typeof en;

export const translations: Record<Language, Record<TranslationKey, string>> = { nb, en };
