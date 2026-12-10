import { pickLanguage, supportedLanguages, translations } from "@muni/shared";
import i18next, { type i18n } from "i18next";
import { initReactI18next } from "react-i18next";

export { pickLanguage };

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
