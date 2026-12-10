import en from "./en.json" with { type: "json" };
import nb from "./nb.json" with { type: "json" };

/** The languages Muni supports (NF-18). The first is used when nothing else matches. */
export const supportedLanguages = ["nb", "en"] as const;

export type Language = (typeof supportedLanguages)[number];

export type TranslationKey = keyof typeof en;

export const translations: Record<Language, Record<TranslationKey, string>> = { nb, en };

/** Norwegian in any form gives Bokmål; everything else gives English (feature 1 research R17). */
export function pickLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.trim().toLowerCase().split("-")[0];
    if (base === "nb" || base === "nn" || base === "no") return "nb";
    if (base === "en") return "en";
  }
  return "en";
}

/** The language tags of an `Accept-Language` header, most preferred first. */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  return (header ?? "")
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { tag: tag.trim(), q: q ? Number(q.slice(2)) || 0 : 1, index };
    })
    .filter((entry) => entry.tag !== "" && entry.tag !== "*" && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
    .map((entry) => entry.tag);
}

/** Fills `{{name}}` placeholders, for translations used outside i18next (the handoff page). */
export function translate(
  language: Language,
  key: TranslationKey,
  values: Record<string, string> = {},
): string {
  return translations[language][key].replace(
    /\{\{(\w+)\}\}/g,
    (_, name: string) => values[name] ?? "",
  );
}
