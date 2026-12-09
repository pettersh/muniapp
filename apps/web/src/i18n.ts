import { supportedLanguages, translations, type Language } from "@muni/shared";
import i18next, { type i18n } from "i18next";
import { initReactI18next } from "react-i18next";

/** Norwegian in any form gives Bokmål; everything else gives English (research R17). */
export function pickLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "nb" || base === "nn" || base === "no") return "nb";
    if (base === "en") return "en";
  }
  return "en";
}

/** Creates the translation instance and sets `<html lang>` to the chosen language (FR-020). */
export async function createI18n(preferred: readonly string[]): Promise<i18n> {
  const language = pickLanguage(preferred);
  const instance = i18next.createInstance();
  await instance.use(initReactI18next).init({
    lng: language,
    fallbackLng: "en",
    supportedLngs: [...supportedLanguages],
    resources: Object.fromEntries(
      supportedLanguages.map((lng) => [lng, { translation: translations[lng] }]),
    ),
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
  });
  document.documentElement.lang = language;
  return instance;
}
