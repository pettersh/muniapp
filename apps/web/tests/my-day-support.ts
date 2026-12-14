import type { MyDayRow } from "@muni/shared";
import { todayIso } from "../src/lists/dates";
import { db } from "../src/store/db";

/** Puts tasks in the user's My Day on the device, as after a pull (feature 5). */
export async function inMyDay(
  entries: Array<{ taskId: string; addedAt?: number; date?: string; deletedAt?: number | null }>,
): Promise<void> {
  await db.myDay.bulkPut(
    entries.map((entry, index): MyDayRow => ({
      taskId: entry.taskId,
      date: entry.date ?? todayIso(),
      addedAt: entry.addedAt ?? 100 + index,
      updatedAt: entry.addedAt ?? 100 + index,
      deletedAt: entry.deletedAt ?? null,
    })),
  );
}
