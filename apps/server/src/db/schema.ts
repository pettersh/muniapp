import { sqliteTable, text } from "drizzle-orm/sqlite-core";

/** One row each time the server starts (data-model.md StartRecord, FR-018). Never changed or deleted. */
export const startRecords = sqliteTable("start_records", {
  id: text("id").primaryKey(),
  startedAt: text("started_at").notNull(),
  appVersion: text("app_version").notNull(),
  revision: text("revision"),
});

export type StartRecord = typeof startRecords.$inferSelect;
