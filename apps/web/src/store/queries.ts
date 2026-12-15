import type {
  ListRow,
  MembershipRow,
  MyDayRow,
  Person,
  ReminderRow,
  TaskRow,
  UserSettings,
} from "@muni/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { useNow } from "../reminders/now";
import { addDays } from "../lists/dates";
import { plannedGroup, plannedGroups, type PlannedGroup } from "../lists/planned";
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

// Feature 5: My Day, the smart lists and the suggestions (contracts/local-store.md "Queries").
// Each reads the device's tasks once, and takes `today` from `useToday()`, so a new day re-runs it.

/** A task with its list, so a row can show the list's name (MD-03). */
export interface SmartTask {
  task: TaskRow;
  list: ListRow;
}

/** The lists on the device that are not deleted, by ID, in home page order. */
async function liveLists(): Promise<Map<string, ListRow>> {
  const lists = await db.lists.orderBy("createdAt").toArray();
  return new Map(lists.filter((list) => list.deletedAt === null).map((list) => [list.id, list]));
}

/** Tasks that are not deleted and whose list is on the device, with their list. */
async function smartTasks(lists: Map<string, ListRow>, keep: (task: TaskRow) => boolean) {
  const found: SmartTask[] = [];
  await db.tasks.each((task) => {
    const list = lists.get(task.listId);
    if (list && task.deletedAt === null && keep(task)) found.push({ task, list });
  });
  return found;
}

/** Today's entries that are not deleted, by task ID. */
async function todaysEntries(today: string): Promise<Map<string, MyDayRow>> {
  const rows = await db.myDay.where("date").equals(today).toArray();
  return new Map(rows.filter((row) => row.deletedAt === null).map((row) => [row.taskId, row]));
}

/**
 * The IDs of the tasks in today's My Day. Read once per page and passed to the rows, for the sun
 * mark and the menu, never one query per row (research R6).
 */
export function useMyDayTaskIds(today: string): Set<string> | undefined {
  return useLiveQuery(async () => new Set((await todaysEntries(today)).keys()), [today]);
}

export interface MyDayTasks {
  /** Open tasks, the most recently added first (FR-008). */
  open: SmartTask[];
  /** Completed tasks, the most recently completed first (FR-009). */
  completed: SmartTask[];
}

/** Today's My Day: entries dated today, whose task and list are on the device (data-model.md). */
export function useMyDay(today: string): MyDayTasks | undefined {
  return useLiveQuery(async () => {
    const entries = await todaysEntries(today);
    const lists = await liveLists();
    const tasks = await smartTasks(lists, (task) => entries.has(task.id));
    const addedAt = (t: SmartTask) => entries.get(t.task.id)!.addedAt;
    return {
      open: tasks
        .filter((t) => t.task.completedAt === null)
        .sort((a, b) => addedAt(b) - addedAt(a) || a.task.id.localeCompare(b.task.id)),
      completed: tasks
        .filter((t) => t.task.completedAt !== null)
        .sort(
          (a, b) => b.task.completedAt! - a.task.completedAt! || a.task.id.localeCompare(b.task.id),
        ),
    };
  }, [today]);
}

/** In order of a list's own manual order: `sortKey`, then ID (feature 3 research R7). */
const bySortKey = (a: TaskRow, b: TaskRow) =>
  a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id.localeCompare(b.id);

/**
 * Every open important task in the user's lists, in the lists' home page order, then each list's
 * own order, so a task keeps its neighbours (research R7).
 */
export function useImportantTasks(): SmartTask[] | undefined {
  return useLiveQuery(async () => {
    const lists = await liveLists();
    const order = new Map([...lists.keys()].map((id, index) => [id, index]));
    const tasks = await smartTasks(lists, (task) => task.completedAt === null && task.important);
    return tasks.sort(
      (a, b) => order.get(a.list.id)! - order.get(b.list.id)! || bySortKey(a.task, b.task),
    );
  }, []);
}

/** By due date, then by title in the user's language. */
function byDueThenTitle(language: string) {
  const collator = new Intl.Collator(language);
  return (a: SmartTask, b: SmartTask) =>
    (a.task.dueDate ?? "").localeCompare(b.task.dueDate ?? "") ||
    collator.compare(a.task.title, b.task.title) ||
    a.task.id.localeCompare(b.task.id);
}

export interface PlannedSection {
  group: PlannedGroup;
  tasks: SmartTask[];
}

/** Every open task with a due date, in Planned's groups; empty groups are left out (FR-033). */
export function usePlannedTasks(today: string, language: string): PlannedSection[] | undefined {
  return useLiveQuery(async () => {
    const lists = await liveLists();
    const tasks = await smartTasks(
      lists,
      (task) => task.completedAt === null && task.dueDate !== null,
    );
    tasks.sort(byDueThenTitle(language));
    return plannedGroups
      .map((group) => ({
        group,
        tasks: tasks.filter((t) => plannedGroup(t.task.dueDate!, today) === group),
      }))
      .filter((section) => section.tasks.length > 0);
  }, [today, language]);
}

export interface SmartListCounts {
  myDay: number;
  important: number;
  planned: number;
}

/** The number of open tasks in My Day, Important and Planned, for the home page (FR-006, FR-031). */
export function useSmartListCounts(today: string): SmartListCounts | undefined {
  return useLiveQuery(async () => {
    const entries = await todaysEntries(today);
    const lists = await liveLists();
    const open = await smartTasks(lists, (task) => task.completedAt === null);
    return {
      myDay: open.filter((t) => entries.has(t.task.id)).length,
      important: open.filter((t) => t.task.important).length,
      planned: open.filter((t) => t.task.dueDate !== null).length,
    };
  }, [today]);
}

export const suggestionSections = ["fromYesterday", "due", "recent"] as const;
export type SuggestionSection = (typeof suggestionSections)[number];

export interface Suggestions {
  section: SuggestionSection;
  tasks: SmartTask[];
}

/** "Recently added" covers this many days, and shows at most this many tasks (FR-043). */
export const recentDays = 7;
export const recentLimit = 20;

/**
 * Tasks to suggest for today's My Day (feature 5 data-model.md "Suggestions", research R11): open
 * tasks in the user's lists that are not in today's My Day, each in the first section it fits.
 * Worked out on the device, never stored (FR-048).
 */
export function useSuggestions(today: string, language: string): Suggestions[] | undefined {
  return useLiveQuery(async () => {
    const yesterday = addDays(today, -1);
    const rows = await db.myDay.where("date").anyOf(today, yesterday).toArray();
    const active = rows.filter((row) => row.deletedAt === null);
    const inToday = new Set(active.filter((r) => r.date === today).map((r) => r.taskId));
    const fromYesterday = new Map(
      active.filter((r) => r.date === yesterday).map((r) => [r.taskId, r]),
    );
    const lists = await liveLists();
    const open = await smartTasks(
      lists,
      (task) => task.completedAt === null && !inToday.has(task.id),
    );
    const since = Date.now() - recentDays * 24 * 60 * 60 * 1000;
    const taken = new Set<string>();
    const take = (keep: (t: SmartTask) => boolean) =>
      open.filter((t) => !taken.has(t.task.id) && keep(t));
    const mark = (tasks: SmartTask[]) => {
      for (const t of tasks) taken.add(t.task.id);
      return tasks;
    };

    const sections: Suggestions[] = [
      {
        section: "fromYesterday",
        tasks: mark(
          take((t) => fromYesterday.has(t.task.id)).sort(
            (a, b) => fromYesterday.get(b.task.id)!.addedAt - fromYesterday.get(a.task.id)!.addedAt,
          ),
        ),
      },
      {
        section: "due",
        tasks: mark(
          take((t) => t.task.dueDate !== null && t.task.dueDate <= today).sort(
            byDueThenTitle(language),
          ),
        ),
      },
      {
        section: "recent",
        tasks: mark(
          take((t) => t.task.createdAt >= since)
            .sort(
              (a, b) => b.task.createdAt - a.task.createdAt || a.task.id.localeCompare(b.task.id),
            )
            .slice(0, recentLimit),
        ),
      },
    ];
    return sections.filter((s) => s.tasks.length > 0);
  }, [today, language]);
}

// Reminders (feature 6 contracts/local-store.md "Queries")

export interface TaskReminder {
  row: ReminderRow | undefined;
  /** A `reminder.set` for the task is waiting in the outbox. */
  waiting: boolean;
}

/** The task's reminder for the user, for the task page. */
export function useReminder(taskId: string | undefined): TaskReminder | undefined {
  return useLiveQuery(async () => {
    if (!taskId) return { row: undefined, waiting: false };
    const row = await db.reminders.get(taskId);
    const entries = await db.outbox.where("rowKey").equals(`reminder:${taskId}`).toArray();
    return { row, waiting: entries.some((entry) => entry.change.type === "reminder.set") };
  }, [taskId]);
}

/**
 * The user's pending reminders whose task is on the device, from task ID to time: read once per
 * page and passed to the rows, never one query per row (research R14).
 */
export function useReminderTimes(): Map<string, number> {
  const now = useNow();
  const open = useLiveQuery(async () => {
    const rows = await db.reminders
      .filter((row) => row.deletedAt === null && row.outcome === null)
      .toArray();
    const tasks = await db.tasks.bulkGet(rows.map((row) => row.taskId));
    return rows.filter((_, i) => tasks[i] && tasks[i].deletedAt === null);
  }, []);
  return useMemo(
    () =>
      new Map(
        (open ?? []).filter((row) => row.remindAt > now).map((row) => [row.taskId, row.remindAt]),
      ),
    [open, now],
  );
}

/** The last `GET /api/push`, kept for offline (feature 6 data-model.md). */
export function usePushStatus() {
  return useLiveQuery(async () => (await getMeta("push")) ?? null, []);
}

/** Whether the user turned notifications on on this device. */
export function useNotificationsMeta(): "on" | "off" | undefined {
  return useLiveQuery(async () => (await getMeta("notifications")) ?? "off", []);
}
