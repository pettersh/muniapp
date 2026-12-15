import type {
  ListRow,
  MembershipRow,
  MyDayRow,
  ReminderRow,
  SyncChange,
  TaskRow,
  UserSettings,
} from "../api/sync.js";

/**
 * Applying a change to a row (data-model.md "Rules for changes"). A change sets only the fields it
 * names. The app uses this to write a change to its own copy, and to put waiting changes on top of
 * the rows a pull brings (research R4, contracts/local-store.md rule 4).
 *
 * Each function returns the row after the change, or the row unchanged when the change does not
 * concern it. `undefined` means there is no row (it does not exist yet).
 */

export interface MergeContext {
  /** The signed-in user. */
  userId: string;
  /** The time to use for `updatedAt` and other times set by the change. */
  now: number;
}

/**
 * The outbox key of the row a change belongs to (contracts/local-store.md). Changes to a list and
 * to the user's membership of it share the list's key.
 */
export function rowKeyOf(change: SyncChange): string {
  switch (change.type) {
    case "list.create":
    case "list.update":
    case "list.delete":
    case "list.setTaskSort":
      return `list:${change.listId}`;
    case "task.create":
    case "task.update":
    case "task.setCompleted":
    case "task.delete":
    case "task.restore":
      return `task:${change.taskId}`;
    case "settings.update":
      return "settings";
    case "myDay.add":
    case "myDay.remove":
      return `myDay:${change.taskId}`;
    case "reminder.set":
    case "reminder.remove":
      return `reminder:${change.taskId}`;
  }
}

export function applyListChange(
  row: ListRow | undefined,
  change: SyncChange,
  { now }: MergeContext,
): ListRow | undefined {
  switch (change.type) {
    case "list.create":
      return (
        row ?? {
          id: change.listId,
          name: change.name,
          color: change.color,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        }
      );
    case "list.update":
      return row && row.id === change.listId ? { ...row, name: change.name, updatedAt: now } : row;
    case "list.delete":
      return row && row.id === change.listId ? { ...row, deletedAt: now, updatedAt: now } : row;
    default:
      return row;
  }
}

export function applyMembershipChange(
  row: MembershipRow | undefined,
  change: SyncChange,
  { userId, now }: MergeContext,
): MembershipRow | undefined {
  switch (change.type) {
    case "list.create":
      return (
        row ?? {
          listId: change.listId,
          userId,
          role: "owner",
          taskSort: "manual",
          addedAt: now,
          updatedAt: now,
          deletedAt: null,
          removedBy: null,
        }
      );
    case "list.setTaskSort":
      return row && row.listId === change.listId
        ? { ...row, taskSort: change.taskSort, updatedAt: now }
        : row;
    default:
      return row;
  }
}

export function applyTaskChange(
  row: TaskRow | undefined,
  change: SyncChange,
  { userId, now }: MergeContext,
): TaskRow | undefined {
  if (change.type === "task.create") {
    return (
      row ?? {
        id: change.taskId,
        listId: change.listId,
        title: change.title,
        dueDate: change.dueDate,
        important: change.important,
        sortKey: change.sortKey,
        completedAt: null,
        completedBy: null,
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }
    );
  }
  if (!row || !("taskId" in change) || row.id !== change.taskId) return row;
  switch (change.type) {
    case "task.update": {
      const next = { ...row, updatedAt: now };
      if (change.title !== undefined) next.title = change.title;
      if (change.dueDate !== undefined) next.dueDate = change.dueDate;
      if (change.important !== undefined) next.important = change.important;
      if (change.sortKey !== undefined) next.sortKey = change.sortKey;
      return next;
    }
    case "task.setCompleted":
      return change.completed
        ? { ...row, completedAt: change.completedAt ?? now, completedBy: userId, updatedAt: now }
        : { ...row, completedAt: null, completedBy: null, updatedAt: now };
    case "task.delete":
      return { ...row, deletedAt: now, updatedAt: now };
    case "task.restore":
      return { ...row, deletedAt: null, updatedAt: now };
    default:
      return row;
  }
}

/**
 * A change to the user's My Day entry for a task (feature 5 data-model.md `my_day_item`). Adding
 * makes the row, or revives it with the new date; removing marks it deleted.
 */
export function applyMyDayChange(
  row: MyDayRow | undefined,
  change: SyncChange,
  { now }: MergeContext,
): MyDayRow | undefined {
  switch (change.type) {
    case "myDay.add":
      if (row && row.taskId !== change.taskId) return row;
      return {
        taskId: change.taskId,
        date: change.date,
        addedAt: now,
        updatedAt: now,
        deletedAt: null,
      };
    case "myDay.remove":
      return row && row.taskId === change.taskId ? { ...row, deletedAt: now, updatedAt: now } : row;
    default:
      return row;
  }
}

/**
 * A change to the user's reminder on a task (feature 6 contracts/sync-api.md "Change types").
 * Setting makes the row, or sets it again with a cleared outcome; removing marks it deleted.
 */
export function applyReminderChange(
  row: ReminderRow | undefined,
  change: SyncChange,
  { now }: MergeContext,
): ReminderRow | undefined {
  switch (change.type) {
    case "reminder.set":
      if (row && row.taskId !== change.taskId) return row;
      return {
        taskId: change.taskId,
        remindAt: change.remindAt,
        outcome: null,
        outcomeAt: null,
        updatedAt: now,
        deletedAt: null,
      };
    case "reminder.remove":
      return row && row.taskId === change.taskId ? { ...row, deletedAt: now, updatedAt: now } : row;
    default:
      return row;
  }
}

export function applySettingsChange(settings: UserSettings, change: SyncChange): UserSettings {
  return change.type === "settings.update"
    ? { ...settings, confirmDelete: change.confirmDelete }
    : settings;
}
