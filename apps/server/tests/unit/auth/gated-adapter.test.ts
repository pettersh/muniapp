import type { BetterAuthOptions } from "better-auth";
import { count } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { gatedDrizzleAdapter } from "../../../src/auth/gated-adapter.js";
import * as schema from "../../../src/db/schema.js";
import { WriteGate, WriteNotAllowedError } from "../../../src/db/write-gate.js";
import { temporaryDatabase } from "../helpers.js";

const options = {
  user: { additionalFields: { registeredVia: { type: "string", required: false } } },
} as BetterAuthOptions;

function setup(open: boolean) {
  const database = temporaryDatabase();
  let mayWrite = true;
  const adapter = gatedDrizzleAdapter(database.db, new WriteGate(() => mayWrite))(options);
  const userCount = () => database.db.select({ n: count() }).from(schema.user).get()!.n;
  return {
    database,
    adapter,
    userCount,
    close: () => (mayWrite = open),
  };
}

const userData = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Kari",
  email: "kari@example.com",
  emailVerified: true,
  registeredVia: "allowlist",
  createdAt: new Date(),
  updatedAt: new Date(),
};

const where = [{ field: "id", value: userData.id }];

describe("the gated adapter (research R8)", () => {
  it("writes while the gate is open", async () => {
    const { adapter, userCount } = setup(true);
    await adapter.create({ model: "user", data: userData, forceAllowId: true });
    expect(userCount()).toBe(1);
  });

  const writes = {
    create: (a: ReturnType<typeof setup>["adapter"]) =>
      a.create({ model: "user", data: { ...userData, id: crypto.randomUUID() } }),
    update: (a: ReturnType<typeof setup>["adapter"]) =>
      a.update({ model: "user", where, update: { name: "Ola" } }),
    updateMany: (a: ReturnType<typeof setup>["adapter"]) =>
      a.updateMany({ model: "user", where, update: { name: "Ola" } }),
    delete: (a: ReturnType<typeof setup>["adapter"]) => a.delete({ model: "user", where }),
    deleteMany: (a: ReturnType<typeof setup>["adapter"]) => a.deleteMany({ model: "user", where }),
    consumeOne: (a: ReturnType<typeof setup>["adapter"]) => a.consumeOne({ model: "user", where }),
    incrementOne: (a: ReturnType<typeof setup>["adapter"]) =>
      a.incrementOne({ model: "user", where, increment: {}, set: { name: "Ola" } }),
    "transaction create": (a: ReturnType<typeof setup>["adapter"]) =>
      a.transaction((trx) =>
        trx.create({ model: "user", data: { ...userData, id: crypto.randomUUID() } }),
      ),
  };

  it.each(Object.entries(writes))(
    "refuses %s with a closed gate, and changes nothing",
    async (_name, write) => {
      const { adapter, database, userCount, close } = setup(false);
      await adapter.create({ model: "user", data: userData, forceAllowId: true });
      close();
      await expect(async () => write(adapter)).rejects.toBeInstanceOf(WriteNotAllowedError);
      expect(userCount()).toBe(1);
      expect(database.db.select().from(schema.user).get()?.name).toBe("Kari");
    },
  );

  it("still reads with a closed gate", async () => {
    const { adapter, close } = setup(false);
    await adapter.create({ model: "user", data: userData, forceAllowId: true });
    close();
    expect(await adapter.findOne({ model: "user", where })).toMatchObject({ name: "Kari" });
  });
});
