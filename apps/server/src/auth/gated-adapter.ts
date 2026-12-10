import type { BetterAuthOptions, DBAdapter, DBTransactionAdapter } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { Db } from "../db/client.js";
import * as schema from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";

/** The adapter methods that write. Each runs through the write gate (ADR-022, research R8). */
const writeMethods = [
  "create",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
  "consumeOne",
  "incrementOne",
] as const;

type AnyAdapter = DBAdapter<BetterAuthOptions> | DBTransactionAdapter<BetterAuthOptions>;

/**
 * Better Auth's Drizzle adapter, with every write through `WriteGate.run`. A draining instance that
 * has lost the writer lease then cannot create sessions or users: the write throws
 * `WriteNotAllowedError`, which the app answers with `503 unavailable`.
 */
export function gatedDrizzleAdapter(db: Db, gate: WriteGate) {
  const inner = drizzleAdapter(db, { provider: "sqlite", schema });
  return (options: BetterAuthOptions): DBAdapter<BetterAuthOptions> => {
    const adapter = inner(options);
    const gated = gateWrites(adapter, gate);
    const transaction = adapter.transaction.bind(adapter);
    gated.transaction = (callback) => transaction((trx) => callback(gateWrites(trx, gate)));
    return gated;
  };
}

function gateWrites<T extends AnyAdapter>(adapter: T, gate: WriteGate): T {
  const gated: Record<string, unknown> = { ...adapter };
  for (const method of writeMethods) {
    const original = adapter[method] as ((...args: unknown[]) => unknown) | undefined;
    if (typeof original !== "function") continue;
    gated[method] = (...args: unknown[]) => gate.run(() => original.apply(adapter, args));
  }
  return gated as T;
}
