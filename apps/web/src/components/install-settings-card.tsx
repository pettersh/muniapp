import { useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { InstallGuide } from "../install/install-guide";
import { useInstallPrompt } from "../install/use-install-prompt";
import { Icon } from "./icon";

/**
 * The install card in Settings, after Notifications (feature 8 contracts/screens.md "Settings"):
 * where the browser offers it, "Install app"; on an iPhone or iPad, "Install on home screen", which
 * opens the guide even within the 14 days. Nothing when Muni is installed, or cannot be.
 */
export function InstallSettingsCard() {
  const { t } = useTranslation();
  const { mode, install, closeGuide } = useInstallPrompt();
  const [guideOpen, setGuideOpen] = useState(false);
  if (mode !== "prompt" && mode !== "apple") return null;
  return (
    <section className="card" aria-labelledby="install-settings-heading">
      <h2 id="install-settings-heading" className="section-heading">
        <Icon name="arrowDownload" />
        {t("install.settings.heading")}
      </h2>
      {mode === "prompt" ? (
        <>
          <p>{t("install.settings.promptText")}</p>
          <Button className="button" onPress={() => void install()}>
            {t("install.settings.promptButton")}
          </Button>
        </>
      ) : (
        <>
          <p>{t("install.settings.appleText")}</p>
          <Button className="button" onPress={() => setGuideOpen(true)}>
            {t("install.settings.appleButton")}
          </Button>
          <InstallGuide
            isOpen={guideOpen}
            onClose={() => {
              setGuideOpen(false);
              closeGuide();
            }}
          />
        </>
      )}
    </section>
  );
}
