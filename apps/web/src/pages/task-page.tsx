import { taskTitle, textProblem, type TaskRow } from "@muni/shared";
import { useEffect, useRef, useState } from "react";
import { Button, Form, Input, Label, TextField, ToggleButton } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { announce } from "../components/announcer";
import { useDeleteTask } from "../components/delete-task";
import { DuePicker } from "../components/due-picker";
import { Icon } from "../components/icon";
import { Page } from "../components/page";
import { usePersonName } from "../components/person-name";
import { DueLabel, useDueText, useToggleMyDay } from "../components/task-item";
import { TaskReminder } from "../components/task-reminder";
import { listColorStyle } from "../lists/color-style";
import { useToday } from "../lists/today";
import { save } from "../lists/save";
import { updateTask } from "../store/changes";
import { listLeft, storeMessages } from "../store/events";
import { useList, useMembers, useMyDayTaskIds, useTask } from "../store/queries";

const smartPages = ["my-day", "important", "planned"];

/**
 * Where the back arrow goes: the smart list the task was opened from, named by `?from=`, or the
 * task's list (feature 5 contracts/screens.md "Routes", FR-010, FR-034).
 */
function useBackTarget(listId: string | undefined): string {
  const [params] = useSearchParams();
  const from = params.get("from");
  if (from && smartPages.includes(from)) return `/${from}`;
  return listId ? `/lists/${listId}` : "/";
}

/** A task that is not on the device, with the arrow back to its list. */
function TaskNotFound({ listId }: { listId: string | undefined }) {
  const { t } = useTranslation();
  return (
    <Page title={t("taskPage.notFound.title")} back={listId ? `/lists/${listId}` : "/"}>
      <p>{t("taskPage.notFound.body")}</p>
    </Page>
  );
}

/**
 * A task (US5): its title, My Day, the user's reminder (feature 6), due date, whether it is
 * important, and delete (TA-04, TA-06, FR-011, FR-015). Each change is saved at once, as every change is; the title saves by itself (feature 3b
 * FR-026).
 */
export function TaskPage() {
  const { listId, taskId } = useParams();
  const task = useTask(taskId);
  const shown = useRef<TaskRow | null>(null);
  const deletingHere = useRef(false);
  const navigate = useNavigate();
  const back = useBackTarget(listId);

  // The open task disappeared after a sync: it was deleted elsewhere (T052).
  useEffect(() => {
    if (task) shown.current = task;
    if (task === null && shown.current) {
      if (!deletingHere.current && !listLeft(shown.current.listId)) {
        storeMessages.emit({ kind: "taskDeleted", name: shown.current.title });
      }
      shown.current = null;
      void navigate(back, { replace: true });
    }
  }, [task, navigate, back]);

  if (task === undefined) return null;
  if (task === null || task.listId !== listId) {
    return deletingHere.current ? null : <TaskNotFound listId={listId} />;
  }
  return (
    <TaskView
      task={task}
      back={back}
      deleting={() => deletingHere.current}
      onDeleting={() => (deletingHere.current = true)}
    />
  );
}

/**
 * The task's title, saved without a "Save" button (feature 3b FR-026, research R9): when the field
 * loses focus, on Enter, and when the page closes, if it changed. An empty title is not saved; the
 * field shows the stored title again, and the screen reader says why.
 */
function useTitleDraft(task: TaskRow, skip: () => boolean) {
  const { t } = useTranslation();
  // The title being edited; null when not editing, so a change from another device shows.
  const [draft, setDraftState] = useState<string | null>(null);
  // The stored title when editing began. While the draft still equals it, a change pulled from
  // another device shows at once; and a draft equal to it is not saved, so it does not undo that
  // change (FR-028, research R10).
  const base = useRef<string | null>(null);
  const [setDraft] = useState(() => (value: string | null) => {
    if (value === null) base.current = null;
    else if (base.current === null) base.current = latest.current.task.title;
    setDraftState(value);
  });
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ draft, task, skip, t });
  latest.current = { draft, task, skip, t };
  // The title being saved now. Going back blurs the field and then closes the page before the
  // first save is stored; the second must not send the same title again.
  const saving = useRef<string | null>(null);

  const [commit] = useState(() => async () => {
    const { draft, task, skip, t } = latest.current;
    if (draft === null || skip()) return;
    const parsed = taskTitle.safeParse(draft);
    if (!parsed.success) {
      if (textProblem(parsed.error) === "tooLong") {
        setError(t("validation.taskTitle.tooLong"));
        return;
      }
      setDraft(null);
      setError(null);
      announce(t("taskPage.titleEmpty"));
      return;
    }
    setError(null);
    if (
      parsed.data === task.title ||
      parsed.data === base.current ||
      parsed.data === saving.current
    ) {
      setDraft(null);
      return;
    }
    saving.current = parsed.data;
    const result = await save(updateTask(task.id, { title: parsed.data }));
    saving.current = null;
    if (result.saved) setDraft(null);
  });

  // Going back, with the arrow or the device's back button, saves too.
  useEffect(() => () => void commit(), [commit]);

  const editing = draft !== null && draft !== base.current;
  return { title: editing ? draft : task.title, setDraft, error, commit };
}

function TaskView({
  task,
  back,
  deleting,
  onDeleting,
}: {
  task: TaskRow;
  back: string;
  deleting: () => boolean;
  onDeleting: () => void;
}) {
  const { t } = useTranslation();
  const list = useList(task.listId);
  const { title, setDraft, error, commit } = useTitleDraft(task, deleting);
  const dueText = useDueText(task.dueDate);
  const navigate = useNavigate();
  const remove = useDeleteTask(() => {
    onDeleting();
    void navigate(back);
  });
  const inMyDay = useMyDayTaskIds(useToday())?.has(task.id) ?? false;
  const toggleMyDay = useToggleMyDay();

  const setDueDate = async (dueDate: string | null) => {
    await save(updateTask(task.id, { dueDate }));
  };

  const setImportant = async (important: boolean) => {
    if ((await save(updateTask(task.id, { important }))).saved) {
      announce(
        t(important ? "task.announce.important" : "task.announce.notImportant", {
          title: task.title,
        }),
      );
    }
  };

  return (
    <Page
      title={task.title}
      heading={task.title}
      hideHeading
      className="page-list"
      style={list ? listColorStyle(list.color) : undefined}
      back={back}
      actions={
        <Button
          className="icon-button"
          aria-label={t("icons.deleteTask")}
          onPress={() => remove.request(task)}
        >
          <Icon name="delete" />
        </Button>
      }
    >
      <Form
        onSubmit={(event) => {
          event.preventDefault();
          void commit();
        }}
        validationBehavior="aria"
        className="task-detail-title"
      >
        <TextField
          value={title}
          onChange={setDraft}
          onBlur={() => void commit()}
          isInvalid={error !== null}
          className="field"
          aria-describedby={error ? "title-error" : undefined}
        >
          <Label className="visually-hidden">{t("taskPage.titleLabel")}</Label>
          <Input className="input input-title" enterKeyHint="done" />
        </TextField>
        <ToggleButton
          isSelected={task.important}
          onChange={(value) => void setImportant(value)}
          aria-label={t("taskPage.importantLabel")}
          className="icon-button star"
        >
          <Icon name={task.important ? "starFilled" : "star"} />
        </ToggleButton>
      </Form>
      <p role="alert" id="title-error" className="message message-error">
        {error}
      </p>

      <div className="task-detail-row">
        <ToggleButton
          isSelected={inMyDay}
          onChange={(value) => void toggleMyDay(task, value)}
          className="row-button my-day-toggle"
        >
          <Icon name="weatherSunny" />
          {t(inMyDay ? "task.addedToMyDay" : "task.addToMyDay")}
        </ToggleButton>
      </div>
      <TaskReminder task={task} />
      <div className="task-detail-row">
        <DuePicker
          value={task.dueDate}
          onChange={(date) => void setDueDate(date)}
          label={task.dueDate ? `${t("icons.dueDate")}: ${dueText}` : t("icons.dueDate")}
          buttonClassName="row-button"
        >
          <Icon name="calendarLtr" />
          {task.dueDate ? <DueLabel date={task.dueDate} /> : t("dueShortcut.pick")}
        </DuePicker>
        {task.dueDate ? (
          <Button
            className="icon-button"
            aria-label={t("taskPage.removeDate")}
            onPress={() => void setDueDate(null)}
          >
            <Icon name="dismiss" />
          </Button>
        ) : null}
      </div>
      <TaskPeople task={task} />
      {remove.dialog}
    </Page>
  );
}

/** A completed task's date, such as "3 Jan", with the year when it is not this year. */
function completedDate(at: number, language: string, now = new Date()): string {
  const date = new Date(at);
  return new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

/**
 * Who added the task, and for a completed task who completed it and when (FR-029, FR-031): only in
 * a list with more than one member, where it tells something.
 */
function TaskPeople({ task }: { task: TaskRow }) {
  const { t, i18n } = useTranslation();
  const members = useMembers(task.listId);
  const addedBy = usePersonName(task.createdBy);
  const completedBy = usePersonName(task.completedBy);
  if (!members || members.length < 2) return null;
  return (
    <p className="task-detail-people muted">
      {addedBy ? <span>{t("task.addedBy", { name: addedBy })}</span> : null}
      {task.completedAt !== null && completedBy ? (
        <span>
          {t("task.completedBy", {
            name: completedBy,
            date: completedDate(task.completedAt, i18n.language),
          })}
        </span>
      ) : null}
    </p>
  );
}
