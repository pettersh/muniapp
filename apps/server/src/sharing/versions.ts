import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  list,
  membership,
  myDayItem,
  reminder,
  syncCounter,
  task,
  type MembershipRecord,
} from "../db/schema.js";
import type { Tx } from "../sync/rows.js";

/** Raises the sync counter by one and returns the new value (feature 3 research R2). */
export function nextVersion(tx: Tx): number {
  const row = tx
    .update(syncCounter)
    .set({ value: sql`${syncCounter.value} + 1` })
    .where(eq(syncCounter.id, 1))
    .returning({ value: syncCounter.value })
    .get();
  if (!row) throw new Error("The sync counter is missing");
  return row.value;
}

/** The current value of the sync counter, without raising it. */
export function currentVersion(tx: Pick<Tx, "select">): number {
  return tx.select().from(syncCounter).where(eq(syncCounter.id, 1)).get()?.value ?? 0;
}

type MembershipFields = Partial<
  Pick<MembershipRecord, "role" | "deletedAt" | "removedBy" | "addedAt" | "taskSort">
>;

/**
 * Writes synced rows outside push (accepting, removing, leaving, transferring, deleting an
 * account), inside the caller's transaction. Every row one writer touches gets the same new version,
 * taken from the counter the first time, and the server's time in `updated_at`, so the pull sends
 * them together (feature 3 R2).
 */
export class VersionedWrites {
  private taken: number | undefined;

  constructor(
    private readonly tx: Tx,
    readonly now: number,
  ) {}

  /** The version for this writer's rows. Raises the counter the first time. */
  version(): number {
    return (this.taken ??= nextVersion(this.tx));
  }

  /** Whether any row was written, so the caller knows whether to notify the live hub. */
  get wrote(): boolean {
    return this.taken !== undefined;
  }

  membership(listId: string, userId: string, fields: MembershipFields): void {
    this.tx
      .update(membership)
      .set({ ...fields, updatedAt: this.now, version: this.version() })
      .where(and(eq(membership.listId, listId), eq(membership.userId, userId)))
      .run();
  }

  /** Inserts a membership, or revives an ended one with the same key. */
  upsertMembership(row: { listId: string; userId: string; role: "owner" | "editor" }): void {
    const version = this.version();
    this.tx
      .insert(membership)
      .values({
        ...row,
        taskSort: "manual",
        addedAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
        removedBy: null,
        version,
        joinedVersion: version,
      })
      .onConflictDoUpdate({
        target: [membership.listId, membership.userId],
        set: {
          role: row.role,
          addedAt: this.now,
          updatedAt: this.now,
          deletedAt: null,
          removedBy: null,
          version,
          joinedVersion: version,
        },
      })
      .run();
  }

  list(listId: string, fields: { deletedAt?: number | null; name?: string }): void {
    this.tx
      .update(list)
      .set({ ...fields, updatedAt: this.now, version: this.version() })
      .where(eq(list.id, listId))
      .run();
  }

  /**
   * Deletes a list nobody is left in, and blanks its text: the list's `name` and each task's
   * `title` become `''`, and the tasks get `deleted_at`. The rows stay (ADR-011), so devices still
   * learn of the deletion, but the user's own words are gone from the database and from every
   * later copy (feature 8 US10, FR-031, AC-05).
   */
  deleteListForGood(listId: string): void {
    const version = this.version();
    this.tx
      .update(list)
      .set({ name: "", deletedAt: this.now, updatedAt: this.now, version })
      .where(eq(list.id, listId))
      .run();
    this.tx
      .update(task)
      .set({
        title: "",
        deletedAt: sql`coalesce(${task.deletedAt}, ${this.now})`,
        updatedAt: this.now,
        version,
      })
      .where(eq(task.listId, listId))
      .run();
  }

  /**
   * Marks the user's My Day entries for the list's tasks deleted, when their membership ends
   * (feature 5 research R5, FR-021). Takes a version only when there is an entry to end.
   */
  endMyDay(userId: string, listId: string): void {
    const tasks = this.tx.select({ id: task.id }).from(task).where(eq(task.listId, listId));
    this.endMyDayWhere(and(eq(myDayItem.userId, userId), inArray(myDayItem.taskId, tasks)));
  }

  /** Marks every remaining My Day entry of the user deleted, when the account is deleted (FR-027). */
  endAllMyDay(userId: string): void {
    this.endMyDayWhere(eq(myDayItem.userId, userId));
  }

  private endMyDayWhere(where: ReturnType<typeof and>): void {
    const active = and(where, isNull(myDayItem.deletedAt));
    const any = this.tx.select({ taskId: myDayItem.taskId }).from(myDayItem).where(active).get();
    if (!any) return;
    this.tx
      .update(myDayItem)
      .set({ deletedAt: this.now, updatedAt: this.now, version: this.version() })
      .where(active)
      .run();
  }

  /**
   * Marks the user's reminders on the list's tasks deleted, when their membership ends (feature 6
   * research R5). They do not come back if the user joins again. Takes a version only when there
   * is a reminder to end.
   */
  endReminders(userId: string, listId: string): void {
    const tasks = this.tx.select({ id: task.id }).from(task).where(eq(task.listId, listId));
    this.endRemindersWhere(and(eq(reminder.userId, userId), inArray(reminder.taskId, tasks)));
  }

  /** Marks every remaining reminder of the user deleted, when the account is deleted (FR-032). */
  endAllReminders(userId: string): void {
    this.endRemindersWhere(eq(reminder.userId, userId));
  }

  private endRemindersWhere(where: ReturnType<typeof and>): void {
    const active = and(where, isNull(reminder.deletedAt));
    const any = this.tx.select({ taskId: reminder.taskId }).from(reminder).where(active).get();
    if (!any) return;
    this.tx
      .update(reminder)
      .set({ deletedAt: this.now, updatedAt: this.now, version: this.version() })
      .where(active)
      .run();
  }
}
