import { randomUUID } from "node:crypto";
import { allowlistEmail, type AllowlistEntry } from "@muni/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { allowedEmail } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";

/** What `AccessRules` needs to know about the allowlist. */
export interface Allowlist {
  has(email: string): boolean;
}

/**
 * The allowlist in the database (ADR-024, feature 4 research R7). Addresses are kept trimmed and
 * in lower case, through the shared `allowlistEmail` schema. Removing an entry clears its address
 * (FR-042), so the same address can be added again as a new row. Addresses are personal data:
 * never log them.
 */
export class AllowlistStore implements Allowlist {
  constructor(
    private readonly db: Db,
    private readonly gate: WriteGate,
  ) {}

  /** Whether an account may be created with this address. Read on each sign-in (SC-009). */
  has(email: string): boolean {
    const parsed = allowlistEmail.safeParse(email);
    if (!parsed.success) return false;
    return (
      this.db
        .select({ id: allowedEmail.id })
        .from(allowedEmail)
        .where(and(eq(allowedEmail.email, parsed.data), isNull(allowedEmail.deletedAt)))
        .get() !== undefined
    );
  }

  /** The addresses on the list, sorted by address. */
  list(): AllowlistEntry[] {
    return this.db
      .select({ id: allowedEmail.id, email: allowedEmail.email, addedAt: allowedEmail.addedAt })
      .from(allowedEmail)
      .where(isNull(allowedEmail.deletedAt))
      .orderBy(asc(allowedEmail.email))
      .all()
      .map((row) => ({ ...row, email: row.email ?? "" }));
  }

  /** Adds an address that `allowlistEmail` has already normalised; null when it is listed. */
  add(email: string, addedBy: string, now = Date.now()): AllowlistEntry | null {
    return this.gate.run(() =>
      this.db.transaction((tx) => {
        const listed = tx
          .select({ id: allowedEmail.id })
          .from(allowedEmail)
          .where(and(eq(allowedEmail.email, email), isNull(allowedEmail.deletedAt)))
          .get();
        if (listed) return null;
        const entry = { id: randomUUID(), email, addedAt: now };
        tx.insert(allowedEmail)
          .values({ ...entry, addedBy })
          .run();
        return entry;
      }),
    );
  }

  /** Removes an entry and clears its address; false when there is no such entry on the list. */
  remove(id: string, removedBy: string, now = Date.now()): boolean {
    return this.gate.run(
      () =>
        this.db
          .update(allowedEmail)
          .set({ deletedAt: now, removedBy, email: null })
          .where(and(eq(allowedEmail.id, id), isNull(allowedEmail.deletedAt)))
          .run().changes > 0,
    );
  }
}
