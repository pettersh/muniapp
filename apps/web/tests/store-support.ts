import type { MeResponse, PullResponse, TaskRow } from "@muni/shared";
import { db, setMeta } from "../src/store/db";
import { claimLocalCopy } from "../src/store/owner";
import { kari } from "./support";

/** The device's copy, owned by Kari, as after a sign-in. */
export async function ownedBy(me: MeResponse = kari): Promise<void> {
  await claimLocalCopy(me);
}

export async function outbox() {
  return (await db.outbox.orderBy("seq").toArray()).map((entry) => entry.change);
}

export function emptyPage(overrides: Partial<PullResponse> = {}): PullResponse {
  return {
    lists: [],
    memberships: [],
    tasks: [],
    myDay: [],
    reminders: [],
    completedCounts: {},
    settings: { confirmDelete: true },
    people: [],
    version: 1,
    hasMore: false,
    ...overrides,
  };
}

export function serverTask(overrides: Partial<TaskRow> & { id: string; listId: string }): TaskRow {
  return {
    title: "Milk",
    dueDate: null,
    important: false,
    sortKey: "a0",
    completedAt: null,
    completedBy: null,
    createdBy: kari.id,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    ...overrides,
  };
}

export { setMeta };
