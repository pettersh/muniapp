import type { TaskRow } from "@muni/shared";
import type { TFunction } from "i18next";
import { useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useOffline } from "../api";
import { save } from "../lists/save";
import { turnOn } from "../notifications/subscribe";
import { useNotificationState } from "../notifications/use-notification-state";
import { formatDay, formatTime, formatWhen } from "../reminders/format";
import { useNow } from "../reminders/now";
import { reminderState, type ReminderState } from "../reminders/state";
import { removeReminder, setReminder } from "../store/changes";
import { useReminder } from "../store/queries";
import { announce } from "./announcer";
import { Icon } from "./icon";
import { ReminderPicker } from "./reminder-picker";

/**
 * The task page's "Remind me" row (feature 6 contracts/screens.md "Task page: Remind me"): the
 * user's own reminder on the task in each state, the picker to set or change it, the icon that
 * removes it, and after saving, a message when this device will not show it (FR-005).
 */
export function TaskReminder({ task }: { task: TaskRow }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const reminder = useReminder(task.id);
  const row = reminder?.row;
  const live = row && row.deletedAt === null && row.outcome === null ? row.remindAt : undefined;
  const now = useNow(live);
  const state = reminderState(row, reminder?.waiting ?? false, now);
  const [saved, setSaved] = useState(false);

  if (reminder === undefined) return null;
  const at = row?.remindAt ?? 0;
  const time = formatTime(at, language);
  const day = formatDay(at, language, now, t);

  const set = (remindAt: number) => {
    void save(setReminder(task.id, remindAt)).then((result) => {
      if (result.saved) setSaved(true);
    });
  };
  const remove = () => {
    void save(removeReminder(task.id)).then((result) => {
      if (result.saved) announce(t("reminder.removed"));
    });
  };

  const lines = rowLines(state, time, day, t);
  const content = (
    <>
      <Icon name={state === "waitingToSend" || state === "missed" ? "alertOff" : "alert"} />
      <span className="reminder-text">
        <span>{lines.main}</span>
        {lines.sub ? <span className="reminder-sub">{lines.sub}</span> : null}
      </span>
    </>
  );
  const opensPicker = state !== "due" && state !== "waitingToSend";

  return (
    <>
      <div className="task-detail-row reminder-row" data-state={state}>
        {opensPicker ? (
          <ReminderPicker
            value={state === "pending" ? at : null}
            onChange={set}
            label={
              state === "pending"
                ? t("reminder.change", { when: formatWhen(at, language, now, t) })
                : lines.sub
                  ? `${lines.main}, ${lines.sub}`
                  : lines.main
            }
            buttonClassName="row-button"
          >
            {content}
          </ReminderPicker>
        ) : (
          <div className="row-button reminder-static">{content}</div>
        )}
        {state === "pending" ? (
          <Button className="icon-button" aria-label={t("reminder.remove")} onPress={remove}>
            <Icon name="dismiss" />
          </Button>
        ) : null}
      </div>
      {saved ? <ReminderNotice /> : null}
    </>
  );
}

function rowLines(
  state: ReminderState,
  time: string,
  day: string,
  t: TFunction,
): { main: string; sub: string | null } {
  switch (state) {
    case "pending":
      return { main: t("reminder.remindAt", { time }), sub: day };
    case "due":
      return { main: t("reminder.at", { time }), sub: t("reminder.beingSent") };
    case "waitingToSend":
      return { main: t("reminder.at", { time }), sub: t("reminder.notSent") };
    case "sent":
      return { main: t("reminder.reminded", { time }), sub: day };
    case "missed":
      return { main: t("reminder.missed", { time }), sub: day };
    default:
      return { main: t("reminder.remindMe"), sub: null };
  }
}

/**
 * Below the row after a reminder is saved, while this device will not show it: why, the button
 * that turns notifications on when it can, and whether another device of the user's will.
 */
function ReminderNotice() {
  const { t, i18n } = useTranslation();
  const offline = useOffline();
  const { state, devices, recheck } = useNotificationState();
  const [busy, setBusy] = useState(false);
  if (state === undefined || state === "on") return null;

  const why =
    state === "needsHomeScreen"
      ? t("notifications.state.needsHomeScreen")
      : state === "notConfigured"
        ? t("notifications.state.notConfigured")
        : t("reminder.notice.noDevice");
  const others =
    devices === null
      ? null
      : devices > 0
        ? t("reminder.notice.others", { count: devices })
        : t("reminder.notice.none");

  const pressTurnOn = () => {
    setBusy(true);
    // turnOn asks the browser first, inside this press handler (FR-001).
    void turnOn(i18n.language === "nb" ? "nb" : "en")
      .then((result) => {
        if (result === "on") announce(t("notifications.announce.on"));
        if (result === "blocked") announce(t("notifications.announce.blocked"));
      })
      .catch(() => undefined)
      .finally(() => {
        setBusy(false);
        recheck();
      });
  };

  return (
    <div className="reminder-notice" data-testid="reminder-notice">
      <p>{why}</p>
      {state === "off" ? (
        <Button
          className="button button-secondary"
          isDisabled={offline || busy}
          onPress={pressTurnOn}
        >
          {busy ? t("notifications.turningOn") : t("notifications.turnOn")}
        </Button>
      ) : null}
      {others ? <p className="muted">{others}</p> : null}
    </div>
  );
}
