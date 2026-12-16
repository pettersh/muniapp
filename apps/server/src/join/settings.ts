import { userLimitDefault, type InstallationSettings } from "@muni/shared";
import { count, eq, isNull } from "drizzle-orm";
import { installationSettings, user } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import type { Tx } from "../sync/rows.js";

/**
 * The administrator's settings for invite only (feature 7b research R12, data-model.md
 * `installation_settings`): the user limit, the switch for requests without a backer, and the
 * "Run by" text. One row, inserted by the migration.
 */
export interface Settings {
  userLimit: number;
  unbackedRequests: boolean;
  runBy: string | null;
}

const defaults: Settings = { userLimit: userLimitDefault, unbackedRequests: true, runBy: null };

/** The settings row, or the defaults if it is somehow missing. */
export function readSettings(db: Pick<Tx, "select">): Settings {
  const row = db
    .select({
      userLimit: installationSettings.userLimit,
      unbackedRequests: installationSettings.unbackedRequests,
      runBy: installationSettings.runBy,
    })
    .from(installationSettings)
    .where(eq(installationSettings.id, 1))
    .get();
  return row ?? defaults;
}

/**
 * Changes the settings, with `updated_at` and `updated_by`. Changing them never touches a user or a
 * request (contracts/admin-api.md `PATCH /api/admin/settings`).
 */
export function updateSettings(
  db: Pick<Tx, "insert">,
  gate: WriteGate,
  changes: Partial<Settings>,
  adminId: string,
  now: number,
): void {
  const merged = { updatedAt: now, updatedBy: adminId, ...changes };
  gate.run(() =>
    db
      .insert(installationSettings)
      .values({ id: 1, ...defaults, ...merged })
      .onConflictDoUpdate({ target: installationSettings.id, set: merged })
      .run(),
  );
}

/** Live users: not deleted, blocked included (FR-023). */
export function liveUserCount(db: Pick<Tx, "select">): number {
  return db.select({ n: count() }).from(user).where(isNull(user.deletedAt)).get()?.n ?? 0;
}

/**
 * The numbers for the soft user limit's warning when Muni is at or over it, else null (research
 * R13, FR-024).
 */
export function overLimit(db: Pick<Tx, "select">): { users: number; limit: number } | null {
  const users = liveUserCount(db);
  const limit = readSettings(db).userLimit;
  return users >= limit ? { users, limit } : null;
}

/** The settings as `GET /api/admin/settings` answers them. */
export function settingsAnswer(db: Pick<Tx, "select">): InstallationSettings {
  return { ...readSettings(db), users: liveUserCount(db) };
}
