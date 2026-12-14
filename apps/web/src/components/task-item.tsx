import type { TaskRow } from "@muni/shared";
import type { ReactNode } from "react";
import {
  Button,
  Checkbox,
  Link,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
  ToggleButton,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { dueState, formatDueDate } from "../lists/dates";
import { save } from "../lists/save";
import { setCompleted, updateTask } from "../store/changes";
import { announce } from "./announcer";
import { Icon } from "./icon";
import { useDeleteTask } from "./delete-task";
import { usePersonName } from "./person-name";

/** A due date in words: "Due 3 Jan", "Due today" or "Overdue: 1 Jan"; empty without a date. */
export function useDueText(date: string | null): string {
  const { t, i18n } = useTranslation();
  if (date === null) return "";
  const formatted = formatDueDate(date, i18n.language);
  const state = dueState(date);
  return state === "overdue"
    ? t("task.overdue", { date: formatted })
    : state === "today"
      ? t("task.dueToday")
      : t("task.due", { date: formatted });
}

/** A task's due date in the language's format; overdue is said in text, not by color (FR-012). */
export function DueLabel({ date }: { date: string }) {
  const state = dueState(date);
  const text = useDueText(date);
  return (
    <span className="due" data-state={state}>
      {state === "overdue" ? (
        <span aria-hidden="true" className="due-symbol">
          !
        </span>
      ) : null}
      {text}
    </span>
  );
}

/** "Completed by «name»" under a completed task in a shared list (FR-030). */
function CompletedBy({ id }: { id: string | null }) {
  const { t } = useTranslation();
  const name = usePersonName(id);
  return name ? <span className="completed-by">{t("completed.by", { name })}</span> : null;
}

export interface TaskMoves {
  /** 1-based place among the incomplete tasks. */
  place: number;
  total: number;
  move: (direction: "up" | "down") => void;
}

/**
 * One task in a list: the check circle (TA-02), the title as a link to the task, the due date, the
 * star (FR-015), and a menu with "Move up", "Move down" (FR-017), "Edit" and "Delete". Each control's
 * name says the task, and whether it is completed or important (FR-043).
 */
export function TaskItem({
  task,
  moves,
  dragHandle,
  fromServer = false,
  showCompletedBy = false,
}: {
  task: TaskRow;
  /** Given for incomplete tasks in a manually sorted list. */
  moves?: TaskMoves;
  dragHandle?: ReactNode;
  /** A task shown from the server's pages and not kept on the device. */
  fromServer?: boolean;
  /** Says who completed the task: in a shared list's "Completed" section (FR-030). */
  showCompletedBy?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const completed = task.completedAt !== null;
  const remove = useDeleteTask();
  const href = `/lists/${task.listId}/tasks/${task.id}`;

  const toggleCompleted = async (value: boolean) => {
    const result = await save(setCompleted(task.id, value, fromServer ? task : undefined));
    if (!result.saved) return;
    announce(
      t(value ? "task.announce.completed" : "task.announce.uncompleted", { title: task.title }),
    );
  };

  const toggleImportant = async (value: boolean) => {
    const result = await save(updateTask(task.id, { important: value }));
    if (!result.saved) return;
    announce(
      t(value ? "task.announce.important" : "task.announce.notImportant", { title: task.title }),
    );
  };

  return (
    <div className="task" data-completed={completed || undefined} data-task-id={task.id}>
      {dragHandle}
      <Checkbox
        isSelected={completed}
        onChange={(value) => void toggleCompleted(value)}
        aria-label={t("task.completedCheckbox", { title: task.title })}
        className="check"
      >
        <Icon name={completed ? "checkmarkCircleFilled" : "circle"} size="1.5em" />
      </Checkbox>
      <div className="task-main">
        <Link href={href} className="task-title">
          {task.title}
        </Link>
        {task.dueDate ? <DueLabel date={task.dueDate} /> : null}
        {showCompletedBy && completed ? <CompletedBy id={task.completedBy} /> : null}
      </div>
      {!fromServer ? (
        <ToggleButton
          isSelected={task.important}
          onChange={(value) => void toggleImportant(value)}
          aria-label={t("task.important", { title: task.title })}
          className="icon-button star"
        >
          <Icon name={task.important ? "starFilled" : "star"} />
        </ToggleButton>
      ) : task.important ? (
        <span className="star-static" role="img" aria-label={t("task.importantMark")}>
          <Icon name="starFilled" />
        </span>
      ) : null}
      {!fromServer ? (
        <MenuTrigger>
          <Button className="icon-button" aria-label={t("task.menu", { title: task.title })}>
            <Icon name="moreHorizontal" />
          </Button>
          <Popover className="popover" placement="bottom end">
            <Menu
              className="menu"
              onAction={(key) => {
                if (key === "up") moves?.move("up");
                if (key === "down") moves?.move("down");
                if (key === "edit") void navigate(href);
                if (key === "delete") remove.request(task);
              }}
              disabledKeys={[
                ...(moves && moves.place > 1 ? [] : ["up"]),
                ...(moves && moves.place < moves.total ? [] : ["down"]),
              ]}
            >
              {moves ? (
                <>
                  <MenuItem id="up" className="menu-item">
                    {t("task.moveUp")}
                  </MenuItem>
                  <MenuItem id="down" className="menu-item">
                    {t("task.moveDown")}
                  </MenuItem>
                </>
              ) : null}
              <MenuItem id="edit" className="menu-item">
                {t("task.open")}
              </MenuItem>
              <MenuItem id="delete" className="menu-item menu-item-danger">
                {t("task.delete")}
              </MenuItem>
            </Menu>
          </Popover>
        </MenuTrigger>
      ) : null}
      {remove.dialog}
    </div>
  );
}
