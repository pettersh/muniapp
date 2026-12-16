import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { joinProvider } from "../access/join-pass.js";
import { account, user } from "../db/schema.js";
import type { Tx } from "../sync/rows.js";

/** How an account made by Muni itself got in (feature 7b research R15). */
export type MuniAccountRoute = "request" | "muni_invitation";

/**
 * Creates the account of a person the administrator let in, inside the caller's write transaction
 * (feature 7b research R7, R11): the `user` row, and the Microsoft `account` row that Better Auth
 * looks the person up by at their next sign-in, with no tokens (data-model.md `account`). This is
 * one of the three places that create an account (contracts/access-layer.md "Who creates an
 * account"); the other two are Better Auth's user create hook and the join plugin, which calls this.
 *
 * When a live user already has the address or the Microsoft subject, nothing is created and that
 * user is returned (FR-017). The caller logs `account_created` under "sign-in" after the commit.
 */
export function createAccountFor(
  tx: Tx,
  person: {
    name: string;
    email: string;
    subject: string;
    registeredVia: MuniAccountRoute;
    invitedBy: string | null;
  },
  now: number,
): { userId: string; created: boolean } {
  const byEmail = tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, person.email), isNull(user.deletedAt)))
    .get();
  if (byEmail) return { userId: byEmail.id, created: false };
  const bySubject = tx
    .select({ id: user.id })
    .from(account)
    .innerJoin(user, eq(user.id, account.userId))
    .where(
      and(
        eq(account.providerId, joinProvider),
        eq(account.accountId, person.subject),
        isNull(user.deletedAt),
      ),
    )
    .get();
  if (bySubject) return { userId: bySubject.id, created: false };

  const userId = randomUUID();
  const at = new Date(now);
  tx.insert(user)
    .values({
      id: userId,
      name: person.name,
      email: person.email,
      emailVerified: true,
      registeredVia: person.registeredVia,
      invitedBy: person.invitedBy,
      createdAt: at,
      updatedAt: at,
    })
    .run();
  tx.insert(account)
    .values({
      id: randomUUID(),
      accountId: person.subject,
      providerId: joinProvider,
      userId,
      accessToken: null,
      refreshToken: null,
      idToken: null,
      createdAt: at,
      updatedAt: at,
    })
    .run();
  return { userId, created: true };
}
