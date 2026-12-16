import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Icon } from "../components/icon";
import step1 from "./guide-step-1.svg";
import step1Dark from "./guide-step-1-dark.svg";
import step2 from "./guide-step-2.svg";
import step2Dark from "./guide-step-2-dark.svg";
import step3 from "./guide-step-3.svg";
import step3Dark from "./guide-step-3-dark.svg";
import { appleBrowser, type AppleBrowser } from "./platform";
import { useInstallPrompt } from "./use-install-prompt";

/**
 * The iPhone and iPad guide (feature 8 contracts/screens.md, research R3): a modal dialog with the
 * steps for the browser in use. Only the Safari 26 steps have pictures, drawn for Muni after Safari
 * in iOS 26; the others get the text alone, so no picture shows a button that is not there. The
 * pictures repeat their step's text, so they are hidden from screen readers.
 */

interface Step {
  key: string;
  pictures?: { light: string; dark: string };
}

const steps: Record<AppleBrowser, Step[]> = {
  safari26: [
    { key: "install.guide.step.safari.1", pictures: { light: step1, dark: step1Dark } },
    { key: "install.guide.step.safari.2", pictures: { light: step2, dark: step2Dark } },
    { key: "install.guide.step.safari.3", pictures: { light: step3, dark: step3Dark } },
  ],
  safari: [
    { key: "install.guide.step.safari18.1" },
    { key: "install.guide.step.safari18.2" },
    { key: "install.guide.step.safari18.3" },
  ],
  "chrome-edge": [
    { key: "install.guide.step.chrome.1" },
    { key: "install.guide.step.chrome.2" },
    { key: "install.guide.step.chrome.3" },
  ],
  other: [{ key: "install.guide.step.other.1" }, { key: "install.guide.step.other.2" }],
};

export function InstallGuide({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const list = steps[appleBrowser()];
  return (
    <Modal
      className="modal"
      isDismissable
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog className="dialog install-guide" aria-label={t("install.guide.heading")}>
        <div className="install-guide-header">
          <Heading slot="title">{t("install.guide.heading")}</Heading>
          <Button className="icon-button" aria-label={t("install.guide.close")} onPress={onClose}>
            <Icon name="dismiss" />
          </Button>
        </div>
        <p>{t("install.guide.intro")}</p>
        <ol className="install-steps" aria-label={t("install.guide.steps")}>
          {list.map((step) => (
            <li key={step.key}>
              {step.pictures ? (
                <picture>
                  <source media="(prefers-color-scheme: dark)" srcSet={step.pictures.dark} />
                  <img src={step.pictures.light} alt="" width={320} height={140} />
                </picture>
              ) : null}
              <p>{t(step.key)}</p>
            </li>
          ))}
        </ol>
        <div className="actions">
          <Button className="button" onPress={onClose}>
            {t("install.guide.gotIt")}
          </Button>
        </div>
      </Dialog>
    </Modal>
  );
}

/** The guide as the home page shows it: open when it should be, closed for 14 days after. */
export function HomeInstallGuide() {
  const { showGuide, closeGuide } = useInstallPrompt();
  return <InstallGuide isOpen={showGuide} onClose={closeGuide} />;
}
