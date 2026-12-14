import type { TaskRow } from "@muni/shared";
import { useRef, useState } from "react";
import { Button, Dialog, DialogTrigger, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useToday } from "../lists/today";
import { useSuggestions, type SuggestionSection } from "../store/queries";
import { useBackButtonCloses } from "./back-button-closes";
import { Icon } from "./icon";
import { TaskItem, useToggleMyDay } from "./task-item";

const headings: Record<SuggestionSection, string> = {
  fromYesterday: "suggestions.fromYesterday",
  due: "suggestions.due",
  recent: "suggestions.recent",
};

/**
 * The "Suggestions" button at the bottom of My Day, and the sheet it opens (feature 5 US7, FR-042
 * to FR-047, research R11): tasks from yesterday's My Day, tasks due today or earlier, and tasks
 * added in the last 7 days, each added with its plus. The sheet stays open after an add, and the
 * focus moves to the next plus, or to the close icon when none is left. Escape, the close icon,
 * a tap outside and the device's back button close it, and the focus returns to the button.
 */
export function SuggestionsSheet() {
  const { t, i18n } = useTranslation();
  const [isOpen, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  useBackButtonCloses(isOpen, close);

  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={setOpen}>
      <Button className="suggestions-button">
        <Icon name="lightbulb" />
        {t("suggestions.button")}
      </Button>
      <Modal className="sheet-modal suggestions-modal" isDismissable>
        <Dialog className="sheet suggestions-sheet">
          <SuggestionsContent language={i18n.language} close={close} />
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}

function SuggestionsContent({ language, close }: { language: string; close: () => void }) {
  const { t } = useTranslation();
  const today = useToday();
  const sections = useSuggestions(today, language);
  const toggleMyDay = useToggleMyDay();
  const body = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  const add = async (task: TaskRow) => {
    const pluses = [...(body.current?.querySelectorAll<HTMLElement>(".suggestion-add") ?? [])];
    const index = pluses.findIndex(
      (el) => el.closest("[data-task-id]")?.getAttribute("data-task-id") === task.id,
    );
    const nextId = pluses
      .slice(index + 1)
      .concat(pluses.slice(0, Math.max(index, 0)))
      .map((el) => el.closest("[data-task-id]")?.getAttribute("data-task-id"))[0];
    if (!(await toggleMyDay(task, true))) return;
    // After the row has left: the next plus, or the close icon (FR-045).
    requestAnimationFrame(() => {
      const next = nextId
        ? body.current?.querySelector<HTMLElement>(`[data-task-id="${nextId}"] .suggestion-add`)
        : null;
      (next ?? closeButton.current)?.focus();
    });
  };

  return (
    <>
      <div className="sheet-top">
        <Heading slot="title" level={2} className="suggestions-heading">
          {t("suggestions.heading")}
        </Heading>
        <Button
          ref={closeButton}
          className="icon-button"
          aria-label={t("suggestions.close")}
          onPress={close}
        >
          <Icon name="dismiss" />
        </Button>
      </div>
      <div ref={body} className="stack">
        {sections && sections.length === 0 ? (
          <p className="muted">{t("suggestions.empty")}</p>
        ) : null}
        {sections?.map(({ section, tasks }) => (
          <section key={section} aria-labelledby={`suggestions-${section}`}>
            <h3 id={`suggestions-${section}`} className="suggestions-section">
              {t(headings[section])}
            </h3>
            <ul className="tasks" aria-labelledby={`suggestions-${section}`}>
              {tasks.map(({ task, list }) => (
                <li key={task.id}>
                  <TaskItem task={task} listName={list.name} onSuggest={(row) => void add(row)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
