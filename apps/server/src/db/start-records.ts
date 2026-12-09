import { randomUUID } from "node:crypto";
import { asc } from "drizzle-orm";
import type { Db } from "./client.js";
import { startRecords, type StartRecord } from "./schema.js";
import type { WriteGate } from "./write-gate.js";

export function createStartRecords(db: Db, gate: WriteGate) {
  return {
    /** Writes one start record through the write gate (data-model.md StartRecord). */
    insert(appVersion: string, revision: string | null): StartRecord {
      if (appVersion === "") throw new Error("appVersion must not be empty");
      const record: StartRecord = {
        id: randomUUID(),
        startedAt: new Date().toISOString(),
        appVersion,
        revision,
      };
      gate.run(() => db.insert(startRecords).values(record).run());
      return record;
    },

    list(): StartRecord[] {
      return db.select().from(startRecords).orderBy(asc(startRecords.startedAt)).all();
    },
  };
}

export type StartRecords = ReturnType<typeof createStartRecords>;
