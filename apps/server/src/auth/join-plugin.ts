import { and, eq, gt, isNull } from "drizzle-orm";
import type { JoinAcceptResponse } from "@muni/shared";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { joinPassCookie, joinProvider, type JoinPasses } from "../access/join-pass.js";
import { decideRequester } from "../access/policy.js";
import type { Db } from "../db/client.js";
import { muniInvitation } from "../db/schema.js";
import type { WriteGate } from "../db/write-gate.js";
import { createAccountFor } from "../join/accounts.js";
import { findMuniInvitation } from "../join/muni-invitations.js";
import { withdrawOpenRequestByFingerprint } from "../join/requests.js";
import { hasAccount } from "../join/state.js";
import type { Logger } from "../logger.js";
import type { AccessRules } from "./access-rules.js";

type Endpoint = GenericEndpointContext;

export interface JoinPluginOptions {
  db: Db;
  gate: WriteGate;
  logger: Logger;
  rules: AccessRules;
  passes: JoinPasses;
}

/**
 * Joining through an invitation to Muni (feature 7b research R11, contracts/join-api.md
 * `POST /api/auth/join/accept`). It is a Better Auth endpoint, next to the handoff, because only
 * Better Auth can create the session that signs the person in at once. It is one of the three
 * places that create an account (contracts/access-layer.md "Who creates an account"): it needs a
 * join pass that is the browser's own, and an invitation to Muni that is still active, which only
 * the administrator can make.
 */
export function joinPlugin({ db, gate, logger, rules, passes }: JoinPluginOptions) {
  const log = logger.child({ component: "join" });

  const refuse = (ctx: Endpoint, status: 401 | 403 | 409, body: Record<string, unknown>) => {
    ctx.setStatus(status);
    return ctx.json(body);
  };

  return {
    id: "muni-join",
    endpoints: {
      joinAccept: createAuthEndpoint("/join/accept", { method: "POST" }, async (ctx) => {
        const secure = ctx.context.authCookies.sessionToken.attributes.secure ?? false;
        const cookie = joinPassCookie(secure);
        const now = Date.now();
        const pass = passes.read(ctx.getCookie(cookie.name), now);
        const requester = pass
          ? { fingerprint: passes.fingerprintOf(joinProvider, pass.s), own: pass.o }
          : null;
        const decision = decideRequester(requester, "join.accept");
        if (!decision.allow || !pass || !requester) {
          log.info({ outcome: decision.allow ? "not_signed_in" : decision.reason }, "join accept");
          return decision.allow || decision.reason === "not_signed_in"
            ? refuse(ctx, 401, { error: "not_signed_in" })
            : refuse(ctx, 403, { error: "forbidden" });
        }

        const found = pass.m ? findMuniInvitation(db, { id: pass.m }, rules, now) : undefined;
        if (!found || found.state !== "active") {
          log.info({ outcome: "unavailable" }, "join accept");
          return refuse(ctx, 409, { error: "unavailable" });
        }

        const result = gate.run(() =>
          db.transaction((tx) => {
            // A person who already has an account keeps the link unused (US5 scenario 6).
            if (hasAccount(tx, pass)) return { kind: "member" as const };
            // The first of two racing joins wins: the second finds the link used.
            const taken = tx
              .update(muniInvitation)
              .set({ usedAt: now })
              .where(
                and(
                  eq(muniInvitation.id, found.row.id),
                  isNull(muniInvitation.usedAt),
                  isNull(muniInvitation.revokedAt),
                  gt(muniInvitation.expiresAt, now),
                ),
              )
              .run();
            if (taken.changes === 0) return { kind: "unavailable" as const };
            const created = createAccountFor(
              tx,
              {
                name: pass.n || pass.e.split("@")[0] || "Muni",
                email: pass.e,
                subject: pass.s,
                registeredVia: "muni_invitation",
                invitedBy: found.row.createdBy,
              },
              now,
            );
            tx.update(muniInvitation)
              .set({ usedBy: created.userId })
              .where(eq(muniInvitation.id, found.row.id))
              .run();
            withdrawOpenRequestByFingerprint(tx, requester.fingerprint, now);
            return { kind: "joined" as const, userId: created.userId };
          }),
        );
        log.info({ outcome: result.kind }, "join accept");
        if (result.kind === "unavailable") return refuse(ctx, 409, { error: "unavailable" });
        if (result.kind === "member") {
          return ctx.json({ status: "member" } satisfies JoinAcceptResponse);
        }
        log.info({ outcome: "account_created", registeredVia: "muni_invitation" }, "sign-in");

        const person = await ctx.context.internalAdapter.findUserById(result.userId);
        if (!person) return refuse(ctx, 409, { error: "unavailable" });
        const session = await ctx.context.internalAdapter.createSession(person.id, false, {
          confirmedAt: new Date(),
        });
        if (!session) return refuse(ctx, 409, { error: "unavailable" });
        await setSessionCookie(ctx, { session, user: person });
        ctx.setCookie(cookie.name, "", { ...cookie.attributes, maxAge: 0 });
        return ctx.json({ ok: true } satisfies JoinAcceptResponse);
      }),
    },
  } satisfies BetterAuthPlugin;
}
