// Adds 5 lists with many open tasks for a user in a local database, for the speed checks SC-008 and
// SC-012 of feature 5 (quickstart section 4): My Day, Important, Planned and a long list. For local
// development only; it is never deployed.
//
//   pnpm --filter @muni/server seed:open-tasks --user <user id or email> [--count 1000]
//
// The database is DATABASE_PATH (default ./data/muni.db, as for the server). Stop the server first.
// The user owns the new lists. One task in five is starred, and three in ten have a due date spread
// from last week to next month. Each row gets a new version from the sync counter, so a device that
// has synced gets them in its next pull.
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { eq, or, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { openDatabase } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { list, membership, syncCounter, task, user } from "../src/db/schema.js";

const day = 24 * 60 * 60 * 1000;
const listCount = 5;
const colors = ["blue", "green", "red", "teal", "purple"] as const;

const { values } = parseArgs({
  options: {
    user: { type: "string" },
    count: { type: "string", default: "1000" },
  },
});

const who = values.user;
const count = Number(values.count);
if (!who || !Number.isInteger(count) || count < 0) {
  process.stderr.write("Usage: seed:open-tasks --user <user id or email> [--count 1000]\n");
  process.exit(1);
}

const handle = openDatabase(process.env.DATABASE_PATH ?? "./data/muni.db");
runMigrations(handle.db);
const db = handle.db;

const owner = db
  .select({ id: user.id })
  .from(user)
  .where(or(eq(user.id, who), eq(user.email, who.toLowerCase())))
  .get();
if (!owner) {
  process.stderr.write("No such user in this database.\n");
  process.exit(1);
}

/** A date as YYYY-MM-DD, in UTC: close enough for test data. */
function isoDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

const now = Date.now();
db.transaction((tx) => {
  const nextVersion = () =>
    tx
      .update(syncCounter)
      .set({ value: sql`${syncCounter.value} + 1` })
      .where(eq(syncCounter.id, 1))
      .returning({ value: syncCounter.value })
      .get()!.value;

  const perList = Math.ceil(count / listCount);
  let made = 0;
  for (let l = 0; l < listCount && made < count; l++) {
    const listId = randomUUID();
    tx.insert(list)
      .values({
        id: listId,
        name: `Seeded list ${l + 1}`,
        color: colors[l]!,
        createdAt: now,
        updatedAt: now,
        version: nextVersion(),
      })
      .run();
    tx.insert(membership)
      .values({
        listId,
        userId: owner.id,
        role: "owner",
        addedAt: now,
        updatedAt: now,
        version: nextVersion(),
      })
      .run();

    const inList = Math.min(perList, count - made);
    const keys = generateNKeysBetween(null, null, inList);
    for (let i = 0; i < inList; i++, made++) {
      // Due dates from 7 days ago to 30 days ahead, on 3 tasks in 10.
      const due = made % 10 < 3 ? isoDate(now + (((made * 7) % 38) - 7) * day) : null;
      tx.insert(task)
        .values({
          id: randomUUID(),
          listId,
          title: `Seeded open task ${made + 1}`,
          sortKey: keys[i]!,
          dueDate: due,
          important: made % 5 === 0,
          createdBy: owner.id,
          createdAt: now - made * 60_000,
          updatedAt: now,
          version: nextVersion(),
        })
        .run();
    }
  }
});
handle.close();
process.stdout.write(`Added ${count} open tasks in ${listCount} lists for the user.\n`);
