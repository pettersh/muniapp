import type {
  ChangeOf,
  ChangeOutcome,
  CurrentRow,
  RejectionReason,
  SyncChange,
} from "@muni/shared";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { membershipLookup } from "../access/membership.js";
import { decide, type Action, type Actor, type ListAction } from "../access/policy.js";
import {
  list,
  membership,
  syncCounter,
  task,
  user,
  type ListRecord,
  type TaskRecord,
} from "../db/schema.js";
import { toListRow, toMembershipRow, toTaskRow, type Tx } from "./rows.js";

/**
 * One handler per change type (data-model.md "Rules for changes", research R6). Each runs inside
 * the transaction the push opens for the change, through the write gate. Every row a change writes
 * gets a new `version` from the sync counter and the server's time in `updated_at`.
 *
 * Access goes through `decide()` with the membership lookup, as for every route (ADR-009). A task
 * change is checked against the task's list in the database, never a list ID sent by the app.
 */

export type SignedInActor = NonNullable<Actor>;

interface ApplyContext {
  tx: Tx;
  actor: SignedInActor;
  now: number;
  /** The version for the rows this change writes. Taken from the counter the first time. */
  version(): number;
}

const applied: ChangeOutcome = { outcome: "applied" };

function rejected(reason: RejectionReason, current?: CurrentRow): ChangeOutcome {
  return current ? { outcome: "rejected", reason, current } : { outcome: "rejected", reason };
}

/** Which access action each change type needs (contracts/sync-api.md "Change types"). */
export const actionFor: Record<SyncChange["type"], Action> = {
  "list.create": "list.create",
  "list.update": "list.update",
  "list.delete": "list.delete",
  "list.setTaskSort": "list.view",
  "task.create": "task.create",
  "task.update": "task.update",
  "task.setCompleted": "task.complete",
  "task.delete": "task.delete",
  "task.restore": "task.delete",
  "settings.update": "profile.update",
};

/** Applies one change. The caller runs it in a transaction and records the outcome. */
export function applyChange(
  tx: Tx,
  actor: SignedInActor,
  change: SyncChange,
  now: number,
): ChangeOutcome {
  let version: number | undefined;
  const ctx: ApplyContext = {
    tx,
    actor,
    now,
    version: () => (version ??= nextVersion(tx)),
  };
  switch (change.type) {
    case "list.create":
      return createList(ctx, change);
    case "list.update":
      return withList(ctx, change.listId, "list.update", () => {
        update(ctx, list, { name: change.name }, eq(list.id, change.listId));
        return applied;
      });
    case "list.delete":
      return withList(ctx, change.listId, "list.delete", () => {
        update(ctx, list, { deletedAt: ctx.now }, eq(list.id, change.listId));
        return applied;
      });
    case "list.setTaskSort":
      return withList(ctx, change.listId, "list.view", () => {
        update(
          ctx,
          membership,
          { taskSort: change.taskSort },
          and(eq(membership.listId, change.listId), eq(membership.userId, actor.userId)),
        );
        return applied;
      });
    case "task.create":
      return createTask(ctx, change);
    case "task.update":
      return withTask(ctx, change.taskId, "task.update", () => {
        const fields: Partial<TaskRecord> = {};
        if (change.title !== undefined) fields.title = change.title;
        if (change.dueDate !== undefined) fields.dueDate = change.dueDate;
        if (change.important !== undefined) fields.important = change.important;
        if (change.sortKey !== undefined) fields.sortKey = change.sortKey;
        update(ctx, task, fields, eq(task.id, change.taskId));
        return applied;
      });
    case "task.setCompleted":
      return withTask(ctx, change.taskId, "task.complete", () => {
        const fields = change.completed
          ? {
              // The device's time, moved back to the server's when it is in the future.
              completedAt: Math.min(change.completedAt ?? ctx.now, ctx.now),
              completedBy: actor.userId,
            }
          : { completedAt: null, completedBy: null };
        update(ctx, task, fields, eq(task.id, change.taskId));
        return applied;
      });
    case "task.delete":
      return withTask(ctx, change.taskId, "task.delete", () => {
        update(ctx, task, { deletedAt: ctx.now }, eq(task.id, change.taskId));
        return applied;
      });
    case "task.restore":
      return withTask(
        ctx,
        change.taskId,
        "task.delete",
        () => {
          update(ctx, task, { deletedAt: null }, eq(task.id, change.taskId));
          return applied;
        },
        { allowDeleted: true },
      );
    case "settings.update": {
      if (!decide(actor, "profile.update").allow) return rejected("forbidden");
      tx.update(user)
        .set({ confirmDelete: change.confirmDelete, updatedAt: new Date(now) })
        .where(eq(user.id, actor.userId))
        .run();
      return applied;
    }
  }
}

/** Raises the sync counter by one and returns the new value (research R2). */
function nextVersion(tx: Tx): number {
  const row = tx
    .update(syncCounter)
    .set({ value: sql`${syncCounter.value} + 1` })
    .where(eq(syncCounter.id, 1))
    .returning({ value: syncCounter.value })
    .get();
  if (!row) throw new Error("The sync counter is missing");
  return row.value;
}

type SyncedTable = typeof list | typeof membership | typeof task;

/** Sets `fields` on the rows `where` selects, with a new version and the server's time. */
function update<T extends SyncedTable>(
  ctx: ApplyContext,
  table: T,
  fields: Partial<T["$inferInsert"]>,
  where: SQL | undefined,
): void {
  const values = { ...fields, updatedAt: ctx.now, version: ctx.version() };
  // Drizzle cannot type `set` for a union of tables; each caller passes its own table's fields.
  ctx.tx
    .update(table)
    .set(values as never)
    .where(where)
    .run();
}

function readList(tx: Tx, listId: string): ListRecord | undefined {
  return tx.select().from(list).where(eq(list.id, listId)).get();
}

function readTask(tx: Tx, taskId: string): TaskRecord | undefined {
  return tx.select().from(task).where(eq(task.id, taskId)).get();
}

/** Whether the actor has a membership of the list that is not deleted, whatever its role. */
function isMember(tx: Tx, userId: string, listId: string): boolean {
  return (
    tx
      .select({ listId: membership.listId })
      .from(membership)
      .where(
        and(
          eq(membership.listId, listId),
          eq(membership.userId, userId),
          isNull(membership.deletedAt),
        ),
      )
      .get() !== undefined
  );
}

/**
 * Checks a change to a list: the list must exist, the actor must be a member, the list must not be
 * deleted, and the role table must allow the action. A member gets the list as it is now with a
 * rejection; a non-member gets nothing.
 */
function withList(
  ctx: ApplyContext,
  listId: string,
  action: ListAction,
  apply: (record: ListRecord) => ChangeOutcome,
): ChangeOutcome {
  const record = readList(ctx.tx, listId);
  if (!record) return rejected("not_found");
  if (!isMember(ctx.tx, ctx.actor.userId, listId)) return rejected("forbidden");
  const current: CurrentRow = { kind: "list", row: toListRow(record) };
  if (record.deletedAt !== null) return rejected("list_deleted", current);
  const decision = decide(ctx.actor, action, {
    listId,
    lookup: membershipLookup(ctx.tx),
  });
  if (!decision.allow) return rejected("forbidden", current);
  return apply(record);
}

/** Checks a change to a task against the task's own list, then the task. */
function withTask(
  ctx: ApplyContext,
  taskId: string,
  action: ListAction,
  apply: (record: TaskRecord) => ChangeOutcome,
  options: { allowDeleted?: boolean } = {},
): ChangeOutcome {
  const record = readTask(ctx.tx, taskId);
  if (!record) return rejected("not_found");
  return withList(ctx, record.listId, action, () => {
    if (record.deletedAt !== null && !options.allowDeleted) {
      return rejected("task_deleted", { kind: "task", row: toTaskRow(record) });
    }
    return apply(record);
  });
}

function createList(ctx: ApplyContext, change: ChangeOf<"list.create">): ChangeOutcome {
  const { tx, actor, now } = ctx;
  if (!decide(actor, "list.create").allow) return rejected("forbidden");
  const existing = readList(tx, change.listId);
  if (existing) {
    // Sent again after its record was removed: the same user's list is already there.
    const owner = tx
      .select({ userId: membership.userId })
      .from(membership)
      .where(and(eq(membership.listId, change.listId), eq(membership.role, "owner")))
      .get();
    return owner?.userId === actor.userId ? applied : rejected("invalid");
  }
  const version = ctx.version();
  tx.insert(list)
    .values({
      id: change.listId,
      name: change.name,
      color: change.color,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      version,
    })
    .run();
  tx.insert(membership)
    .values({
      listId: change.listId,
      userId: actor.userId,
      role: "owner",
      taskSort: "manual",
      addedAt: now,
      updatedAt: now,
      deletedAt: null,
      version,
    })
    .run();
  return applied;
}

function createTask(ctx: ApplyContext, change: ChangeOf<"task.create">): ChangeOutcome {
  const { tx, actor, now } = ctx;
  return withList(ctx, change.listId, "task.create", () => {
    const existing = readTask(tx, change.taskId);
    if (existing) {
      const same = existing.createdBy === actor.userId && existing.listId === change.listId;
      return same ? applied : rejected("invalid");
    }
    tx.insert(task)
      .values({
        id: change.taskId,
        listId: change.listId,
        title: change.title,
        dueDate: change.dueDate,
        important: change.important,
        sortKey: change.sortKey,
        completedAt: null,
        completedBy: null,
        createdBy: actor.userId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        version: ctx.version(),
      })
      .run();
    return applied;
  });
}

/**
 * The row a stored rejection is about, as it is now, for a change sent again (FR-030). Only rows
 * the actor may see are returned.
 */
export function currentRowFor(
  tx: Tx,
  actor: SignedInActor,
  change: SyncChange,
): CurrentRow | undefined {
  if (change.type === "settings.update") return undefined;
  if ("taskId" in change) {
    const record = readTask(tx, change.taskId);
    if (!record || !isMember(tx, actor.userId, record.listId)) return undefined;
    const listRecord = readList(tx, record.listId);
    if (listRecord?.deletedAt != null) return { kind: "list", row: toListRow(listRecord) };
    return { kind: "task", row: toTaskRow(record) };
  }
  const record = readList(tx, change.listId);
  if (!record || !isMember(tx, actor.userId, change.listId)) return undefined;
  if (change.type === "list.setTaskSort" && record.deletedAt === null) {
    const own = tx
      .select()
      .from(membership)
      .where(and(eq(membership.listId, change.listId), eq(membership.userId, actor.userId)))
      .get();
    if (own) return { kind: "membership", row: toMembershipRow(own) };
  }
  return { kind: "list", row: toListRow(record) };
}
