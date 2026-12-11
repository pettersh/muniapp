import {
  applyListChange,
  applyMembershipChange,
  applySettingsChange,
  applyTaskChange,
  dueDate as dueDateSchema,
  listName,
  nextColor,
  rowKeyOf,
  sortKey as sortKeySchema,
  taskTitle,
  type NewSyncChange,
  type SyncChange,
  type TaskRow,
  type TaskSort,
} from "@muni/shared";
import { generateKeyBetween } from "fractional-indexing";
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

/**
 * Writes a change's rows and its outbox entry together, then tells the sync engine. A change given
 * as a function is made inside the transaction, so what it reads (such as the last task's sort key)
 * cannot change before it is written.
 */
async function commit(
  change: NewSyncChange | (() => Promise<NewSyncChange>),
  write: (change: SyncChange, ctx: { userId: string; now: number }) => Promise<void>,
): Promise<void> {
  try {
    await db.transaction("rw", allTables(), async () => {
      const userId = await getMeta("userId");
      if (!userId) throw new Error("No user owns the local copy");
      const now = Date.now();
      const made = typeof change === "function" ? await change() : change;
      const full = { id: newId(), ...made } as SyncChange;
      await write(full, { userId, now });
      await db.outbox.add({ change: full, rowKey: rowKeyOf(full), createdAt: now });
    });
  } catch (error) {
    throw new NotSavedError(error);
  }
  localChanges.emit();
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

/** Creates a list owned by the user, with the color after their newest list's (FR-001, FR-002). */
export async function createList(name: string): Promise<string> {
  const listId = newId();
  const validName = listName.parse(name);
  const lists = await db.lists
    .orderBy("createdAt")
    .filter((l) => l.deletedAt === null)
    .toArray();
  const color = nextColor(lists.at(-1)?.color ?? null);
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

/** The sort key for a new task: after every task in the list (research R7). */
async function keyAfterLast(listId: string): Promise<string> {
  let last: string | null = null;
  await db.tasks
    .where("listId")
    .equals(listId)
    .each((task) => {
      if (last === null || task.sortKey > last) last = task.sortKey;
    });
  return generateKeyBetween(last, null);
}

/** Adds a task at the bottom of the list (TA-01, FR-018). */
export async function createTask(
  listId: string,
  title: string,
  options: { dueDate?: string | null; important?: boolean } = {},
): Promise<string> {
  const taskId = newId();
  const fields = {
    title: taskTitle.parse(title),
    dueDate: options.dueDate ? dueDateSchema.parse(options.dueDate) : null,
    important: options.important ?? false,
  };
  // Tasks added quickly one after another each go after the one before (SC-002).
  const change = async () => ({
    type: "task.create" as const,
    taskId,
    listId,
    ...fields,
    sortKey: await keyAfterLast(listId),
  });
  await commit(change, (full, ctx) => writeTask(taskId, full, ctx));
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

/** Deletes a task. The row stays on the device for undo until the server has the deletion. */
export async function deleteTask(taskId: string): Promise<void> {
  await commit({ type: "task.delete", taskId }, (full, ctx) => writeTask(taskId, full, ctx));
}

/**
 * Undo for a deleted task (TA-04, rule 3). A `task.delete` that has not been sent is removed from
 * the outbox; otherwise a `task.restore` is queued. Either way the row comes back as it was.
 */
export async function restoreTask(taskId: string): Promise<void> {
  const rowKey = `task:${taskId}`;
  let removed = false;
  try {
    await db.transaction("rw", allTables(), async () => {
      const entries = await db.outbox.where("rowKey").equals(rowKey).sortBy("seq");
      const waitingDelete = entries
        .reverse()
        .find((entry) => entry.change.type === "task.delete" && entry.sentAt === undefined);
      if (!waitingDelete) return;
      await db.outbox.delete(waitingDelete.seq!);
      const task = await db.tasks.get(taskId);
      if (task) await db.tasks.put({ ...task, deletedAt: null });
      removed = true;
    });
  } catch (error) {
    throw new NotSavedError(error);
  }
  if (!removed) {
    await commit({ type: "task.restore", taskId }, (full, ctx) => writeTask(taskId, full, ctx));
  }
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
