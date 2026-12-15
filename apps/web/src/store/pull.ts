import {
  applyListChange,
  applyMembershipChange,
  applyMyDayChange,
  applyReminderChange,
  applySettingsChange,
  applyTaskChange,
  type CurrentRow,
  type ListRow,
  type MembershipRow,
  type MyDayRow,
  type PullResponse,
  type ReminderRow,
  type TaskRow,
} from "@muni/shared";
import { addDays, todayIso } from "../lists/dates";
import { allTables, db, defaultSettings, getMeta, setMeta, type OutboxEntry } from "./db";
import { markListLeft } from "./events";

/** Tasks completed longer ago are kept only on the server (FR-026, research R8). */
export const deviceCompletedWindowMs = 30 * 24 * 60 * 60 * 1000;

/** Reminders settled longer ago are dropped from the device (feature 6 rule 19). */
export const deviceSettledReminderWindowMs = 30 * 24 * 60 * 60 * 1000;

/** Waiting changes by row key, oldest first. */
async function waitingByRow(): Promise<Map<string, OutboxEntry[]>> {
  const byRow = new Map<string, OutboxEntry[]>();
  for (const entry of await db.outbox.orderBy("seq").toArray()) {
    const list = byRow.get(entry.rowKey) ?? [];
    list.push(entry);
    byRow.set(entry.rowKey, list);
  }
  return byRow;
}

/**
 * Removes a list with its tasks and memberships from the device, and the user's My Day entries and
 * reminders for its tasks with their waiting changes (feature 5 rule 14, feature 6 rule 18).
 */
async function removeList(listId: string): Promise<void> {
  const taskIds = await db.tasks.where("listId").equals(listId).primaryKeys();
  await db.myDay.bulkDelete(taskIds);
  await db.reminders.bulkDelete(taskIds);
  await db.outbox
    .where("rowKey")
    .anyOf(taskIds.flatMap((id) => [`myDay:${id}`, `reminder:${id}`]))
    .delete();
  await db.lists.delete(listId);
  await db.tasks.where("listId").equals(listId).delete();
  await db.memberships.where("listId").equals(listId).delete();
}

/** The list an outbox entry belongs to, or null for settings (read before its rows are removed). */
export async function listOf(entry: OutboxEntry): Promise<string | null> {
  const { change } = entry;
  if ("listId" in change) return change.listId;
  if ("taskId" in change) return (await db.tasks.get(change.taskId))?.listId ?? null;
  return null;
}

/** A list the user is no longer a member of (feature 4 local-store rule 10). */
export interface LostList {
  listId: string;
  /** The list's name as the device had it, or null if the device did not have it. */
  name: string | null;
  /** Someone else removed the user; null when the user left. */
  removedBy: string | null;
}

/**
 * The user's own membership arrived ended (feature 4 rule 10, research R6): the list goes from the
 * device with its tasks, memberships and waiting changes.
 */
async function loseList(row: MembershipRow): Promise<LostList> {
  const name = (await db.lists.get(row.listId))?.name ?? null;
  for (const entry of await db.outbox.toArray()) {
    if ((await listOf(entry)) === row.listId) await db.outbox.delete(entry.seq!);
  }
  await removeList(row.listId);
  markListLeft(row.listId);
  return { listId: row.listId, name, removedBy: row.removedBy };
}

/**
 * Stores rows from the server with the user's waiting changes on top (rule 4, research R4). A
 * deleted list goes with its tasks and memberships. A deleted task goes, unless a waiting change
 * restores it (from an outbox kept by an earlier version); a task the user deleted but whose deletion
 * is still waiting stays, hidden, until the server has it.
 */
async function storeRows(
  rows: {
    lists: ListRow[];
    memberships: MembershipRow[];
    tasks: TaskRow[];
    myDay?: MyDayRow[];
    reminders?: ReminderRow[];
  },
  waiting: Map<string, OutboxEntry[]>,
  userId: string,
): Promise<LostList[]> {
  const now = Date.now();
  const ctx = { userId, now };
  const removedLists = new Set<string>();
  const lost: LostList[] = [];

  // The user's own ended memberships first, so nothing else about those lists is stored.
  for (const row of rows.memberships) {
    if (row.userId !== userId || row.deletedAt === null) continue;
    removedLists.add(row.listId);
    lost.push(await loseList(row));
  }

  for (const row of rows.lists) {
    if (removedLists.has(row.id)) continue;
    if (row.deletedAt !== null) {
      removedLists.add(row.id);
      await removeList(row.id);
      continue;
    }
    let merged: ListRow | undefined = row;
    for (const entry of waiting.get(`list:${row.id}`) ?? []) {
      merged = applyListChange(merged, entry.change, ctx);
    }
    if (merged) await db.lists.put(merged);
  }

  for (const row of rows.memberships) {
    if (removedLists.has(row.listId)) continue;
    if (row.deletedAt !== null) {
      await db.memberships.delete([row.listId, row.userId]);
      continue;
    }
    let merged: MembershipRow | undefined = row;
    if (row.userId === userId) {
      for (const entry of waiting.get(`list:${row.listId}`) ?? []) {
        merged = applyMembershipChange(merged, entry.change, ctx);
      }
    }
    if (merged) await db.memberships.put(merged);
  }

  for (const row of rows.tasks) {
    if (removedLists.has(row.listId)) continue;
    const entries = waiting.get(`task:${row.id}`) ?? [];
    let merged: TaskRow | undefined = row;
    for (const entry of entries) merged = applyTaskChange(merged, entry.change, ctx);
    if (!merged) continue;
    if (merged.deletedAt !== null && entries.length === 0) await db.tasks.delete(row.id);
    else await db.tasks.put(merged);
  }

  // The user's own My Day entries, with waiting changes on top (feature 5 rule 12). A deleted
  // entry stays until rule 15 trims it.
  for (const row of rows.myDay ?? []) {
    let merged: MyDayRow | undefined = row;
    for (const entry of waiting.get(`myDay:${row.taskId}`) ?? []) {
      merged = applyMyDayChange(merged, entry.change, ctx);
    }
    if (merged) await db.myDay.put(merged);
  }

  // The user's own reminders, with waiting changes on top (feature 6 rule 16). A deleted or settled
  // reminder stays until rule 19 trims it.
  for (const row of rows.reminders ?? []) {
    let merged: ReminderRow | undefined = row;
    for (const entry of waiting.get(`reminder:${row.taskId}`) ?? []) {
      merged = applyReminderChange(merged, entry.change, ctx);
    }
    if (merged) await db.reminders.put(merged);
  }
  return lost;
}

/**
 * Stores one pull page in one transaction, then its `version`, so a page is never half stored
 * (contracts/sync-api.md: the app stores `version` only after it has stored the page). Returns the
 * lists the user lost access to, for the message (feature 4 rule 10).
 */
export async function storePullPage(page: PullResponse): Promise<LostList[]> {
  return db.transaction("rw", allTables(), async () => {
    const userId = await getMeta("userId");
    if (!userId) throw new Error("No user owns the local copy");
    const waiting = await waitingByRow();
    const lost = await storeRows(page, waiting, userId);
    let settings = page.settings;
    for (const entry of waiting.get("settings") ?? []) {
      settings = applySettingsChange(settings, entry.change);
    }
    await setMeta("settings", settings ?? defaultSettings);
    await setMeta("completedCounts", page.completedCounts);
    // Always complete: replace in full (feature 4 rule 9).
    await db.people.clear();
    await db.people.bulkPut(page.people);
    await setMeta("version", page.version);
    return lost;
  });
}

/**
 * Drops a rejected change from the outbox, and stores the row the server sent with the rejection,
 * with the remaining waiting changes for it on top, or removes the row when the server sent none
 * (rule 5).
 */
export async function storeRejected(
  entry: OutboxEntry,
  current: CurrentRow | undefined,
): Promise<void> {
  const { rowKey } = entry;
  await db.transaction("rw", allTables(), async () => {
    await db.outbox.delete(entry.seq!);
    const userId = await getMeta("userId");
    if (!userId) return;
    const waiting = await waitingByRow();
    if (current) {
      await storeRows(
        {
          lists: current.kind === "list" ? [current.row] : [],
          memberships: current.kind === "membership" ? [current.row] : [],
          tasks: current.kind === "task" ? [current.row] : [],
        },
        waiting,
        userId,
      );
      return;
    }
    const [kind, id] = rowKey.split(":");
    if (!id) return;
    if (kind === "list") await removeList(id);
    if (kind === "task") await db.tasks.delete(id);
    // A rejected myDay.add: the task is not in My Day after all (feature 5 rule 13).
    if (kind === "myDay" && entry.change.type === "myDay.add") await db.myDay.delete(id);
    // A rejected reminder change: the device's row goes, and the next pull brings the server's
    // (feature 6 rule 17).
    if (kind === "reminder") await db.reminders.delete(id);
  });
}

/** Removes tasks completed more than 30 days ago that have no waiting change (rule 6). */
export async function dropOldCompleted(now = Date.now()): Promise<number> {
  return db.transaction("rw", [db.tasks, db.outbox], async () => {
    const limit = now - deviceCompletedWindowMs;
    const old = await db.tasks
      .filter((task) => task.completedAt !== null && task.completedAt < limit)
      .primaryKeys();
    let removed = 0;
    for (const id of old) {
      if ((await db.outbox.where("rowKey").equals(`task:${id}`).count()) > 0) continue;
      await db.tasks.delete(id);
      removed++;
    }
    return removed;
  });
}

/**
 * Removes My Day entries dated before yesterday that have no waiting change (feature 5 rule 15).
 * Yesterday's stay, for the suggestions and for a device that has not yet passed midnight.
 */
export async function dropOldMyDay(today = todayIso()): Promise<number> {
  return db.transaction("rw", [db.myDay, db.outbox], async () => {
    const old = await db.myDay.where("date").below(addDays(today, -1)).primaryKeys();
    let removed = 0;
    for (const taskId of old) {
      if ((await db.outbox.where("rowKey").equals(`myDay:${taskId}`).count()) > 0) continue;
      await db.myDay.delete(taskId);
      removed++;
    }
    return removed;
  });
}

/**
 * Removes reminders that are deleted, or settled more than 30 days ago, and have no waiting change
 * (feature 6 rule 19).
 */
export async function dropOldReminders(now = Date.now()): Promise<number> {
  return db.transaction("rw", [db.reminders, db.outbox], async () => {
    const limit = now - deviceSettledReminderWindowMs;
    const old = await db.reminders
      .filter((row) => row.deletedAt !== null || (row.outcomeAt !== null && row.outcomeAt < limit))
      .primaryKeys();
    let removed = 0;
    for (const taskId of old) {
      if ((await db.outbox.where("rowKey").equals(`reminder:${taskId}`).count()) > 0) continue;
      await db.reminders.delete(taskId);
      removed++;
    }
    return removed;
  });
}
