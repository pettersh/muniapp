import { useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useOffline } from "../api";
import { turnOff, turnOn } from "../notifications/subscribe";
import { useNotificationState } from "../notifications/use-notification-state";
import { announce } from "./announcer";
import { Icon } from "./icon";

/**
 * The settings page's Notifications card (feature 6 contracts/screens.md "Settings: Notifications"):
 * the device's state, at most one button, and how many of the user's devices have them on.
 */
export function NotificationsCard() {
  const { t, i18n } = useTranslation();
  const offline = useOffline();
  const { state, devices, recheck } = useNotificationState();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const language = i18n.language === "nb" ? "nb" : "en";

  const pressTurnOn = () => {
    setBusy(true);
    setFailed(false);
    // turnOn asks the browser first, inside this press handler (FR-001).
    void turnOn(language)
      .then((result) => {
        if (result === "on") announce(t("notifications.announce.on"));
        if (result === "blocked") announce(t("notifications.announce.blocked"));
      })
      .catch(() => setFailed(true))
      .finally(() => {
        setBusy(false);
        recheck();
      });
  };

  const pressTurnOff = () => {
    setBusy(true);
    void turnOff()
      .then(() => announce(t("notifications.announce.off")))
      .catch(() => setFailed(true))
      .finally(() => {
        setBusy(false);
        recheck();
      });
  };

  return (
    <section className="card" aria-labelledby="notifications-heading">
      <h2 id="notifications-heading" className="section-heading">
        <Icon name={state === "blocked" || state === "off" ? "alertOff" : "alert"} />
        {t("notifications.heading")}
      </h2>
      {state === undefined ? null : (
        <div className="stack">
          <p data-testid="notifications-state" data-state={state}>
            {t(`notifications.state.${state}`)}
          </p>
          {state === "off" ? (
            <>
              <Button
                className="button"
                isDisabled={offline || busy}
                onPress={pressTurnOn}
                aria-describedby={offline ? "notifications-offline" : undefined}
              >
                {busy ? t("notifications.turningOn") : t("notifications.turnOn")}
              </Button>
              {offline ? (
                <p id="notifications-offline" className="muted">
                  {t("notifications.offline")}
                </p>
              ) : null}
            </>
          ) : null}
          {state === "on" ? (
            <Button className="button button-secondary" isDisabled={busy} onPress={pressTurnOff}>
              {t("notifications.turnOff")}
            </Button>
          ) : null}
          {devices !== null && devices > 0 && state !== "notConfigured" ? (
            <p className="muted">{t("notifications.devices", { count: devices })}</p>
          ) : null}
          <p role="alert" className="message message-error">
            {failed ? t("notifications.failed") : null}
          </p>
        </div>
      )}
    </section>
  );
}
