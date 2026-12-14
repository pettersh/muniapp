import { randomUUID } from "node:crypto";
import type { Db } from "../../src/db/client.js";
import * as schema from "../../src/db/schema.js";

/** Rows made directly in the database, for tests of the access layer and the sync service. */

let versionCounter = 1_000_000;

export function addUser(db: Db, id = randomUUID()): string {
  db.insert(schema.user)
    .values({
      id,
      name: `User ${id.slice(0, 4)}`,
      email: `${id}@example.com`,
      registeredVia: "test",
    })
    .run();
  return id;
}

export function addList(
  db: Db,
  options: { id?: string; owner: string; name?: string; deletedAt?: number | null },
): string {
  const id = options.id ?? randomUUID();
  const version = ++versionCounter;
  db.insert(schema.list)
    .values({
      id,
      name: options.name ?? "A list",
      color: "blue",
      createdAt: 1,
      updatedAt: 1,
      deletedAt: options.deletedAt ?? null,
      version,
    })
    .run();
  addMember(db, { listId: id, userId: options.owner, role: "owner" });
  return id;
}

export function addMember(
  db: Db,
  options: {
    listId: string;
    userId: string;
    role: "owner" | "editor";
    deletedAt?: number | null;
    addedAt?: number;
  },
): void {
  db.insert(schema.membership)
    .values({
      listId: options.listId,
      userId: options.userId,
      role: options.role,
      addedAt: options.addedAt ?? 1,
      updatedAt: 1,
      deletedAt: options.deletedAt ?? null,
      version: ++versionCounter,
    })
    .run();
}

export function addTask(
  db: Db,
  options: {
    id?: string;
    listId: string;
    createdBy: string;
    title?: string;
    completedAt?: number | null;
    deletedAt?: number | null;
    sortKey?: string;
  },
): string {
  const id = options.id ?? randomUUID();
  db.insert(schema.task)
    .values({
      id,
      listId: options.listId,
      title: options.title ?? "A task",
      sortKey: options.sortKey ?? "a0",
      completedAt: options.completedAt ?? null,
      completedBy: options.completedAt ? options.createdBy : null,
      createdBy: options.createdBy,
      createdAt: 1,
      updatedAt: 1,
      deletedAt: options.deletedAt ?? null,
      version: ++versionCounter,
    })
    .run();
  return id;
}
