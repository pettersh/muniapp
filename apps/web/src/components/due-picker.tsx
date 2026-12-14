import { parseDate } from "@internationalized/date";
import type { ReactNode } from "react";
import {
  Button,
  Calendar,
  CalendarCell,
  CalendarGrid,
  Dialog,
  DialogTrigger,
  Heading,
  Popover,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { addDays, todayIso } from "../lists/dates";

/**
 * Choosing a due date (UX-02, FR-012, research R15): "Today", "Tomorrow", "No due date", and a
 * calendar to pick a date, in a popover opened by the given button content.
 */
export function DuePicker({
  value,
  onChange,
  label,
  buttonClassName,
  onOpenChange,
  children,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  /** The button's accessible name. */
  label: string;
  buttonClassName?: string;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const today = todayIso();
  return (
    <DialogTrigger onOpenChange={onOpenChange}>
      <Button className={buttonClassName} aria-label={label}>
        {children}
      </Button>
      <Popover className="popover" placement="top">
        <Dialog className="popover-dialog" aria-label={label}>
          {({ close }) => {
            const choose = (date: string | null) => {
              onChange(date);
              close();
            };
            return (
              <div className="stack">
                <div className="actions">
                  <Button className="button button-secondary" onPress={() => choose(today)}>
                    {t("dueShortcut.today")}
                  </Button>
                  <Button
                    className="button button-secondary"
                    onPress={() => choose(addDays(today, 1))}
                  >
                    {t("dueShortcut.tomorrow")}
                  </Button>
                  {value !== null ? (
                    <Button className="button button-secondary" onPress={() => choose(null)}>
                      {t("dueShortcut.none")}
                    </Button>
                  ) : null}
                </div>
                <Calendar
                  aria-label={t("dueShortcut.pick")}
                  value={value ? parseDate(value) : null}
                  onChange={(date) => choose(date.toString())}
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
                    {(date) => <CalendarCell date={date} className="calendar-cell" />}
                  </CalendarGrid>
                </Calendar>
              </div>
            );
          }}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
