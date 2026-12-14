import { useEffect, useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { storeMessages, type StoreMessage } from "../store/events";

/** How long a message stays unless dismissed. */
export const messageMs = 10_000;

/**
 * Short messages about saving and syncing, read by the screen reader (FR-034, FR-036): a change
 * the server refused, naming the list or task and why; a change the device could not keep; a list
 * or task deleted on another device. No list of refused changes is kept.
 */
export function SyncMessages() {
  const { t } = useTranslation();
  const [messages, setMessages] = useState<{ id: number; text: string }[]>([]);

  useEffect(() => {
    let next = 0;
    const textOf = (message: StoreMessage): string => {
      switch (message.kind) {
        case "rejected":
          return t(`sync.rejected.${message.reason}`, {
            name: message.name ? t("sync.quoted", { name: message.name }) : t("sync.unnamed"),
          });
        case "notSaved":
          return t("sync.notSaved");
        case "listDeleted":
          return t("list.deletedElsewhere", { name: message.name });
        case "taskDeleted":
          return t("taskPage.deletedElsewhere", { title: message.name });
        case "noAccess":
          return t("sync.noAccess", { name: message.name });
        case "info":
          return message.text;
      }
    };
    return storeMessages.subscribe((message) => {
      const id = next++;
      setMessages((current) => [...current, { id, text: textOf(message) }]);
      setTimeout(
        () => setMessages((current) => current.filter((item) => item.id !== id)),
        messageMs,
      );
    });
  }, [t]);

  return (
    <div className="messages" role="status">
      {messages.map((message) => (
        <p key={message.id} className="message-item">
          <span>{message.text}</span>
          <Button
            className="icon-button"
            aria-label={t("common.dismiss")}
            onPress={() => setMessages((current) => current.filter((m) => m.id !== message.id))}
          >
            ×
          </Button>
        </p>
      ))}
    </div>
  );
}
