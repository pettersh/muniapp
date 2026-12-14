import { useTranslation } from "react-i18next";
import { Page } from "../components/page";
import { SmartTaskList } from "../components/smart-task-list";
import { listColorStyle } from "../lists/color-style";
import { smartListColors } from "../lists/smart-colors";
import { useToday } from "../lists/today";
import { useImportantTasks, useMyDayTaskIds } from "../store/queries";

/**
 * Important (feature 5 US5, FR-032): every open task with a star in the user's lists, each with its
 * list's name, in the lists' home page order and then each list's own order. No input field.
 */
export function ImportantPage() {
  const { t } = useTranslation();
  const tasks = useImportantTasks();
  const myDay = useMyDayTaskIds(useToday());
  return (
    <Page
      title={t("smart.important")}
      className="page-list page-smart"
      style={listColorStyle(smartListColors.important)}
      back="/"
      titleBelowBar
    >
      {tasks && tasks.length === 0 ? <p className="muted">{t("important.empty")}</p> : null}
      {tasks && tasks.length > 0 ? (
        <SmartTaskList tasks={tasks} from="important" myDay={myDay} />
      ) : null}
    </Page>
  );
}
