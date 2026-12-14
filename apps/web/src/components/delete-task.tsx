import type { TaskRow } from "@muni/shared";
import { useState, type ReactNode } from "react";
import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { save } from "../lists/save";
import { deleteTask } from "../store/changes";
import { defaultSettings, getMeta } from "../store/db";
import { announce } from "./announcer";

/**
 * Deleting a task: a confirmation first when "Confirm before deleting" is on (UX-08), then the
 * delete, announced as "Task deleted" (FR-043). There is no undo (TA-04, changed 2026-12-14;
 * feature 3b FR-016). Render `dialog` somewhere in the component that calls `request`.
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
