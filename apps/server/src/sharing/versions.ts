import { and, eq, sql } from "drizzle-orm";
import { list, membership, syncCounter, type MembershipRecord } from "../db/schema.js";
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
}
