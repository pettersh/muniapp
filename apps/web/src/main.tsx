import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { createI18n } from "./i18n";
import { PlaceholderPage } from "./placeholder-page";
import "./styles.css";

const i18n = await createI18n(navigator.languages ?? [navigator.language]);
document.title = i18n.t("app.name");

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <PlaceholderPage />
      </I18nextProvider>
    </StrictMode>,
  );
}
