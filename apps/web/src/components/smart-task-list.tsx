import { useTranslation } from "react-i18next";
import type { SmartTask } from "../store/queries";
import { TaskItem, type SmartFrom } from "./task-item";

/**
 * Tasks gathered from several lists, each with its list's name (feature 5 MD-03, FR-008, FR-034):
 * the rows of My Day, Important and Planned. No drag handle and no move controls.
 */
export function SmartTaskList({
  tasks,
  from,
  myDay,
  label,
}: {
  tasks: SmartTask[];
  from: SmartFrom;
  /** The tasks in today's My Day, read once by the page. */
  myDay: ReadonlySet<string> | undefined;
  /** The list's accessible name; defaults to "Tasks". */
  label?: string;
}) {
  const { t } = useTranslation();
  return (
    <ul className="tasks" aria-label={label ?? t("list.tasks")}>
      {tasks.map(({ task, list }) => (
        <li key={task.id}>
          <TaskItem
            task={task}
            listName={list.name}
            from={from}
            inMyDay={from === "my-day" ? true : (myDay?.has(task.id) ?? false)}
          />
        </li>
      ))}
    </ul>
  );
}
