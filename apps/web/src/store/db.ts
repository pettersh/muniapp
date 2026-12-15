import type {
  ListRow,
  MeResponse,
  MembershipRow,
  MyDayRow,
  Person,
  PushStatus,
  ReminderRow,
  SyncChange,
  TaskRow,
  UserSettings,
} from "@muni/shared";
import Dexie, { type EntityTable, type Table } from "dexie";

/**
 * The device's copy of the user's lists and tasks, and the outbox of waiting changes
 * (contracts/local-store.md, research R5). Rows have the same fields as the pull.
 */

/** A waiting change (contracts/local-store.md "Database"). */
export interface OutboxEntry {
  /** The order in which changes were made, and are sent. */
  seq?: number;
  change: SyncChange;
  /** `list:<id>`, `task:<id>`, `myDay:<taskId>`, `reminder:<taskId>` or `settings`: which row the change belongs to. */
  rowKey: string;
  createdAt: number;
  /** Set when the change has been sent at least once; it may have been applied. */
  sentAt?: number;
}

/** The values in `meta`, by key. */
export interface MetaValues {
  /** The user the copy belongs to (rule 7). */
  userId: string;
  /** The last `GET /api/me`, so the app can start offline. */
  me: MeResponse;
  /** The pull cursor. Absent until the first pull has been stored. */
  version: number;
  /** For each list, the completed tasks on the server as of the last sync. */
  completedCounts: Record<string, number>;
  settings: UserSettings;
  lastSyncedAt: number;
  /** The version in the last live event, for logging and tests only (feature 4 data-model.md). */
  liveVersion: number;
  /**
   * Whether the user turned notifications on on this device (feature 6 data-model.md). Absent means
   * off. Deleted with the copy when another user signs in (rule 7).
   */
  notifications: "on" | "off";
  /** The last `GET /api/push`, so the task page can tell offline whether another device has it on. */
  push: PushStatus & { at: number };
}

export type MetaKey = keyof MetaValues;

export interface MetaEntry<K extends MetaKey = MetaKey> {
  key: K;
  value: MetaValues[K];
}

export class MuniDatabase extends Dexie {
  lists!: EntityTable<ListRow, "id">;
  memberships!: Table<MembershipRow, [string, string]>;
  tasks!: EntityTable<TaskRow, "id">;
  outbox!: EntityTable<OutboxEntry, "seq">;
  meta!: Table<MetaEntry, MetaKey>;
  /** The people in the user's lists, replaced in full on each pull (feature 4 rule 9). */
  people!: EntityTable<Person, "id">;
  /** The user's own My Day entries, keyed by task (feature 5 data-model.md). */
  myDay!: EntityTable<MyDayRow, "taskId">;
  /** The user's own reminders, keyed by task (feature 6 data-model.md). */
  reminders!: EntityTable<ReminderRow, "taskId">;

  constructor() {
    super("muni");
    // Version 1 never changes: a new layout is a new version with its upgrade function.
    this.version(1).stores({
      lists: "id, createdAt",
      memberships: "[listId+userId], listId",
      tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
      outbox: "++seq, rowKey",
      meta: "key",
    });
    // Feature 4 (contracts/local-store.md): adds `people`; the next pull fills it.
    this.version(2).stores({
      lists: "id, createdAt",
      memberships: "[listId+userId], listId",
      tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
      outbox: "++seq, rowKey",
      meta: "key",
      people: "id",
    });
    // Feature 5 (data-model.md "Device: Dexie version 3"): adds `myDay`; the next pull fills it.
    this.version(3).stores({
      lists: "id, createdAt",
      memberships: "[listId+userId], listId",
      tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
      outbox: "++seq, rowKey",
      meta: "key",
      people: "id",
      myDay: "taskId, date",
    });
    // Feature 6 (data-model.md "Device: Dexie version 4"): adds `reminders`; the next pull fills it.
    this.version(4).stores({
      lists: "id, createdAt",
      memberships: "[listId+userId], listId",
      tasks: "id, listId, [listId+completedAt], [listId+deletedAt]",
      outbox: "++seq, rowKey",
      meta: "key",
      people: "id",
      myDay: "taskId, date",
      reminders: "taskId",
    });
  }
}

/** The one database of the app. Deleted and opened again on sign-out or another user (rule 7). */
export const db = new MuniDatabase();

/** Every table, for transactions that write a row and its outbox entry together (rule 1). */
export const allTables = () => [
  db.lists,
  db.memberships,
  db.tasks,
  db.outbox,
  db.meta,
  db.people,
  db.myDay,
  db.reminders,
];

export async function getMeta<K extends MetaKey>(key: K): Promise<MetaValues[K] | undefined> {
  const entry = await db.meta.get(key);
  return entry?.value as MetaValues[K] | undefined;
}

export async function setMeta<K extends MetaKey>(key: K, value: MetaValues[K]): Promise<void> {
  await db.meta.put({ key, value } as MetaEntry);
}

/** Deletes the database and opens an empty one. */
export async function resetDatabase(): Promise<void> {
  await db.delete();
  await db.open();
}

export const defaultSettings: UserSettings = { confirmDelete: true };
