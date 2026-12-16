import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { BrowserRouter } from "react-router";
import { App } from "./app";
import { ErrorBoundary } from "./errors/error-boundary";
import { startErrorReporter } from "./errors/reporter";
import { createI18n } from "./i18n";
import { setInstalledText, startInstallEvents } from "./install/prompt-event";
import { startOfflineSupport } from "./pwa";
import { storedLanguage } from "./session";
import "./styles.css";

// Before anything is awaited, so that an early `beforeinstallprompt` is not lost (feature 8 R2).
startInstallEvents();
// Before the app renders, so that errors during start are caught too (feature 8 US8).
startErrorReporter();

// The last known account language first, then the device's (research R15).
const stored = storedLanguage();
const i18n = await createI18n([
  ...(stored ? [stored] : []),
  ...(navigator.languages ?? [navigator.language]),
]);
document.title = i18n.t("app.name");
setInstalledText(() => i18n.t("install.done"));

startOfflineSupport();

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <I18nextProvider i18n={i18n}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </I18nextProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}
