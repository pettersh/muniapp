import type { TaskRow } from "@muni/shared";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { save } from "../lists/save";
import { deleteTask, restoreTask } from "../store/changes";
import { channel } from "../store/events";
import { defaultSettings, getMeta } from "../store/db";
import { announce } from "./announcer";

/** How long "Undo" is offered after a delete (TA-04, FR-013). */
export const undoMs = 5000;

interface UndoOffer {
  text: string;
  undo: () => Promise<void>;
}

const offers = channel<UndoOffer | null>();

/**
 * "Task deleted" with "Undo", for 5 seconds (TA-04). If the app is closed in that time, the
 * delete stands. Shown once, at the bottom of every screen.
 */
export function UndoToast() {
  const { t } = useTranslation();
  const [offer, setOffer] = useState<UndoOffer | null>(null);
  useEffect(() => offers.subscribe(setOffer), []);
  useEffect(() => {
    if (!offer) return;
    const timer = setTimeout(() => setOffer(null), undoMs);
    return () => clearTimeout(timer);
  }, [offer]);
  if (!offer) return null;
  return (
    <div className="toast" data-testid="undo-toast">
      <span>{offer.text}</span>
      <Button
        className="button button-secondary"
        onPress={() => {
          setOffer(null);
          void offer.undo();
        }}
      >
        {t("task.undo")}
      </Button>
    </div>
  );
}

/**
 * Deleting a task: a confirmation first when "Confirm before deleting" is on (UX-08), then the
 * delete, and "Undo" for 5 seconds. Both are announced (FR-043). Render `dialog` somewhere in the
 * component that calls `request`.
 */
export function useDeleteTask(onDeleted?: (task: TaskRow) => void): {
  request: (task: TaskRow) => void;
  dialog: ReactNode;
} {
  const { t } = useTranslation();
  const [pending, setPending] = useState<TaskRow | null>(null);

  const run = async (task: TaskRow) => {
    if (!(await save(deleteTask(task.id))).saved) return;
    announce(t("task.deleted"));
    onDeleted?.(task);
    offers.emit({
      text: t("task.deleted"),
      undo: async () => {
        await save(restoreTask(task.id));
        announce(t("task.restored", { title: task.title }));
      },
    });
  };

  // The stored setting is read when asked, so a delete right after the page opens follows it too.
  const request = (task: TaskRow) => {
    void (async () => {
      const { confirmDelete } =
        (await getMeta("settings").catch(() => undefined)) ?? defaultSettings;
      if (confirmDelete) setPending(task);
      else await run(task);
    })();
  };

  const dialog = (
    <Modal
      className="modal"
      isDismissable
      isOpen={pending !== null}
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
    >
      <Dialog role="alertdialog" className="dialog">
        <Heading slot="title">
          {t("task.delete.confirmTitle", { title: pending?.title ?? "" })}
        </Heading>
        <p>{t("task.delete.confirmBody")}</p>
        <div className="actions">
          <Button className="button button-secondary" onPress={() => setPending(null)}>
            {t("common.cancel")}
          </Button>
          <Button
            className="button button-danger"
            onPress={() => {
              const task = pending;
              setPending(null);
              if (task) void run(task);
            }}
          >
            {t("task.delete.confirm")}
          </Button>
        </div>
      </Dialog>
    </Modal>
  );

  return { request, dialog };
}
