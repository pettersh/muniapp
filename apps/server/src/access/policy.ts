/**
 * The access policy (contracts/access-layer.md, research R13, SV-03, ADR-009): one pure function
 * that decides what an actor may do. Every request goes through it via `protectedRoute`, and from
 * feature 4 every real-time message does too, by calling `decide` with the same actions.
 */

export type Actor = { userId: string; isAdmin: boolean } | null;

/** The list actions: the role table in section 3 of docs/requirements.md. */
export const listActions = [
  "list.view",
  "task.create",
  "task.update",
  "task.complete",
  "task.delete",
  "list.update",
  "member.invite",
  "member.remove",
  "list.delete",
  "list.transferOwnership",
  "list.leave",
] as const;

export type ListAction = (typeof listActions)[number];

/**
 * Actions that do not depend on a list. `invitation.use` and `account.delete` come in feature 4:
 * the token proves the right to one invitation, and a user may delete only their own account
 * (feature 4 contracts/access-layer.md). `myDay.update` comes in feature 5: every signed-in user
 * may change their own My Day rows, and only those (feature 5 contracts/access-layer.md). `reminder.update` and `push.update` come in feature 6: every
 * signed-in user may change their own reminders and their own devices for notifications, and only
 * those (feature 6 contracts/access-layer.md). `user.block` comes in feature 7: only the
 * administrator may block and unblock a user (feature 7 contracts/access-layer.md).
 * `joinRequest.decide`, `muniInvitation.manage` and `installation.update` come in feature 7b: only
 * the administrator may decide requests to join, manage invitations to Muni and change the
 * invite-only settings (feature 7b contracts/access-layer.md).
 */
export const userActions = [
  "profile.update",
  "admin.view",
  "list.create",
  "invitation.use",
  "account.delete",
  "myDay.update",
  "reminder.update",
  "push.update",
  "user.block",
  "joinRequest.decide",
  "muniInvitation.manage",
  "installation.update",
] as const;

export type UserAction = (typeof userActions)[number];

export type Action = ListAction | UserAction;

export type ListRole = "owner" | "editor";

/**
 * Reads a user's role in a list, or null for a non-member. `membershipLookup` in membership.ts reads
 * the `membership` table; the policy tests use one held in memory.
 */
export type MembershipLookup = (userId: string, listId: string) => ListRole | null;

export type Decision = { allow: true } | { allow: false; reason: "not_signed_in" | "forbidden" };

const allow: Decision = { allow: true };
const forbidden: Decision = { allow: false, reason: "forbidden" };
const notSignedIn: Decision = { allow: false, reason: "not_signed_in" };

/** Who may do each list action. The owner must transfer ownership before leaving. */
const listRules: Record<ListAction, readonly ListRole[]> = {
  "list.view": ["owner", "editor"],
  "task.create": ["owner", "editor"],
  "task.update": ["owner", "editor"],
  "task.complete": ["owner", "editor"],
  "task.delete": ["owner", "editor"],
  "list.update": ["owner", "editor"],
  "member.invite": ["owner"],
  "member.remove": ["owner"],
  "list.delete": ["owner"],
  "list.transferOwnership": ["owner"],
  "list.leave": ["editor"],
};

export function isListAction(action: Action): action is ListAction {
  return (listActions as readonly string[]).includes(action);
}

/**
 * Decides whether `actor` may do `action`. List actions need the list's ID and a membership lookup.
 * Being the administrator never changes a list decision (FR-026).
 */
export function decide(
  actor: Actor,
  action: Action,
  target?: { listId: string; lookup: MembershipLookup },
): Decision {
  if (actor === null) return notSignedIn;
  switch (action) {
    case "profile.update":
    case "list.create":
    case "invitation.use":
    case "account.delete":
    case "myDay.update":
    case "reminder.update":
    case "push.update":
      return allow;
    case "admin.view":
    case "user.block":
    case "joinRequest.decide":
    case "muniInvitation.manage":
    case "installation.update":
      return actor.isAdmin ? allow : forbidden;
    default: {
      if (!target) return forbidden;
      const role = target.lookup(actor.userId, target.listId);
      return role !== null && listRules[action].includes(role) ? allow : forbidden;
    }
  }
}

/**
 * A person without an account who holds a valid join pass (feature 7b contracts/access-layer.md
 * "The requester"). Never an actor: every route that needs one still answers `not_signed_in`.
 */
export type Requester = { fingerprint: string; own: boolean } | null;

/**
 * What a requester may do. `joinRequest.own` covers reading, making and withdrawing their own
 * request, found only by their fingerprint. `join.accept` joins through an invitation to Muni, which
 * creates an account and a session, so it needs a pass that is the browser's own (research R4).
 */
export type RequesterAction = "joinRequest.own" | "join.accept";

export function decideRequester(requester: Requester, action: RequesterAction): Decision {
  if (requester === null) return notSignedIn;
  if (action === "join.accept" && !requester.own) return forbidden;
  return allow;
}
