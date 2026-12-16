import { describe, expect, it } from "vitest";
import {
  decide,
  decideRequester,
  listActions,
  userActions,
  type Action,
  type Actor,
  type ListRole,
  type MembershipLookup,
} from "../../../src/access/policy.js";

// The expected values are the two tables in contracts/access-layer.md, copied from section 3 of
// docs/requirements.md (SV-05, FR-029, SC-004). "allow", "forbidden" or "not_signed_in".
type Expected = "allow" | "forbidden" | "not_signed_in";

const listTable: Record<
  (typeof listActions)[number],
  [owner: Expected, editor: Expected, nonMember: Expected]
> = {
  "list.view": ["allow", "allow", "forbidden"],
  "task.create": ["allow", "allow", "forbidden"],
  "task.update": ["allow", "allow", "forbidden"],
  "task.complete": ["allow", "allow", "forbidden"],
  "task.delete": ["allow", "allow", "forbidden"],
  "list.update": ["allow", "allow", "forbidden"],
  "member.invite": ["allow", "forbidden", "forbidden"],
  "member.remove": ["allow", "forbidden", "forbidden"],
  "list.delete": ["allow", "forbidden", "forbidden"],
  "list.transferOwnership": ["allow", "forbidden", "forbidden"],
  "list.leave": ["forbidden", "allow", "forbidden"],
};

const userTable: Record<(typeof userActions)[number], [user: Expected, admin: Expected]> = {
  "profile.update": ["allow", "allow"],
  "list.create": ["allow", "allow"],
  "admin.view": ["forbidden", "allow"],
  "invitation.use": ["allow", "allow"],
  "account.delete": ["allow", "allow"],
  // Feature 5: only ever the user's own My Day rows (contracts/access-layer.md).
  "myDay.update": ["allow", "allow"],
  "reminder.update": ["allow", "allow"],
  "push.update": ["allow", "allow"],
  // Feature 7: only the administrator may block and unblock.
  "user.block": ["forbidden", "allow"],
  // Feature 7b: only the administrator lets new people in (contracts/access-layer.md).
  "joinRequest.decide": ["forbidden", "allow"],
  "muniInvitation.manage": ["forbidden", "allow"],
  "installation.update": ["forbidden", "allow"],
};

const listId = "list-1";
const memberships: Record<string, ListRole> = { owner: "owner", editor: "editor" };
const lookup: MembershipLookup = (userId, id) =>
  id === listId ? (memberships[userId] ?? null) : null;

const actors: Record<string, Actor> = {
  owner: { userId: "owner", isAdmin: false },
  editor: { userId: "editor", isAdmin: false },
  nonMember: { userId: "stranger", isAdmin: false },
  adminNonMember: { userId: "admin", isAdmin: true },
};

function outcome(actor: Actor, action: Action, withTarget = true): Expected {
  const decision = decide(actor, action, withTarget ? { listId, lookup } : undefined);
  return decision.allow ? "allow" : decision.reason;
}

describe("the role table (contracts/access-layer.md)", () => {
  it("covers every list action", () => {
    expect(Object.keys(listTable).sort()).toEqual([...listActions].sort());
  });

  describe.each(Object.entries(listTable))("%s", (action, [owner, editor, nonMember]) => {
    it(`owner: ${owner}`, () => expect(outcome(actors.owner!, action as Action)).toBe(owner));
    it(`editor: ${editor}`, () => expect(outcome(actors.editor!, action as Action)).toBe(editor));
    it(`non-member: ${nonMember}`, () =>
      expect(outcome(actors.nonMember!, action as Action)).toBe(nonMember));
    it("administrator as non-member: forbidden (FR-026)", () =>
      expect(outcome(actors.adminNonMember!, action as Action)).toBe("forbidden"));
    it("no session: not_signed_in", () =>
      expect(outcome(null, action as Action)).toBe("not_signed_in"));
    it("a member of another list: forbidden", () => {
      const decision = decide(actors.owner!, action as Action, { listId: "list-2", lookup });
      expect(decision).toEqual({ allow: false, reason: "forbidden" });
    });
    it("without a list: forbidden", () =>
      expect(outcome(actors.owner!, action as Action, false)).toBe("forbidden"));
  });

  it("covers every user action", () => {
    expect(Object.keys(userTable).sort()).toEqual([...userActions].sort());
  });

  describe.each(Object.entries(userTable))("%s", (action, [user, admin]) => {
    it(`signed-in user: ${user}`, () =>
      expect(outcome(actors.nonMember!, action as Action)).toBe(user));
    it(`administrator: ${admin}`, () =>
      expect(outcome(actors.adminNonMember!, action as Action)).toBe(admin));
    it("no session: not_signed_in", () =>
      expect(outcome(null, action as Action)).toBe("not_signed_in"));
  });
});

describe("a removed member counts as a non-member (feature 4 contracts/access-layer.md)", () => {
  // The database lookup returns null for a membership with `deleted_at`; this one does the same.
  const removed: MembershipLookup = (userId, id) =>
    id === listId && userId === "owner" ? "owner" : null;
  const actor: Actor = { userId: "removed", isAdmin: false };

  it.each(["member.invite", "member.remove", "list.transferOwnership", "list.leave", "list.view"])(
    "%s: forbidden",
    (action) => {
      expect(decide(actor, action as Action, { listId, lookup: removed })).toEqual({
        allow: false,
        reason: "forbidden",
      });
    },
  );

  it.each(["invitation.use", "account.delete", "myDay.update"])(
    "%s for the removed member: allow",
    (action) => {
      expect(decide(actor, action as Action)).toEqual({ allow: true });
    },
  );
});

describe("the requester (feature 7b contracts/access-layer.md)", () => {
  const requester = { fingerprint: "fp", own: false };
  const own = { fingerprint: "fp", own: true };

  it("no requester: not_signed_in for both actions", () => {
    expect(decideRequester(null, "joinRequest.own")).toEqual({
      allow: false,
      reason: "not_signed_in",
    });
    expect(decideRequester(null, "join.accept")).toEqual({
      allow: false,
      reason: "not_signed_in",
    });
  });

  it("a requester may read, make and withdraw their own request", () => {
    expect(decideRequester(requester, "joinRequest.own")).toEqual({ allow: true });
    expect(decideRequester(own, "joinRequest.own")).toEqual({ allow: true });
  });

  it("only an own pass may join (research R4)", () => {
    expect(decideRequester(requester, "join.accept")).toEqual({
      allow: false,
      reason: "forbidden",
    });
    expect(decideRequester(own, "join.accept")).toEqual({ allow: true });
  });
});
