import type {
  ListColor,
  ListRow,
  MeResponse,
  MembershipRow,
  PullResponse,
  SyncChange,
  TaskRow,
  TaskSort,
} from "@muni/shared";
import { db } from "../src/store/db";
import { claimLocalCopy } from "../src/store/owner";
import { emptyPage, serverTask } from "./store-support";
import { json, kari, mockApi, type Call } from "./support";

type Handler = Parameters<typeof mockApi>[0][string];

/**
 * A server that knows Kari, has nothing new to pull, and accepts every change. `extra` adds or
 * replaces routes. Returns the calls, and `pushed()` gives every change sent so far.
 */
export function listsApi(extra: Record<string, Handler> = {}, me: MeResponse = kari) {
  const calls = mockApi({
    "GET /api/me": json(me),
    "GET /api/sync/pull": () => Response.json(emptyPage()),
    "POST /api/sync/push": (call) => {
      const { changes } = call.body as { changes: SyncChange[] };
      return Response.json({
        results: changes.map((change) => ({ id: change.id, outcome: "applied" })),
      });
    },
    ...extra,
  });
  return {
    calls,
    pushed: () =>
      calls
        .filter((call: Call) => call.path === "/api/sync/push")
        .flatMap((call) => (call.body as { changes: SyncChange[] }).changes),
  };
}

let counter = 0;
/** A fresh UUID that sorts in the order it was made. */
export function testId(): string {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, "0")}`;
}

export interface SeedList {
  name: string;
  color?: ListColor;
  createdAt?: number;
  taskSort?: TaskSort;
  tasks?: Array<Partial<TaskRow> & { title: string }>;
}

export interface Seeded {
  list: ListRow;
  tasks: TaskRow[];
}

/**
 * Puts lists and their tasks on the device, owned by Kari, as after a pull. Typed so that the first
 * list can be read without a check; with no lists the result is empty.
 */
export async function seed(
  lists: SeedList[],
  me: MeResponse = kari,
): Promise<[Seeded, ...Seeded[]]> {
  await claimLocalCopy(me);
  const made: Seeded[] = [];
  let created = 1_000;
  for (const entry of lists) {
    created += 1;
    const list: ListRow = {
      id: testId(),
      name: entry.name,
      color: entry.color ?? "blue",
      createdAt: entry.createdAt ?? created,
      updatedAt: created,
      deletedAt: null,
    };
    const membership: MembershipRow = {
      listId: list.id,
      userId: me.id,
      role: "owner",
      taskSort: entry.taskSort ?? "manual",
      addedAt: created,
      updatedAt: created,
      deletedAt: null,
      removedBy: null,
    };
    const tasks = (entry.tasks ?? []).map((task, index) =>
      serverTask({
        sortKey: `a${index}`,
        ...task,
        id: task.id ?? testId(),
        listId: list.id,
      }),
    );
    await db.transaction("rw", [db.lists, db.memberships, db.tasks], async () => {
      await db.lists.put(list);
      await db.memberships.put(membership);
      await db.tasks.bulkPut(tasks);
    });
    made.push({ list, tasks });
  }
  return made as [Seeded, ...Seeded[]];
}

/** Another member of a list on the device, with their name in `people` (feature 4). */
export async function addMember(
  listId: string,
  person: { id: string; name: string; deleted?: boolean },
  role: "owner" | "editor" = "editor",
): Promise<void> {
  await db.memberships.put({
    listId,
    userId: person.id,
    role,
    taskSort: "manual",
    addedAt: 2_000,
    updatedAt: 2_000,
    deletedAt: null,
    removedBy: null,
  });
  await db.people.put({ id: person.id, name: person.name, deleted: person.deleted ?? false });
}

/** A pull that keeps `people` as given, since each pull replaces them in full. */
export const pullWithPeople =
  (people: Array<{ id: string; name: string; deleted?: boolean }>) => () =>
    Response.json(
      emptyPage({
        people: people.map((p) => ({ id: p.id, name: p.name, deleted: p.deleted ?? false })),
      }),
    );

export const ola = { id: "6f1c0000-0000-4000-8000-000000000002", name: "Ola Hansen" };

export { emptyPage, type PullResponse };
