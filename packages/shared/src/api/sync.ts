import { z } from "zod";
import { listColor } from "../lists/colors.js";
import { dueDate, listName, sortKey, taskSort, taskTitle, uuid } from "../lists/fields.js";

/**
 * The sync endpoints (contracts/sync-api.md): the change types sent with `POST /api/sync/push`,
 * the results, and the page returned by `GET /api/sync/pull`.
 */

export const maxChangesPerPush = 100;
export const maxPushBytes = 256 * 1024;
export const maxPullRows = 500;

const change = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.strictObject({ id: uuid, type: z.literal(type), ...shape });

export const listCreateChange = change("list.create", {
  listId: uuid,
  name: listName,
  color: listColor,
});
export const listUpdateChange = change("list.update", { listId: uuid, name: listName });
export const listDeleteChange = change("list.delete", { listId: uuid });
export const listSetTaskSortChange = change("list.setTaskSort", { listId: uuid, taskSort });
export const taskCreateChange = change("task.create", {
  taskId: uuid,
  listId: uuid,
  title: taskTitle,
  sortKey,
  dueDate: dueDate.nullable(),
  important: z.boolean(),
});
export const taskUpdateChange = change("task.update", {
  taskId: uuid,
  title: taskTitle.optional(),
  dueDate: dueDate.nullable().optional(),
  important: z.boolean().optional(),
  sortKey: sortKey.optional(),
}).superRefine((value, ctx) => {
  const named = ["title", "dueDate", "important", "sortKey"] as const;
  if (!named.some((field) => value[field] !== undefined)) {
    ctx.addIssue({ code: "custom", message: "A task.update changes at least one field" });
  }
});
export const taskSetCompletedChange = change("task.setCompleted", {
  taskId: uuid,
  completed: z.boolean(),
  completedAt: z.number().int().nonnegative().optional(),
}).superRefine((value, ctx) => {
  if (value.completed && value.completedAt === undefined) {
    ctx.addIssue({ code: "custom", path: ["completedAt"], message: "Required when completed" });
  }
});
export const taskDeleteChange = change("task.delete", { taskId: uuid });
export const taskRestoreChange = change("task.restore", { taskId: uuid });
export const settingsUpdateChange = change("settings.update", { confirmDelete: z.boolean() });
/**
 * Adds a task to the user's My Day for the device's local date (feature 5 contracts/sync-api.md).
 * The date follows the `dueDate` rule (data-model.md `my_day_item.date`).
 */
export const myDayAddChange = change("myDay.add", { taskId: uuid, date: dueDate });
/** Removes a task from the user's My Day. Never changes the task. */
export const myDayRemoveChange = change("myDay.remove", { taskId: uuid });
/**
 * Sets the user's own reminder on a task (feature 6 contracts/sync-api.md), the moment in
 * milliseconds since 1970 (data-model.md `reminder.remind_at`). A past moment is accepted: the
 * server's sender decides whether it is still sent (research R2). The server refuses one more
 * than 5 years ahead of its clock.
 */
export const reminderSetChange = change("reminder.set", {
  taskId: uuid,
  remindAt: z.number().int().nonnegative(),
});
/** Removes the user's own reminder on a task. Never changes the task. */
export const reminderRemoveChange = change("reminder.remove", { taskId: uuid });

/** One change, as stored in the app's outbox and sent to the server. */
export const syncChange = z.discriminatedUnion("type", [
  listCreateChange,
  listUpdateChange,
  listDeleteChange,
  listSetTaskSortChange,
  taskCreateChange,
  taskUpdateChange,
  taskSetCompletedChange,
  taskDeleteChange,
  taskRestoreChange,
  settingsUpdateChange,
  myDayAddChange,
  myDayRemoveChange,
  reminderSetChange,
  reminderRemoveChange,
]);

export type SyncChange = z.infer<typeof syncChange>;
export type SyncChangeType = SyncChange["type"];
export type ChangeOf<T extends SyncChangeType> = Extract<SyncChange, { type: T }>;
/** A change before it gets its ID. */
export type NewSyncChange = SyncChange extends infer C
  ? C extends SyncChange
    ? Omit<C, "id">
    : never
  : never;

export const syncChangeTypes = [
  "list.create",
  "list.update",
  "list.delete",
  "list.setTaskSort",
  "task.create",
  "task.update",
  "task.setCompleted",
  "task.delete",
  "task.restore",
  "settings.update",
  "myDay.add",
  "myDay.remove",
  "reminder.set",
  "reminder.remove",
] as const satisfies readonly SyncChangeType[];

/** Body of `POST /api/sync/push`: 1–100 changes, oldest first. */
export const pushRequest = z.strictObject({
  changes: z.array(syncChange).min(1).max(maxChangesPerPush),
});

export type PushRequest = z.infer<typeof pushRequest>;

// Rows as the server sends them. Times are milliseconds since 1970.

export const listRow = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
});
export type ListRow = z.infer<typeof listRow>;

export const membershipRow = z.object({
  listId: z.string(),
  userId: z.string(),
  role: z.enum(["owner", "editor"]),
  taskSort,
  addedAt: z.number(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
  /**
   * The owner who removed the member; null while active or when they left; the user's own ID when
   * they deleted their account (feature 4 data-model.md `membership.removed_by`).
   */
  removedBy: z.string().nullable(),
});
export type MembershipRow = z.infer<typeof membershipRow>;

export const taskRow = z.object({
  id: z.string(),
  listId: z.string(),
  title: z.string(),
  dueDate: z.string().nullable(),
  important: z.boolean(),
  sortKey: z.string(),
  completedAt: z.number().nullable(),
  completedBy: z.string().nullable(),
  createdBy: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
});
export type TaskRow = z.infer<typeof taskRow>;

/**
 * One task in the user's own My Day (feature 5 data-model.md "The pull: myDay"). It has no user
 * ID: the server only ever sends the requesting user's own rows.
 */
export const myDayRow = z.object({
  taskId: z.string(),
  date: z.string(),
  addedAt: z.number(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
});
export type MyDayRow = z.infer<typeof myDayRow>;

/** What happened when a reminder's time came (feature 6 data-model.md `reminder.outcome`). */
export const reminderOutcome = z.enum(["sent", "missed", "skipped"]);
export type ReminderOutcome = z.infer<typeof reminderOutcome>;

/**
 * One of the user's own reminders (feature 6 data-model.md "The pull: reminders"). It has no user
 * ID and no claim: the server only ever sends the requesting user's own rows.
 */
export const reminderRow = z.object({
  taskId: z.string(),
  remindAt: z.number(),
  /** Null while the reminder waits (`reminder.outcome`). */
  outcome: reminderOutcome.nullable(),
  /** When the outcome was set (`reminder.outcome_at`). */
  outcomeAt: z.number().nullable(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
});
export type ReminderRow = z.infer<typeof reminderRow>;

export const userSettings = z.object({ confirmDelete: z.boolean() });
export type UserSettings = z.infer<typeof userSettings>;

/** Why the server refused a change (contracts/sync-api.md "Answer"). */
export const rejectionReasons = [
  "forbidden",
  "not_found",
  "list_deleted",
  "task_deleted",
  "invalid",
] as const;
export const rejectionReason = z.enum(rejectionReasons);
export type RejectionReason = z.infer<typeof rejectionReason>;

/** The row as it now is on the server, when the user may see it. */
export const currentRow = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("list"), row: listRow }),
  z.object({ kind: z.literal("membership"), row: membershipRow }),
  z.object({ kind: z.literal("task"), row: taskRow }),
]);
export type CurrentRow = z.infer<typeof currentRow>;

export const changeOutcome = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("applied") }),
  z.object({
    outcome: z.literal("rejected"),
    reason: rejectionReason,
    current: currentRow.optional(),
  }),
]);
export type ChangeOutcome = z.infer<typeof changeOutcome>;

export const pushResult = z.intersection(z.object({ id: z.string() }), changeOutcome);
export type PushResult = z.infer<typeof pushResult>;

/** Answer of `POST /api/sync/push`: one result per change, in the same order. */
export const pushResponse = z.object({ results: z.array(pushResult) });
export type PushResponse = z.infer<typeof pushResponse>;

/** Query of `GET /api/sync/pull`. */
export const pullQuery = z.object({ since: z.coerce.number().int().nonnegative().default(0) });

/**
 * A person the user may see in their lists, now or before (feature 4 research R9). Never an email
 * address. A deleted account has an empty name and `deleted: true`.
 */
export const person = z.object({ id: z.string(), name: z.string(), deleted: z.boolean() });
export type Person = z.infer<typeof person>;

/** Answer of `GET /api/sync/pull`. */
export const pullResponse = z.object({
  lists: z.array(listRow),
  memberships: z.array(membershipRow),
  tasks: z.array(taskRow),
  /** The user's own My Day entries (feature 5). An older server sends none. */
  myDay: z.array(myDayRow).default([]),
  /** The user's own reminders (feature 6). An older server sends none. */
  reminders: z.array(reminderRow).default([]),
  /** For each list, the number of completed tasks on the server that are not deleted. */
  completedCounts: z.record(z.string(), z.number().int().nonnegative()),
  settings: userSettings,
  /** Every person in the user's lists, always complete (feature 4 data-model.md). */
  people: z.array(person),
  version: z.number().int().nonnegative(),
  hasMore: z.boolean(),
});
export type PullResponse = z.infer<typeof pullResponse>;
