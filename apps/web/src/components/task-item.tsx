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
import { formatRowTime } from "../reminders/format";
import { useReminderTime } from "../reminders/times-context";
import { addToMyDay, removeFromMyDay, setCompleted, updateTask } from "../store/changes";
import { announce } from "./announcer";
import { Icon } from "./icon";
import { useDeleteTask } from "./delete-task";
import { usePersonName } from "./person-name";
import { useSwipe } from "./swipe";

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

/** The smart list a task row is shown on, for `?from=` and the task page's back arrow. */
export type SmartFrom = "my-day" | "important" | "planned";

/**
 * Adds a task to My Day or removes it, and says so (feature 5 FR-005). Used by the menu, the
 * task page, the swipe and the suggestions.
 */
export function useToggleMyDay() {
  const { t } = useTranslation();
  return async (task: TaskRow, add: boolean): Promise<boolean> => {
    const result = await save(add ? addToMyDay(task.id) : removeFromMyDay(task.id));
    if (!result.saved) return false;
    announce(
      t(add ? "task.announce.addedToMyDay" : "task.announce.removedFromMyDay", {
        title: task.title,
      }),
    );
    return true;
  };
}

/** The list's name under a task's title, in grey, cut with an ellipsis (feature 5 FR-008). */
function ListName({ name }: { name: string }) {
  const { t } = useTranslation();
  return (
    <span className="task-list-name">
      <span className="visually-hidden">{t("task.inList", { name })}</span>
      <span aria-hidden="true">{name}</span>
    </span>
  );
}

/**
 * The bell and time of the user's pending reminder on a task row (feature 6 FR-011): "10:00",
 * "Wed 10:00" or "16 Jan". The screen reader hears "Reminder 10:00".
 */
function ReminderMark({ at }: { at: number }) {
  const { t, i18n } = useTranslation();
  const time = formatRowTime(at, i18n.language, Date.now());
  return (
    <span className="reminder-mark">
      <span className="visually-hidden">{t("reminder.row", { time })}</span>
      <span aria-hidden="true" className="reminder-mark-visible">
        <Icon name="alert" size="1.1em" />
        {time}
      </span>
    </span>
  );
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
  listName,
  from,
  inMyDay,
  onSuggest,
}: {
  task: TaskRow;
  /** Given for incomplete tasks in a manually sorted list. */
  moves?: TaskMoves;
  dragHandle?: ReactNode;
  /** A task shown from the server's pages and not kept on the device. */
  fromServer?: boolean;
  /** Says who completed the task: in a shared list's "Completed" section (FR-030). */
  showCompletedBy?: boolean;
  /** The list's name, shown below the title on the smart list pages (feature 5 FR-008). */
  listName?: string;
  /** The smart list the row is on: the task link carries it, so back returns there (FR-010). */
  from?: SmartFrom;
  /**
   * Whether the task is in today's My Day, read once by the page (research R6). Given, the menu
   * offers to add or remove it, and the sun mark shows unless the row is on My Day (FR-004).
   */
  inMyDay?: boolean;
  /**
   * Suggestion mode (feature 5 contracts/screens.md "TaskItem"): a plus button that calls this,
   * in place of the star and the menu.
   */
  onSuggest?: (task: TaskRow) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const completed = task.completedAt !== null;
  const remove = useDeleteTask();
  const href = `/lists/${task.listId}/tasks/${task.id}${from ? `?from=${from}` : ""}`;
  const toggleMyDay = useToggleMyDay();
  const suggestion = onSuggest !== undefined;
  // The user's own pending reminder (feature 6 FR-011, FR-012), from the one read for the app.
  const remindAt = useReminderTime(task.id);
  const showMark = inMyDay === true && from !== "my-day" && !suggestion;
  // The swipe to the right toggles My Day on incomplete rows (feature 5 FR-001, research R9).
  const swipeEnabled = inMyDay !== undefined && !completed && !suggestion && !fromServer;
  const swipe = useSwipe(swipeEnabled, () => void toggleMyDay(task, !inMyDay));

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

  const row = (
    <div
      className="task"
      data-completed={completed || undefined}
      data-task-id={task.id}
      data-swipe={swipeEnabled || undefined}
      style={swipe.offset > 0 ? { transform: `translateX(${swipe.offset}px)` } : undefined}
      {...swipe.handlers}
    >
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
        {listName !== undefined || showMark || remindAt !== undefined ? (
          <div className="task-meta">
            {listName !== undefined ? <ListName name={listName} /> : null}
            {task.dueDate ? <DueLabel date={task.dueDate} /> : null}
            {remindAt !== undefined && !completed ? <ReminderMark at={remindAt} /> : null}
            {showMark ? (
              <span className="my-day-mark" role="img" aria-label={t("task.inMyDay")}>
                <Icon name="weatherSunny" size="1.1em" />
              </span>
            ) : null}
          </div>
        ) : task.dueDate ? (
          <DueLabel date={task.dueDate} />
        ) : null}
        {showCompletedBy && completed ? <CompletedBy id={task.completedBy} /> : null}
      </div>
      {suggestion ? (
        <Button
          className="icon-button suggestion-add"
          aria-label={t("suggestions.add", { title: task.title })}
          onPress={() => onSuggest(task)}
        >
          <Icon name="add" />
        </Button>
      ) : !fromServer ? (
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
      {!fromServer && !suggestion ? (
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
                if (key === "myDay") void toggleMyDay(task, !inMyDay);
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
              {inMyDay !== undefined ? (
                <MenuItem id="myDay" className="menu-item">
                  {t(inMyDay ? "task.removeFromMyDay" : "task.addToMyDay")}
                </MenuItem>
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
      {/* A modal inside the suggestions sheet would take over the sheet's own state. */}
      {suggestion ? null : remove.dialog}
    </div>
  );

  if (!swipeEnabled) return row;
  return (
    <div
      className="task-swipe"
      data-active={swipe.offset > 0 || undefined}
      data-ready={swipe.ready || undefined}
    >
      <span className="task-swipe-behind" aria-hidden="true">
        <Icon name="weatherSunny" size="1.5em" />
      </span>
      {row}
    </div>
  );
}
