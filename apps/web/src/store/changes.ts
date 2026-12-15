import {
  applyListChange,
  applyMembershipChange,
  applyMyDayChange,
  applyReminderChange,
  applySettingsChange,
  applyTaskChange,
  dueDate as dueDateSchema,
  listName,
  nextColor,
  rowKeyOf,
  sortKey as sortKeySchema,
  taskTitle,
  type ListColor,
  type NewSyncChange,
  type SyncChange,
  type TaskRow,
  type TaskSort,
} from "@muni/shared";
import { generateKeyBetween } from "fractional-indexing";
import { todayIso } from "../lists/dates";
import { allTables, db, defaultSettings, getMeta, setMeta } from "./db";
import { localChanges } from "./events";

/**
 * One function per user action (contracts/local-store.md). Each writes the changed row and its
 * outbox entry in one transaction (rule 1), so the change shows at once, survives a restart, and
 * waits in order to be sent (FR-028). Input is checked with the shared field rules first; the
 * screens check it too, to show a message.
 */

/** The device could not keep the change; nothing was queued (FR-036). */
export class NotSavedError extends Error {
  override name = "NotSavedError";
  constructor(cause: unknown) {
    super("The change could not be saved on this device", { cause });
  }
}

function newId(): string {
  return crypto.randomUUID();
}

type Write = (change: SyncChange, ctx: { userId: string; now: number }) => Promise<void>;

/** One change and how it writes its rows. */
interface Step {
  change: NewSyncChange | (() => Promise<NewSyncChange>);
  write: Write;
}

/**
 * Writes changes' rows and their outbox entries together, in order, then tells the sync engine. A
 * change given as a function is made inside the transaction, so what it reads (such as the last
 * task's sort key) cannot change before it is written.
 */
async function commitAll(steps: Step[]): Promise<void> {
  try {
    await db.transaction("rw", allTables(), async () => {
      const userId = await getMeta("userId");
      if (!userId) throw new Error("No user owns the local copy");
      const now = Date.now();
      for (const { change, write } of steps) {
        const made = typeof change === "function" ? await change() : change;
        const full = { id: newId(), ...made } as SyncChange;
        await write(full, { userId, now });
        await db.outbox.add({ change: full, rowKey: rowKeyOf(full), createdAt: now });
      }
    });
  } catch (error) {
    throw new NotSavedError(error);
  }
  localChanges.emit();
}

function commit(change: Step["change"], write: Write): Promise<void> {
  return commitAll([{ change, write }]);
}

async function writeList(change: SyncChange, ctx: { userId: string; now: number }) {
  if (!("listId" in change)) return;
  const list = applyListChange(await db.lists.get(change.listId), change, ctx);
  if (list) await db.lists.put(list);
  const key: [string, string] = [change.listId, ctx.userId];
  const membership = applyMembershipChange(await db.memberships.get(key), change, ctx);
  if (membership) await db.memberships.put(membership);
}

async function writeTask(taskId: string, change: SyncChange, ctx: { userId: string; now: number }) {
  const task = applyTaskChange(await db.tasks.get(taskId), change, ctx);
  if (task) await db.tasks.put(task);
}

// Lists

/** The color a new list gets unless another is chosen: the one after the newest list's (FR-002). */
export async function nextListColor(): Promise<ListColor> {
  const lists = await db.lists
    .orderBy("createdAt")
    .filter((l) => l.deletedAt === null)
    .toArray();
  return nextColor(lists.at(-1)?.color ?? null);
}

/**
 * Creates a list owned by the user (FR-001), in the chosen color or else the next one (FR-002,
 * L-06).
 */
export async function createList(name: string, chosenColor?: ListColor): Promise<string> {
  const listId = newId();
  const validName = listName.parse(name);
  const color = chosenColor ?? (await nextListColor());
  await commit({ type: "list.create", listId, name: validName, color }, writeList);
  return listId;
}

export async function renameList(listId: string, name: string): Promise<void> {
  await commit({ type: "list.update", listId, name: listName.parse(name) }, writeList);
}

/** Deletes a list. Its tasks go when the server confirms the deletion (rule 4). */
export async function deleteList(listId: string): Promise<void> {
  await commit({ type: "list.delete", listId }, writeList);
}

export async function setTaskSort(listId: string, taskSort: TaskSort): Promise<void> {
  await commit({ type: "list.setTaskSort", listId, taskSort }, writeList);
}

// Tasks

/**
 * The sort key for a new task: before every task in the list (feature 3b research R4). Only the new
 * task gets a key; no other task changes (feature 3 research R7).
 */
async function keyBeforeFirst(listId: string): Promise<string> {
  let first: string | null = null;
  await db.tasks
    .where("listId")
    .equals(listId)
    .each((task) => {
      if (first === null || task.sortKey < first) first = task.sortKey;
    });
  return generateKeyBetween(null, first);
}

/**
 * Adds a task at the top of the list (TA-01, changed 2026-12-14; feature 3b FR-014). In the other
 * sort orders it takes its place by the sort, and is first again if the list is sorted manually.
 * With `remindAt`, the task's reminder is set in the same transaction, after it (feature 6 FR-009).
 */
export async function createTask(
  listId: string,
  title: string,
  options: { dueDate?: string | null; important?: boolean; remindAt?: number | null } = {},
): Promise<string> {
  const taskId = newId();
  const fields = {
    title: taskTitle.parse(title),
    dueDate: options.dueDate ? dueDateSchema.parse(options.dueDate) : null,
    important: options.important ?? false,
  };
  // Tasks added quickly one after another each go before the one before (SC-002, FR-014).
  const change = async () => ({
    type: "task.create" as const,
    taskId,
    listId,
    ...fields,
    sortKey: await keyBeforeFirst(listId),
  });
  const steps: Step[] = [{ change, write: (full, ctx) => writeTask(taskId, full, ctx) }];
  if (options.remindAt != null) {
    steps.push({
      change: { type: "reminder.set", taskId, remindAt: futureTime(options.remindAt) },
      write: (full, ctx) => writeReminder(taskId, full, ctx),
    });
  }
  await commitAll(steps);
  return taskId;
}

export interface TaskFields {
  title?: string;
  dueDate?: string | null;
  important?: boolean;
  sortKey?: string;
}

/** Changes only the fields given (FR-011, FR-015, FR-017). */
export async function updateTask(taskId: string, fields: TaskFields): Promise<void> {
  const change = { type: "task.update" as const, taskId } as {
    type: "task.update";
    taskId: string;
  } & TaskFields;
  if (fields.title !== undefined) change.title = taskTitle.parse(fields.title);
  if (fields.dueDate !== undefined) {
    change.dueDate = fields.dueDate === null ? null : dueDateSchema.parse(fields.dueDate);
  }
  if (fields.important !== undefined) change.important = fields.important;
  if (fields.sortKey !== undefined) change.sortKey = sortKeySchema.parse(fields.sortKey);
  await commit(change, (full, ctx) => writeTask(taskId, full, ctx));
}

/**
 * Completes a task with the device's time, or makes it incomplete again (FR-009). `knownRow` is a
 * task shown from the server's pages and not kept on the device: it is stored again, so a task
 * made incomplete comes back into the copy (research R8).
 */
export async function setCompleted(
  taskId: string,
  completed: boolean,
  knownRow?: TaskRow,
): Promise<void> {
  const change = completed
    ? { type: "task.setCompleted" as const, taskId, completed, completedAt: Date.now() }
    : { type: "task.setCompleted" as const, taskId, completed };
  await commit(change, async (full, ctx) => {
    if (knownRow && !(await db.tasks.get(taskId))) await db.tasks.put(knownRow);
    await writeTask(taskId, full, ctx);
  });
}

/**
 * Deletes a task. The device stops showing it at once; the row is removed when the server has the
 * deletion. There is no undo (TA-04, changed 2026-12-14): the server still accepts `task.restore`
 * from devices on the previous version (feature 3b FR-017).
 */
export async function deleteTask(taskId: string): Promise<void> {
  await commit({ type: "task.delete", taskId }, (full, ctx) => writeTask(taskId, full, ctx));
}

// My Day (feature 5 contracts/local-store.md "Store functions")

async function writeMyDay(
  taskId: string,
  change: SyncChange,
  ctx: { userId: string; now: number },
) {
  const row = applyMyDayChange(await db.myDay.get(taskId), change, ctx);
  if (row) await db.myDay.put(row);
}

/**
 * Adds a task to the user's My Day for the device's local date at this moment, so an add just
 * after midnight belongs to the new day (research R6). Never changes the task (FR-014).
 */
export async function addToMyDay(taskId: string): Promise<void> {
  await commit({ type: "myDay.add", taskId, date: todayIso() }, (full, ctx) =>
    writeMyDay(taskId, full, ctx),
  );
}

/** Removes a task from the user's My Day. The task stays as it is (FR-003). */
export async function removeFromMyDay(taskId: string): Promise<void> {
  await commit({ type: "myDay.remove", taskId }, (full, ctx) => writeMyDay(taskId, full, ctx));
}

// Reminders (feature 6 contracts/local-store.md "Store functions")

/** The device's time refuses a reminder that is not in the future, as the screens do (FR-008). */
function futureTime(remindAt: number): number {
  if (!Number.isInteger(remindAt) || remindAt <= Date.now()) {
    throw new RangeError("A reminder must be in the future");
  }
  return remindAt;
}

async function writeReminder(
  taskId: string,
  change: SyncChange,
  ctx: { userId: string; now: number },
) {
  const row = applyReminderChange(await db.reminders.get(taskId), change, ctx);
  if (row) await db.reminders.put(row);
}

/** Sets or changes the task's reminder for the user (FR-007, FR-013). */
export async function setReminder(taskId: string, remindAt: number): Promise<void> {
  const at = futureTime(remindAt);
  await commit({ type: "reminder.set", taskId, remindAt: at }, (full, ctx) =>
    writeReminder(taskId, full, ctx),
  );
}

/** Removes the task's reminder for the user (FR-014). */
export async function removeReminder(taskId: string): Promise<void> {
  await commit({ type: "reminder.remove", taskId }, (full, ctx) =>
    writeReminder(taskId, full, ctx),
  );
}

// Settings

export async function updateSettings(confirmDelete: boolean): Promise<void> {
  await commit({ type: "settings.update", confirmDelete }, async (change) => {
    const settings = (await getMeta("settings")) ?? defaultSettings;
    await setMeta("settings", applySettingsChange(settings, change));
  });
}

/** For screens: a task's place helpers live in the store so drag and the menu share them. */
export function keyBetween(before: TaskRow | undefined, after: TaskRow | undefined): string {
  const a = before?.sortKey ?? null;
  const b = after?.sortKey ?? null;
  // Two tasks can share a key after moves on two devices; they are then ordered by ID, and a key
  // between equal keys does not exist, so the move goes just after the first.
  if (a !== null && b !== null && a >= b) return generateKeyBetween(a, null);
  return generateKeyBetween(a, b);
}
