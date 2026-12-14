import { taskTitle, textProblem } from "@muni/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Input, Label, TextField } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { formatDueDate } from "../lists/dates";
import { save } from "../lists/save";
import { createTask } from "../store/changes";
import { DuePicker } from "./due-picker";
import { Icon } from "./icon";

/**
 * Keeps the bottom bar above the on-screen keyboard where the browser does not shrink the page for
 * it (Safari on iPhone, research R15): the distance from the bottom of the visual viewport to the
 * bottom of the layout viewport.
 */
function useKeyboardOffset(): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () =>
      setOffset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return offset;
}

/**
 * The field for new tasks, fixed at the bottom of the list (UX-02, FR-007, FR-020). Enter or the
 * plus icon adds the task and keeps the focus, so the next one can be typed at once (TA-01). The
 * calendar icon sets a due date on the task being typed, shown as small text beside it.
 */
export function TaskInput({
  listId,
  onAdded,
}: {
  listId: string;
  /** Called with the new task's ID once it is stored. */
  onAdded?: (taskId: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const offset = useKeyboardOffset();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = taskTitle.safeParse(title);
    if (!parsed.success) {
      // Enter in an empty field adds nothing, and says nothing (US1 scenario 7).
      setError(textProblem(parsed.error) === "tooLong" ? t("validation.taskTitle.tooLong") : null);
      return;
    }
    setError(null);
    // Empty the field at once, so the next task can be typed while this one is saved (SC-002).
    const typed = title;
    const due = dueDate;
    setTitle("");
    setDueDate(null);
    inputRef.current?.focus();
    const result = await save(createTask(listId, parsed.data, { dueDate: due }));
    if (result.saved) {
      onAdded?.(result.value);
    } else {
      // Give the text back, unless something new has been typed.
      setTitle((current) => (current === "" ? typed : current));
      setDueDate((current) => current ?? due);
    }
  };

  return (
    <form
      className="task-input"
      style={{ bottom: offset }}
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      {error ? (
        <p role="alert" className="message message-error task-input-error">
          {error}
        </p>
      ) : null}
      <div className="task-input-row">
        <DuePicker
          value={dueDate}
          onChange={(date) => {
            setDueDate(date);
            // The popover gives the focus back to its button as it closes; take it after that.
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
          label={
            dueDate
              ? `${t("icons.dueDate")}: ${formatDueDate(dueDate, i18n.language)}`
              : t("icons.dueDate")
          }
          buttonClassName="icon-button icon-button-list"
        >
          <Icon name="calendarLtr" />
          {dueDate ? (
            <span className="due-chip">{formatDueDate(dueDate, i18n.language)}</span>
          ) : null}
        </DuePicker>
        <TextField
          value={title}
          onChange={(value) => {
            setTitle(value);
            if (error) setError(null);
          }}
          isInvalid={error !== null}
          className="task-input-field"
          autoComplete="off"
        >
          <Label className="visually-hidden">{t("taskInput.label")}</Label>
          <Input
            ref={inputRef}
            className="input"
            placeholder={t("taskInput.label")}
            enterKeyHint="enter"
          />
        </TextField>
        <Button
          type="submit"
          className="icon-button icon-button-list"
          aria-label={t("icons.addTask")}
        >
          <Icon name="add" />
        </Button>
      </div>
    </form>
  );
}
