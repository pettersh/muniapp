import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { JoinPasses, passFor, type JoinPass } from "../../../src/access/join-pass.js";
import { AccessRules } from "../../../src/auth/access-rules.js";
import type { Db } from "../../../src/db/client.js";
import * as schema from "../../../src/db/schema.js";
import { readSettings, type Settings } from "../../../src/join/settings.js";
import { joinStateFor } from "../../../src/join/state.js";
import { addList, addUser } from "../fixtures.js";
import { temporaryDatabase } from "../helpers.js";

const day = 24 * 60 * 60 * 1000;
const now = 1_800_000_000_000;
const passes = new JoinPasses("test".repeat(12));
const rules = new AccessRules({ adminEmail: "admin@example.com" });

let db: Db;
let owner: string;
let listId: string;
let settings: Settings;

beforeEach(() => {
  db = temporaryDatabase().db;
  owner = addUser(db);
  db.update(schema.user).set({ name: "Kari" }).run();
  listId = addList(db, { owner, name: "Holiday packing" });
  settings = readSettings(db);
});

function pass(changes: Partial<JoinPass> = {}): JoinPass {
  return {
    ...passFor(
      {
        subject: "subject-ola",
        name: "Ola",
        email: "ola@example.com",
        invitationId: null,
        muniInvitationId: null,
        own: true,
      },
      now,
    ),
    ...changes,
  };
}

function stateOf(p: JoinPass, s: Settings = settings, at = now) {
  return joinStateFor(
    db,
    { pass: p, fingerprint: passes.fingerprintOf("microsoft", p.s) },
    s,
    rules,
    at,
  );
}

function addInvitation(changes: Partial<typeof schema.invitation.$inferInsert> = {}): string {
  const id = randomUUID();
  db.insert(schema.invitation)
    .values({
      id,
      listId,
      tokenHash: randomUUID(),
      createdBy: owner,
      createdAt: now - day,
      expiresAt: now + 6 * day,
      ...changes,
    })
    .run();
  return id;
}

function addRequest(changes: Partial<typeof schema.joinRequest.$inferInsert> = {}): string {
  const id = randomUUID();
  db.insert(schema.joinRequest)
    .values({
      id,
      status: "open",
      name: "Ola",
      email: "ola@example.com",
      provider: "microsoft",
      externalId: "subject-ola",
      identityFingerprint: passes.fingerprintOf("microsoft", "subject-ola"),
      createdAt: now - day,
      expiresAt: now + 13 * day,
      ...changes,
    })
    .run();
  return id;
}

function addAdmin(changes: Partial<typeof schema.user.$inferInsert> = {}): string {
  const id = randomUUID();
  db.insert(schema.user)
    .values({ id, name: "Petter", email: "admin@example.com", registeredVia: "admin", ...changes })
    .run();
  return id;
}

function addMuniInvitation(
  createdBy: string,
  changes: Partial<typeof schema.muniInvitation.$inferInsert> = {},
) {
  const id = randomUUID();
  db.insert(schema.muniInvitation)
    .values({
      id,
      tokenHash: randomUUID(),
      createdBy,
      createdAt: now - day,
      expiresAt: now + day,
      ...changes,
    })
    .run();
  return id;
}

const common = { runBy: null, email: "ola@example.com" };

describe("joinStateFor (contracts/join-api.md GET /api/join)", () => {
  it("is member when a live account has the address", () => {
    db.insert(schema.user)
      .values({
        id: randomUUID(),
        name: "Ola",
        email: "ola@example.com",
        registeredVia: "allowlist",
      })
      .run();
    expect(stateOf(pass())).toEqual({ state: "member", ...common });
  });

  it("is member when a live account has the Microsoft subject", () => {
    const id = randomUUID();
    db.insert(schema.user)
      .values({ id, name: "Ola", email: "other@example.com", registeredVia: "request" })
      .run();
    db.insert(schema.account)
      .values({
        id: randomUUID(),
        accountId: "subject-ola",
        providerId: "microsoft",
        userId: id,
        updatedAt: new Date(),
      })
      .run();
    expect(stateOf(pass()).state).toBe("member");
  });

  it("is not member for a deleted account", () => {
    db.insert(schema.user)
      .values({
        id: randomUUID(),
        name: "",
        email: "ola@example.com",
        registeredVia: "allowlist",
        deletedAt: new Date(now - day),
      })
      .run();
    expect(stateOf(pass()).state).toBe("ask");
  });

  it("is welcome for an active invitation to Muni, with the administrator's name and own", () => {
    const admin = addAdmin();
    const m = addMuniInvitation(admin);
    expect(stateOf(pass({ m }))).toEqual({
      state: "welcome",
      ...common,
      inviterName: "Petter",
      own: true,
    });
    expect(stateOf(pass({ m, o: false }))).toMatchObject({ state: "welcome", own: false });
  });

  it("is not welcome when the invitation to Muni is used, revoked, expired or its creator blocked", () => {
    const admin = addAdmin();
    for (const changes of [{ usedAt: now - 1 }, { revokedAt: now - 1 }, { expiresAt: now }]) {
      expect(stateOf(pass({ m: addMuniInvitation(admin, changes) })).state).toBe("ask");
    }
    db.update(schema.user)
      .set({ blockedAt: new Date(now - 1) })
      .where(eq(schema.user.id, admin))
      .run();
    expect(stateOf(pass({ m: addMuniInvitation(admin) })).state).toBe("ask");
  });

  it("is not welcome when the creator is no longer the administrator", () => {
    const former = addAdmin({ email: "former@example.com" });
    expect(stateOf(pass({ m: addMuniInvitation(former) })).state).toBe("ask");
  });

  it("is waiting for an open request, backed or not", () => {
    const invitationId = addInvitation({ usedAt: now - day });
    addRequest({ invitationId });
    expect(stateOf(pass())).toEqual({
      state: "waiting",
      ...common,
      requestedAt: now - day,
      expiresAt: now + 13 * day,
      backed: true,
    });
  });

  it("is waiting rather than ask when an open request exists and another invitation is opened", () => {
    addRequest();
    const other = addInvitation();
    expect(stateOf(pass({ i: other })).state).toBe("waiting");
  });

  it("reads an open request past its time as expired at once (research R8)", () => {
    addRequest({ createdAt: now - 14 * day, expiresAt: now });
    expect(stateOf(pass())).toEqual({ state: "expired", ...common, canAskAgainAt: now + 30 * day });
  });

  it("is declined for 30 days after a decline, then ask again", () => {
    addRequest({ status: "declined", decidedAt: now - 29 * day, name: null, email: null });
    expect(stateOf(pass())).toEqual({ state: "declined", ...common, canAskAgainAt: now + day });
    expect(stateOf(pass(), settings, now + day - 1).state).toBe("declined");
    expect(stateOf({ ...pass(), x: now + 2 * day }, settings, now + day).state).toBe("ask");
  });

  it("is expired for 30 days after an expiry", () => {
    addRequest({ status: "expired", decidedAt: now - day });
    expect(stateOf(pass())).toEqual({ state: "expired", ...common, canAskAgainAt: now + 29 * day });
  });

  it("can ask again after a withdrawal, which keeps no fingerprint", () => {
    addRequest({ status: "withdrawn", decidedAt: now - 1, identityFingerprint: null });
    expect(stateOf(pass()).state).toBe("ask");
  });

  it("is ask from a list for an active, unclaimed list invitation", () => {
    const i = addInvitation();
    expect(stateOf(pass({ i }))).toEqual({
      state: "ask",
      ...common,
      via: { kind: "list", inviterName: "Kari", listName: "Holiday packing" },
      invitationGone: false,
    });
  });

  it("is ask without a backer, with invitationGone, when the list invitation is used", () => {
    const i = addInvitation({ usedAt: now - 1 });
    expect(stateOf(pass({ i }))).toEqual({
      state: "ask",
      ...common,
      via: { kind: "none" },
      invitationGone: true,
    });
  });

  it("is closed (off) when requests without a backer are off", () => {
    expect(stateOf(pass(), { ...settings, unbackedRequests: false })).toEqual({
      state: "closed",
      ...common,
      reason: "off",
      invitationGone: false,
    });
  });

  it("is still ask from a list while requests without a backer are off", () => {
    const i = addInvitation();
    expect(stateOf(pass({ i }), { ...settings, unbackedRequests: false }).state).toBe("ask");
  });

  it("is closed (full) at 10 open requests without a backer, and ask at 9", () => {
    for (let n = 0; n < 9; n++) addRequest({ identityFingerprint: `fp-${n}` });
    addRequest({ identityFingerprint: "fp-expired", expiresAt: now });
    expect(stateOf(pass()).state).toBe("ask");
    addRequest({ identityFingerprint: "fp-9" });
    expect(stateOf(pass())).toMatchObject({ state: "closed", reason: "full" });
  });

  it("puts the Run by text and the address in every state", () => {
    expect(stateOf(pass(), { ...settings, runBy: "Run by the Hvammen family" })).toMatchObject({
      runBy: "Run by the Hvammen family",
      email: "ola@example.com",
    });
  });

  it("never names the administrator outside welcome (FR-003)", () => {
    addAdmin();
    const json = JSON.stringify([stateOf(pass()), stateOf(pass({ i: addInvitation() }))]);
    expect(json).not.toContain("Petter");
    expect(json).not.toContain("admin@example.com");
  });
});
