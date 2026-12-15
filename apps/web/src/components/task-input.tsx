import { taskTitle, textProblem } from "@muni/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Input, Label, TextField } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { formatDueDate } from "../lists/dates";
import { save } from "../lists/save";
import { formatRowTime, formatWhen } from "../reminders/format";
import { createTask } from "../store/changes";
import { DuePicker } from "./due-picker";
import { Icon } from "./icon";
import { ReminderPicker } from "./reminder-picker";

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
 * The field for new tasks, fixed at the bottom of the list (UX-02, FR-007, FR-020), laid out as in
 * Microsoft To Do: a card with an empty circle, the field and an arrow button. Enter or the arrow
 * adds the task and keeps the focus, so the next one can be typed at once (TA-01). Below the card,
 * a "Set due date" chip sets a due date on the task being typed, and then shows the date, and a
 * "Remind me" chip does the same for a reminder (feature 6 FR-009). The chip row shows while the
 * field is in use, so the list keeps its room otherwise (SC-002).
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
  const [remindAt, setRemindAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [reminderPickerOpen, setReminderPickerOpen] = useState(false);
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
    // A reminder whose time passed while the task was typed is left out (FR-008).
    const reminder = remindAt !== null && remindAt > Date.now() ? remindAt : null;
    setTitle("");
    setDueDate(null);
    setRemindAt(null);
    inputRef.current?.focus();
    const result = await save(
      createTask(listId, parsed.data, { dueDate: due, remindAt: reminder }),
    );
    if (result.saved) {
      onAdded?.(result.value);
    } else {
      // Give the text back, unless something new has been typed.
      setTitle((current) => (current === "" ? typed : current));
      setDueDate((current) => current ?? due);
      setRemindAt((current) => current ?? reminder);
    }
  };

  const dueText = dueDate ? formatDueDate(dueDate, i18n.language) : null;
  const reminderText =
    remindAt !== null ? formatRowTime(remindAt, i18n.language, Date.now()) : null;

  return (
    <form
      className="task-input"
      style={{ bottom: offset }}
      onSubmit={(event) => void submit(event)}
      data-active={
        title !== "" ||
        dueDate !== null ||
        remindAt !== null ||
        pickerOpen ||
        reminderPickerOpen ||
        undefined
      }
      noValidate
    >
      {error ? (
        <p role="alert" className="message message-error task-input-error">
          {error}
        </p>
      ) : null}
      <div className="task-input-card">
        <span className="task-input-circle">
          <Icon name="circle" size="1.5em" />
        </span>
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
            className="task-input-text"
            placeholder={t("taskInput.label")}
            enterKeyHint="enter"
          />
        </TextField>
        <Button
          type="submit"
          className="icon-button task-input-submit"
          aria-label={t("icons.addTask")}
        >
          <Icon name="arrowUp" />
        </Button>
      </div>
      <div className="task-input-chips">
        <DuePicker
          value={dueDate}
          onChange={(date) => {
            setDueDate(date);
            // The popover gives the focus back to its button as it closes; take it after that.
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
          onOpenChange={setPickerOpen}
          label={dueText ? `${t("icons.dueDate")}: ${dueText}` : t("taskInput.setDueDate")}
          buttonClassName="chip"
        >
          <Icon name="calendarLtr" />
          {dueText ?? t("taskInput.setDueDate")}
        </DuePicker>
        <ReminderPicker
          value={remindAt}
          onChange={(at) => {
            setRemindAt(at);
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
          onOpenChange={setReminderPickerOpen}
          label={
            remindAt !== null
              ? t("reminder.chipSet", { when: formatWhen(remindAt, i18n.language, Date.now(), t) })
              : t("reminder.remindMe")
          }
          buttonClassName="chip"
        >
          <Icon name="alert" />
          {reminderText ?? t("reminder.remindMe")}
        </ReminderPicker>
      </div>
    </form>
  );
}
