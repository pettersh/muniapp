import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Icon } from "../components/icon";
import { useInstallPrompt } from "./use-install-prompt";

/**
 * The install card on the home page (feature 8 contracts/screens.md): shown when the browser offers
 * to install Muni, closable for 14 days. After "Install" the event is used up, and the card goes.
 */
export function InstallCard() {
  const { t } = useTranslation();
  const { showCard, install, closeCard } = useInstallPrompt();
  if (!showCard) return null;
  return (
    <section className="card install-card" aria-labelledby="install-card-heading">
      <img className="install-card-icon" src="/icons/icon-192.png" alt="" width={40} height={40} />
      <div className="install-card-body">
        <h2 id="install-card-heading" className="install-card-heading">
          {t("install.card.heading")}
        </h2>
        <p>{t("install.card.text")}</p>
        <Button className="button" onPress={() => void install()}>
          {t("install.card.install")}
        </Button>
      </div>
      <Button className="icon-button" aria-label={t("install.card.notNow")} onPress={closeCard}>
        <Icon name="dismiss" />
      </Button>
    </section>
  );
}
