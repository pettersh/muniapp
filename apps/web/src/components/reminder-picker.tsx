import {
  fromAbsolute,
  getLocalTimeZone,
  Time,
  toCalendarDate,
  toCalendarDateTime,
  today,
  toZoned,
  type CalendarDate,
} from "@internationalized/date";
import { useEffect, useState, type ReactNode } from "react";
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  DateInput,
  DateSegment,
  Dialog,
  Heading,
  Label,
  Menu,
  MenuItem,
  MenuTrigger,
  Modal,
  Popover,
  TimeField,
  type TimeValue,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { formatTime, formatWeekday, formatWhen } from "../reminders/format";
import { laterToday, nextWeekMorning, tomorrowMorning } from "../reminders/times";
import { announce } from "./announcer";

/**
 * Choosing a reminder (feature 6 contracts/screens.md "Reminder picker", research R13): a menu of
 * quick picks with their times, and a dialog with a calendar and a time field. Choosing calls
 * `onChange` with the moment in milliseconds, and the screen reader says when it is.
 */
export function ReminderPicker({
  value,
  onChange,
  label,
  buttonClassName,
  onOpenChange,
  children,
}: {
  /** The reminder's time now, if any: the dialog starts from it. */
  value: number | null;
  onChange: (remindAt: number) => void;
  /** The button's accessible name. */
  label: string;
  buttonClassName?: string;
  /** Called when the menu or the dialog opens, and when both have closed. */
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const open = menuOpen || dialogOpen;
  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);
  const now = Date.now();
  const later = laterToday(now);
  const tomorrow = tomorrowMorning(now);
  const nextWeek = nextWeekMorning(now);
  const dayAndTime = (at: number) => `${formatWeekday(at, language)} ${formatTime(at, language)}`;

  const choose = (at: number) => {
    onChange(at);
    announce(t("reminder.set", { when: formatWhen(at, language, Date.now(), t) }));
  };

  return (
    <>
      <MenuTrigger onOpenChange={setMenuOpen}>
        <Button className={buttonClassName} aria-label={label}>
          {children}
        </Button>
        <Popover className="popover" placement="bottom start">
          <Menu
            className="menu"
            aria-label={label}
            onAction={(key) => {
              if (key === "later" && later !== null) choose(later);
              if (key === "tomorrow") choose(tomorrow);
              if (key === "nextWeek") choose(nextWeek);
              if (key === "pick") setDialogOpen(true);
            }}
          >
            {later !== null ? (
              <MenuItem id="later" className="menu-item">
                {t("reminder.laterToday", { time: formatTime(later, language) })}
              </MenuItem>
            ) : null}
            <MenuItem id="tomorrow" className="menu-item">
              {t("reminder.tomorrowAt", { time: dayAndTime(tomorrow) })}
            </MenuItem>
            <MenuItem id="nextWeek" className="menu-item">
              {t("reminder.nextWeek", { time: dayAndTime(nextWeek) })}
            </MenuItem>
            <MenuItem id="pick" className="menu-item">
              {t("reminder.pick")}
            </MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
      <Modal className="modal" isDismissable isOpen={dialogOpen} onOpenChange={setDialogOpen}>
        <Dialog className="dialog">
          {({ close }) => (
            <PickDialog
              initial={value !== null && value > Date.now() ? value : tomorrow}
              onCancel={close}
              onSave={(at) => {
                choose(at);
                close();
              }}
            />
          )}
        </Dialog>
      </Modal>
    </>
  );
}

/** The moment a date and a time make in the device's time zone. */
function momentOf(date: CalendarDate, time: TimeValue): number {
  const local = toCalendarDateTime(date, new Time(time.hour, time.minute));
  // A time that happens twice when summer time ends gets the first (spec edge cases).
  return toZoned(local, getLocalTimeZone(), "earlier").toDate().getTime();
}

function PickDialog({
  initial,
  onSave,
  onCancel,
}: {
  initial: number;
  onSave: (at: number) => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation();
  const start = fromAbsolute(initial, getLocalTimeZone());
  const [date, setDate] = useState<CalendarDate>(toCalendarDate(start));
  const [time, setTime] = useState<TimeValue | null>(new Time(start.hour, start.minute));
  const moment = time ? momentOf(date, time) : null;
  const passed = moment === null || moment <= Date.now();

  return (
    <>
      <Heading slot="title">{t("reminder.pick")}</Heading>
      <Calendar
        aria-label={t("reminder.date")}
        value={date}
        minValue={today(getLocalTimeZone())}
        onChange={setDate}
        className="calendar"
      >
        <header className="calendar-header">
          <Button slot="previous" className="icon-button">
            ‹
          </Button>
          <Heading />
          <Button slot="next" className="icon-button">
            ›
          </Button>
        </header>
        <CalendarGrid>
          {(day) => <CalendarCell date={day} className="calendar-cell" />}
        </CalendarGrid>
      </Calendar>
      <TimeField value={time} onChange={setTime} className="field" granularity="minute">
        <Label>{t("reminder.time")}</Label>
        <DateInput className="input time-input">
          {(segment) => <DateSegment segment={segment} className="time-segment" />}
        </DateInput>
      </TimeField>
      <p aria-live="polite" data-testid="reminder-when">
        {moment !== null ? formatWhen(moment, i18n.language, Date.now(), t) : null}
      </p>
      {passed ? (
        <p id="reminder-past" className="message message-error">
          {t("reminder.pastTime")}
        </p>
      ) : null}
      <div className="actions">
        <Button className="button button-secondary" onPress={onCancel}>
          {t("reminder.cancel")}
        </Button>
        <Button
          className="button"
          isDisabled={passed}
          aria-describedby={passed ? "reminder-past" : undefined}
          onPress={() => moment !== null && onSave(moment)}
        >
          {t("reminder.save")}
        </Button>
      </div>
    </>
  );
}
