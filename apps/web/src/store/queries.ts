import type { ListRow, MembershipRow, Person, TaskRow, UserSettings } from "@muni/shared";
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

/**
 * A person from the last pull, `null` when the device does not know them, `undefined` while reading
 * (feature 4 rule 9).
 */
export function usePerson(id: string | null | undefined): Person | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.people.get(id)) ?? null) : null), [id]);
}

/** The list's active members, owner first, then by when they joined. */
export function useMembers(listId: string | undefined): MembershipRow[] | undefined {
  return useLiveQuery(async () => {
    if (!listId) return [];
    const rows = await db.memberships.where("listId").equals(listId).toArray();
    return rows
      .filter((row) => row.deletedAt === null)
      .sort(
        (a, b) =>
          (a.role === "owner" ? 0 : 1) - (b.role === "owner" ? 0 : 1) ||
          a.addedAt - b.addedAt ||
          a.userId.localeCompare(b.userId),
      );
  }, [listId]);
}

/** The number of active members of each list, for the "Shared" mark on the home page. */
export function useMemberCounts(): Map<string, number> | undefined {
  return useLiveQuery(async () => {
    const counts = new Map<string, number>();
    await db.memberships.each((row) => {
      if (row.deletedAt === null) counts.set(row.listId, (counts.get(row.listId) ?? 0) + 1);
    });
    return counts;
  }, []);
}
