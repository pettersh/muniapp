import type { ListRow, MembershipRow, TaskRow } from "@muni/shared";
import type { Db } from "../db/client.js";
import type { ListRecord, MembershipRecord, TaskRecord } from "../db/schema.js";

/** The database or a transaction on it: both can read and write. */
export type Tx = Pick<Db, "select" | "insert" | "update" | "delete">;

/** Rows as the sync endpoints send them (contracts/sync-api.md): without `version`. */

export function toListRow(record: ListRecord): ListRow {
  return {
    id: record.id,
    name: record.name,
    color: record.color,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    deletedAt: record.deletedAt,
  };
}

export function toMembershipRow(record: MembershipRecord): MembershipRow {
  return {
    listId: record.listId,
    userId: record.userId,
    role: record.role,
    taskSort: record.taskSort,
    addedAt: record.addedAt,
    updatedAt: record.updatedAt,
    deletedAt: record.deletedAt,
    removedBy: record.removedBy,
  };
}

export function toTaskRow(record: TaskRecord): TaskRow {
  return {
    id: record.id,
    listId: record.listId,
    title: record.title,
    dueDate: record.dueDate,
    important: record.important,
    sortKey: record.sortKey,
    completedAt: record.completedAt,
    completedBy: record.completedBy,
    createdBy: record.createdBy,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    deletedAt: record.deletedAt,
  };
}
