// Adds many completed tasks to a list in a local database, for the speed check SC-005 (feature 3
// quickstart section 4). For local development only; it is never deployed.
//
//   pnpm --filter @muni/server seed:completed --list <list id> --count 5000 [--older 500]
//
// The database is DATABASE_PATH (default ./data/muni.db, as for the server). Stop the server first.
// `completed_at` is spread evenly over the last 30 days, so a first pull brings every one of them to
// the device; `--older` adds tasks completed 31–365 days ago, for the server's pages. Each task gets
// a new version from the sync counter, so a device that has synced gets them in its next pull.
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { and, eq, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { openDatabase } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { list, membership, syncCounter, task } from "../src/db/schema.js";

const day = 24 * 60 * 60 * 1000;

const { values } = parseArgs({
  options: {
    list: { type: "string" },
    count: { type: "string", default: "5000" },
    older: { type: "string", default: "0" },
  },
});

const listId = values.list;
const count = Number(values.count);
const older = Number(values.older);
if (!listId || !Number.isInteger(count) || count < 0 || !Number.isInteger(older) || older < 0) {
  process.stderr.write("Usage: seed:completed --list <list id> [--count 5000] [--older 0]\n");
  process.exit(1);
}

const handle = openDatabase(process.env.DATABASE_PATH ?? "./data/muni.db");
runMigrations(handle.db);
const db = handle.db;

const target = db.select().from(list).where(eq(list.id, listId)).get();
const owner = db
  .select()
  .from(membership)
  .where(and(eq(membership.listId, listId), eq(membership.role, "owner")))
  .get();
if (!target || target.deletedAt !== null || !owner) {
  process.stderr.write("No such list in this database.\n");
  process.exit(1);
}

const now = Date.now();
const keys = generateNKeysBetween(null, null, count + older);
db.transaction((tx) => {
  for (let i = 0; i < count + older; i++) {
    const completedAt =
      i < count
        ? now - Math.floor(((i + 1) / (count + 1)) * 30 * day)
        : now - 31 * day - Math.floor(((i - count) / Math.max(older, 1)) * 334 * day);
    const version = tx
      .update(syncCounter)
      .set({ value: sql`${syncCounter.value} + 1` })
      .where(eq(syncCounter.id, 1))
      .returning({ value: syncCounter.value })
      .get()!.value;
    tx.insert(task)
      .values({
        id: randomUUID(),
        listId,
        title: `Seeded task ${i + 1}`,
        sortKey: keys[i]!,
        completedAt,
        completedBy: owner.userId,
        createdBy: owner.userId,
        createdAt: completedAt,
        updatedAt: now,
        version,
      })
      .run();
  }
});
handle.close();
process.stdout.write(`Added ${count} recent and ${older} older completed tasks to the list.\n`);
