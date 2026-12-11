import { taskTitle, textProblem, type TaskRow } from "@muni/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Form, Input, Label, Link, Switch, TextField } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { announce } from "../components/announcer";
import { DuePicker } from "../components/due-picker";
import { BackIcon, CalendarIcon } from "../components/icons";
import { Page } from "../components/page";
import { DueLabel } from "../components/task-item";
import { useDeleteTask } from "../components/undo-toast";
import { listColorStyle } from "../lists/color-style";
import { save } from "../lists/save";
import { updateTask } from "../store/changes";
import { storeMessages } from "../store/events";
import { useList, useTask } from "../store/queries";

/** A task that is not on the device. */
function TaskNotFound() {
  const { t } = useTranslation();
  return (
    <Page title={t("taskPage.notFound.title")}>
      <p>{t("taskPage.notFound.body")}</p>
      <Link href="/" className="link">
        {t("common.backHome")}
      </Link>
    </Page>
  );
}

/**
 * A task (US5): its title, due date, whether it is important, and delete (TA-04, TA-06, FR-011,
 * FR-015). Each change is saved at once, as every change is.
 */
export function TaskPage() {
  const { listId, taskId } = useParams();
  const task = useTask(taskId);
  const shown = useRef<TaskRow | null>(null);
  const deletingHere = useRef(false);
  const navigate = useNavigate();

  // The open task disappeared after a sync: it was deleted elsewhere (T052).
  useEffect(() => {
    if (task) shown.current = task;
    if (task === null && shown.current) {
      if (!deletingHere.current) {
        storeMessages.emit({ kind: "taskDeleted", name: shown.current.title });
      }
      const target = `/lists/${shown.current.listId}`;
      shown.current = null;
      void navigate(target, { replace: true });
    }
  }, [task, navigate]);

  if (task === undefined) return null;
  if (task === null || task.listId !== listId) {
    return deletingHere.current ? null : <TaskNotFound />;
  }
  return <TaskView task={task} onDeleting={() => (deletingHere.current = true)} />;
}

function TaskView({ task, onDeleting }: { task: TaskRow; onDeleting: () => void }) {
  const { t } = useTranslation();
  const list = useList(task.listId);
  // The title being edited; null when not editing, so a change from another device shows.
  const [draft, setDraft] = useState<string | null>(null);
  const title = draft ?? task.title;
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const navigate = useNavigate();
  const remove = useDeleteTask(() => {
    onDeleting();
    void navigate(`/lists/${task.listId}`);
  });

  const saveTitle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus(null);
    const parsed = taskTitle.safeParse(title);
    if (!parsed.success) {
      setError(
        t(
          textProblem(parsed.error) === "tooLong"
            ? "validation.taskTitle.tooLong"
            : "validation.taskTitle.empty",
        ),
      );
      return;
    }
    setError(null);
    if ((await save(updateTask(task.id, { title: parsed.data }))).saved) {
      setDraft(null);
      setStatus(t("taskPage.saved"));
    }
  };

  const setDueDate = async (dueDate: string | null) => {
    setStatus(null);
    if ((await save(updateTask(task.id, { dueDate }))).saved) setStatus(t("taskPage.saved"));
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
      className="page-list"
      style={list ? listColorStyle(list.color) : undefined}
      before={
        <div className="page-bar">
          <Link href={`/lists/${task.listId}`} className="link back-link">
            <BackIcon />
            {t("taskPage.backToList", { name: list?.name ?? "" })}
          </Link>
        </div>
      }
    >
      <p role="status" className="message">
        {status}
      </p>

      <Form onSubmit={(event) => void saveTitle(event)} validationBehavior="aria" className="form">
        <TextField
          value={title}
          onChange={setDraft}
          isInvalid={error !== null}
          className="field"
          aria-describedby={error ? "title-error" : undefined}
        >
          <Label>{t("taskPage.titleLabel")}</Label>
          <Input className="input" />
        </TextField>
        <p role="alert" id="title-error" className="message message-error">
          {error}
        </p>
        <Button type="submit" className="button button-list">
          {t("taskPage.saveTitle")}
        </Button>
      </Form>

      <section className="card" aria-labelledby="due-heading">
        <h2 id="due-heading">{t("taskPage.dueDate")}</h2>
        {task.dueDate ? (
          <DueLabel date={task.dueDate} />
        ) : (
          <p className="muted">{t("dueShortcut.none")}</p>
        )}
        <div className="actions">
          <DuePicker
            value={task.dueDate}
            onChange={(date) => void setDueDate(date)}
            label={t("dueShortcut.pick")}
            buttonClassName="button button-secondary button-list-outline"
          >
            <CalendarIcon />
            {t("dueShortcut.pick")}
          </DuePicker>
          {task.dueDate ? (
            <Button
              className="button button-secondary button-list-outline"
              onPress={() => void setDueDate(null)}
            >
              {t("taskPage.removeDate")}
            </Button>
          ) : null}
        </div>
      </section>

      <Switch
        isSelected={task.important}
        onChange={(value) => void setImportant(value)}
        className="switch"
      >
        <span className="switch-track" aria-hidden="true" />
        {t("taskPage.importantLabel")}
      </Switch>

      <Button className="button button-danger" onPress={() => remove.request(task)}>
        {t("taskPage.delete")}
      </Button>
      {remove.dialog}
    </Page>
  );
}
