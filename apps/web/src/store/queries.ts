import type { ListRow, MembershipRow, TaskRow, UserSettings } from "@muni/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { db, defaultSettings, getMeta } from "./db";

/**
 * Live reads of the device's copy for the screens (research R5). They never wait for the server
 * (FR-040), and update in every tab when the copy changes.
 */

export interface ListSummary {
  list: ListRow;
  incomplete: number;
}

const isOpen = (task: TaskRow) => task.completedAt === null && task.deletedAt === null;

/** The user's lists, oldest first, with their number of incomplete tasks (L-03, FR-005). */
export function useLists(): ListSummary[] | undefined {
  return useLiveQuery(async () => {
    const lists = (await db.lists.orderBy("createdAt").toArray()).filter(
      (list) => list.deletedAt === null,
    );
    const counts = new Map<string, number>();
    await db.tasks.each((task) => {
      if (isOpen(task)) counts.set(task.listId, (counts.get(task.listId) ?? 0) + 1);
    });
    return lists.map((list) => ({ list, incomplete: counts.get(list.id) ?? 0 }));
  }, []);
}

/** A list, `null` when it is not on the device (or deleted), `undefined` while reading. */
export function useList(listId: string | undefined): ListRow | null | undefined {
  return useLiveQuery(async () => {
    const list = listId ? await db.lists.get(listId) : undefined;
    return list && list.deletedAt === null ? list : null;
  }, [listId]);
}

export function useMembership(
  listId: string | undefined,
  userId: string | undefined,
): MembershipRow | null | undefined {
  return useLiveQuery(
    async () => (listId && userId ? ((await db.memberships.get([listId, userId])) ?? null) : null),
    [listId, userId],
  );
}

/** The list's incomplete tasks, in no particular order. */
export function useIncompleteTasks(listId: string | undefined): TaskRow[] | undefined {
  return useLiveQuery(
    async () => (listId ? db.tasks.where("listId").equals(listId).filter(isOpen).toArray() : []),
    [listId],
  );
}

/** A task, `null` when it is not on the device (or deleted), `undefined` while reading. */
export function useTask(taskId: string | undefined): TaskRow | null | undefined {
  return useLiveQuery(async () => {
    const task = taskId ? await db.tasks.get(taskId) : undefined;
    return task && task.deletedAt === null ? task : null;
  }, [taskId]);
}

export function useSettings(): UserSettings {
  return (
    useLiveQuery(async () => (await getMeta("settings")) ?? defaultSettings, []) ?? defaultSettings
  );
}
