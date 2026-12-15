import { translate, type Language, type PushPayload } from "@muni/shared";

/**
 * The notifications' content (feature 6 research R8, contracts/push-api.md "Payload"). The texts
 * come from the same translation files as the app's (NF-18). The payload is encrypted for the
 * device, and never logged (FR-033, FR-034).
 */

/**
 * The language of a notification (FR-036): the one the user chose in settings, or, when they chose
 * none, the one the device had when it turned notifications on.
 */
export function payloadLanguage(
  userLanguage: string | null | undefined,
  subscriptionLanguage: Language,
): Language {
  return userLanguage === "nb" || userLanguage === "en" ? userLanguage : subscriptionLanguage;
}

/** A reminder: the task's title, and the list's name below it. Opens the task. */
export function reminderPayload(
  task: { id: string; title: string; listId: string },
  listName: string,
  language: Language,
): PushPayload {
  return {
    kind: "reminder",
    title: task.title,
    body: listName,
    tag: `reminder:${task.id}`,
    url: `/lists/${task.listId}/tasks/${task.id}`,
    lang: language,
  };
}

/** Told a removed member that they no longer have the list (FR-020). Opens the home page. */
export function listRemovedPayload(
  list: { id: string; name: string },
  language: Language,
): PushPayload {
  return {
    kind: "listRemoved",
    title: translate(language, "notification.title"),
    body: translate(language, "notification.listRemoved", { name: list.name }),
    tag: `list:${list.id}`,
    url: "/",
    lang: language,
  };
}

/** Told a member that the owner deleted the list (FR-021). Opens the home page. */
export function listDeletedPayload(
  list: { id: string; name: string },
  language: Language,
): PushPayload {
  return {
    kind: "listDeleted",
    title: translate(language, "notification.title"),
    body: translate(language, "notification.listDeleted", { name: list.name }),
    tag: `list:${list.id}`,
    url: "/",
    lang: language,
  };
}
