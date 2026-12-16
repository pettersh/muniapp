import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";

/**
 * The warning when Muni is at or over its user limit (feature 7b FR-024, contracts/screens.md "1.
 * Requests to join"): the numbers, and a choice to go on. Shared by approving a request, creating
 * an invitation to Muni, and adding an address to the allowlist. The limit is soft: the server
 * asked for this confirmation, and the app sends the action again with `confirmOverLimit`.
 */
export function OverLimitDialog({
  numbers,
  action,
  onConfirm,
  onCancel,
}: {
  /** The numbers the server gave, or null while the dialog is closed. */
  numbers: { users: number; limit: number } | null;
  /** `approve` asks "Approve anyway?"; `goOn` asks "Go on anyway?". */
  action: "approve" | "goOn";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      className="modal"
      isDismissable
      isOpen={numbers !== null}
      onOpenChange={(open) => !open && onCancel()}
    >
      <Dialog role="alertdialog" className="dialog">
        <Heading slot="title">{t("admin.overLimit.title")}</Heading>
        <p>
          {t("admin.overLimit.body", { users: numbers?.users ?? 0, limit: numbers?.limit ?? 0 })}{" "}
          {t(
            action === "approve"
              ? "admin.overLimit.approveQuestion"
              : "admin.overLimit.goOnQuestion",
          )}
        </p>
        <div className="actions">
          <Button className="button button-secondary" onPress={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button className="button" onPress={onConfirm}>
            {t(action === "approve" ? "admin.overLimit.approve" : "admin.overLimit.goOn")}
          </Button>
        </div>
      </Dialog>
    </Modal>
  );
}
