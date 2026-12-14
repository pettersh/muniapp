import { useTranslation } from "react-i18next";
import { Page } from "../components/page";
import { SmartTaskList } from "../components/smart-task-list";
import { listColorStyle } from "../lists/color-style";
import { smartListColors } from "../lists/smart-colors";
import { useToday } from "../lists/today";
import { useMyDayTaskIds, usePlannedTasks } from "../store/queries";

/**
 * Planned (feature 5 US6, FR-033): every open task with a due date in the user's lists, in the
 * groups "Earlier", "Today", "Tomorrow", "This week" and "Later" by the device's local date, each
 * an `h2`. Within a group, by due date, then by title. No input field.
 */
export function PlannedPage() {
  const { t, i18n } = useTranslation();
  const today = useToday();
  const sections = usePlannedTasks(today, i18n.language);
  const myDay = useMyDayTaskIds(today);
  return (
    <Page
      title={t("smart.planned")}
      className="page-list page-smart"
      style={listColorStyle(smartListColors.planned)}
      back="/"
      titleBelowBar
    >
      {sections && sections.length === 0 ? <p className="muted">{t("planned.empty")}</p> : null}
      {sections?.map(({ group, tasks }) => (
        <section key={group} className="planned-group" aria-labelledby={`planned-${group}`}>
          <h2 id={`planned-${group}`}>{t(`planned.${group}`)}</h2>
          <SmartTaskList tasks={tasks} from="planned" myDay={myDay} label={t(`planned.${group}`)} />
        </section>
      ))}
    </Page>
  );
}
