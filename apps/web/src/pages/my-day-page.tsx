import { useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Page } from "../components/page";
import { SmartTaskList } from "../components/smart-task-list";
import { SuggestionsSheet } from "../components/suggestions-sheet";
import { listColorStyle } from "../lists/color-style";
import { smartListColors } from "../lists/smart-colors";
import { useToday } from "../lists/today";
import { useMyDay } from "../store/queries";

/** Today's date written out in the language, as "Monday 14 December" (FR-007). */
export function formatMyDayDate(today: string, language: string): string {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(language === "nb" ? "nb-NO" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(y, m - 1, d));
}

/**
 * My Day (feature 5 US1 to US3, contracts/screens.md "My Day page"): the title below the bar in
 * blue with today's date, the open tasks in today's My Day, newest added first, each with its
 * list's name, the "Completed" section, and the "Suggestions" button. No input field (FR-040).
 */
export function MyDayPage() {
  const { t, i18n } = useTranslation();
  const today = useToday();
  const myDay = useMyDay(today);
  const title = t("smart.myDay");

  return (
    <Page
      title={title}
      className="page-list page-smart"
      style={listColorStyle(smartListColors.myDay)}
      back="/"
      titleBelowBar
      subtitle={formatMyDayDate(today, i18n.language)}
    >
      {myDay && myDay.open.length === 0 && myDay.completed.length === 0 ? (
        <p className="muted">{t("myDay.empty")}</p>
      ) : null}
      {myDay && myDay.open.length > 0 ? (
        <SmartTaskList tasks={myDay.open} from="my-day" myDay={undefined} />
      ) : null}
      {myDay && myDay.completed.length > 0 ? <MyDayCompleted tasks={myDay.completed} /> : null}
      <div className="suggestions-bar">
        <SuggestionsSheet />
      </div>
    </Page>
  );
}

/** Today's completed My Day tasks, collapsed by default, newest completed first (FR-009). */
function MyDayCompleted({ tasks }: { tasks: Parameters<typeof SmartTaskList>[0]["tasks"] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <section className="completed" aria-labelledby="my-day-completed-heading">
      <h2 id="my-day-completed-heading">
        <Button
          className="disclosure"
          aria-expanded={open}
          aria-controls="my-day-completed-tasks"
          onPress={() => setOpen((value) => !value)}
        >
          <span className="disclosure-arrow" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
          {t("completed.heading")}
          <span className="count">{tasks.length}</span>
        </Button>
      </h2>
      {open ? (
        <div id="my-day-completed-tasks" className="stack">
          <SmartTaskList
            tasks={tasks}
            from="my-day"
            myDay={undefined}
            label={t("completed.heading")}
          />
        </div>
      ) : null}
    </section>
  );
}
