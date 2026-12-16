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

/**
 * Told the administrator that a new request to join came in (feature 7b research R9, FR-009). No
 * name, address or message: the page it opens shows them. Opens the admin page on the request.
 */
export function joinRequestPayload(requestId: string, language: Language): PushPayload {
  return {
    kind: "joinRequest",
    title: translate(language, "notification.title"),
    body: translate(language, "notification.joinRequest"),
    tag: `joinRequest:${requestId}`,
    url: `/admin?request=${requestId}`,
    lang: language,
  };
}

/** What happened to a backed request, for the backer's notification. */
export type JoinOutcome = "approved" | "declined" | "expired";

const joinOutcomeKeys = {
  approved: "notification.joinApproved",
  declined: "notification.joinDeclined",
  expired: "notification.joinExpired",
} as const;

/**
 * Told the backer how their guest's request ended (feature 7b research R9, FR-013). No name and no
 * list name. Opens the list's members view, or the home page when the list is gone.
 */
export function joinDecidedPayload(
  requestId: string,
  outcome: JoinOutcome,
  listId: string | null,
  language: Language,
): PushPayload {
  return {
    kind: "joinDecided",
    title: translate(language, "notification.title"),
    body: translate(language, joinOutcomeKeys[outcome]),
    tag: `joinDecided:${requestId}`,
    url: listId ? `/lists/${listId}/members` : "/",
    lang: language,
  };
}
