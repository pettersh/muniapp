import path from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { Db } from "./client.js";

/** The generated migrations, next to `src/` and `dist/`. */
export const migrationsFolder = path.resolve(import.meta.dirname, "../../drizzle");

export function runMigrations(db: Db): void {
  migrate(db, { migrationsFolder });
}
