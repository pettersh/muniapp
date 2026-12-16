import { z } from "zod";
import { costReading, costWarning, healthWarnings } from "./health.js";

/**
 * Joining Muni (feature 7b contracts/join-api.md): the fixed limits, the request body, the states a
 * person without an account can be in, and the judgment of the decision support.
 */

const day = 24 * 60 * 60 * 1000;

// The fixed limits of feature 7b (research R18). Constants, not settings.

/** A request expires 14 days after it was made (FR-012). */
export const joinRequestLifetimeMs = 14 * day;
/** A declined or expired person may ask again after 30 days (FR-015). */
export const joinAskAgainAfterMs = 30 * day;
/** At most 10 requests without a backer are open at a time (FR-019). */
export const unbackedRequestLimit = 10;
/** A message is at most 280 characters, counted in code points (FR-006, FR-018). */
export const joinMessageMaxLength = 280;
/** The "Run by" text is at most 80 characters (FR-004). */
export const runByMaxLength = 80;
/** The user limit is 1 to 1,000, 20 by default (FR-023). */
export const userLimitMin = 1;
export const userLimitMax = 1000;
export const userLimitDefault = 20;
/** A join pass lives 30 minutes (research R1). */
export const joinPassLifetimeMs = 30 * 60 * 1000;
/** Users are active when seen in the last 30 days (feature 7). */
export const activeWindowMs = 30 * day;

/** The length of a text in code points, so an emoji counts as one. */
export function codePoints(value: string): number {
  return [...value].length;
}

/** A trimmed text of at most `max` code points; an empty text becomes null. */
function optionalText(max: number) {
  return z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      if (codePoints(value) > max) {
        ctx.addIssue({
          code: "too_big",
          origin: "string",
          maximum: max,
          inclusive: true,
          input: value,
        });
      }
    })
    .transform((value) => (value === "" ? null : value));
}

/** The requester's message: trimmed, at most 280 code points, empty → null. */
export const joinMessage = optionalText(joinMessageMaxLength);

/** The "Run by" text: trimmed, at most 80 code points, empty → null (data-model.md). */
export const runByText = optionalText(runByMaxLength);

/** Body of `POST /api/join/request`. */
export const joinRequestBody = z.strictObject({ message: joinMessage.optional() });
export type JoinRequestBody = z.input<typeof joinRequestBody>;

/** Fields every join state carries. */
const common = {
  /** The administrator's "Run by" text, or null. Never the administrator's name (FR-003). */
  runBy: z.string().nullable(),
  /** The address the person signed in with, so they can see which account it was. */
  email: z.string(),
};

const time = z.number().int();

/**
 * Answer of `GET /api/join`: the state of a person without an account (contracts/join-api.md).
 * Not strict, so an app keeps working when a later server adds a field.
 */
export const joinState = z.discriminatedUnion("state", [
  z.object({ state: z.literal("member"), ...common }),
  z.object({
    state: z.literal("welcome"),
    ...common,
    /** The administrator's display name: they invited this person themselves. */
    inviterName: z.string(),
    /** Whether this browser may join: the pass is its own (research R4). */
    own: z.boolean(),
  }),
  z.object({
    state: z.literal("waiting"),
    ...common,
    requestedAt: time,
    expiresAt: time,
    backed: z.boolean(),
  }),
  z.object({ state: z.literal("declined"), ...common, canAskAgainAt: time }),
  z.object({ state: z.literal("expired"), ...common, canAskAgainAt: time }),
  z.object({
    state: z.literal("ask"),
    ...common,
    via: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("list"), inviterName: z.string(), listName: z.string() }),
      z.object({ kind: z.literal("none") }),
    ]),
    /** The pass carried a list invitation that no longer works. */
    invitationGone: z.boolean(),
  }),
  z.object({
    state: z.literal("closed"),
    ...common,
    reason: z.enum(["off", "full"]),
    invitationGone: z.boolean(),
  }),
]);
export type JoinState = z.infer<typeof joinState>;
export type JoinStateName = JoinState["state"];

/** A refusal of `POST` or `DELETE /api/join/request`, with the state as it is now. */
export const joinNotAllowed = z.object({ error: z.literal("not_allowed"), state: joinState });
export type JoinNotAllowed = z.infer<typeof joinNotAllowed>;

/** Answer of `POST /api/auth/join/accept`. */
export const joinAcceptResponse = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ status: z.literal("member") }),
]);
export type JoinAcceptResponse = z.infer<typeof joinAcceptResponse>;

/** Answer of `GET /api/about`. `adminName` only goes to signed-in users (FR-003). */
export const aboutResponse = z.strictObject({
  runBy: z.string().nullable(),
  adminName: z.string().nullable(),
});
export type AboutResponse = z.infer<typeof aboutResponse>;

/** Answer of `POST /api/muni-invitations/lookup`. */
export const muniInvitationLookupResponse = z.object({ status: z.literal("member") });
export type MuniInvitationLookupResponse = z.infer<typeof muniInvitationLookupResponse>;

const count = z.number().int().nonnegative();

/**
 * The decision support for one request (research R10), counted when the requests are read.
 * Feature 8 adds `health` and `cost` (FR-028 to FR-030), the same figures as the health section.
 */
export const joinSignals = z.strictObject({
  /** Live users, blocked included. */
  users: count,
  /** The user limit. */
  limit: z.number().int().min(userLimitMin).max(userLimitMax),
  /** `users` plus every open request. */
  ifAllApproved: count,
  /** Live users active in the last 30 days. */
  active: count,
  /** The backer's record, or null without a backer. */
  backer: z
    .strictObject({
      /** When the backer's account was created. */
      since: z.number().int(),
      /** Live users the backer brought in. */
      broughtIn: count,
      /** Of those, active in the last 30 days and not blocked. */
      broughtInActive: count,
      /** Of those, blocked. */
      broughtInBlocked: count,
      /** Whether the backer is blocked. */
      blocked: z.boolean(),
    })
    .nullable(),
  /** The list is deleted, or the backer no longer owns it. Always false without a backer. */
  listGone: z.boolean(),
  /** The health warnings of `assessHealth`, without the cost ones, which `cost` covers. */
  health: z.strictObject({ warnings: z.array(z.enum(healthWarnings)) }),
  /** The cost reading, as in the health section. */
  cost: costReading,
});
export type JoinSignals = z.infer<typeof joinSignals>;

export const joinWarnings = [
  "over_limit",
  "backer_blocked",
  "brought_in_blocked",
  "health",
  "cost_near_budget",
  "cost_over_budget",
] as const;
export type JoinWarning = (typeof joinWarnings)[number];
export const joinNotes = ["no_backer", "list_gone", "cost_unavailable"] as const;
export type JoinNote = (typeof joinNotes)[number];

/** The verdict: warnings first, then notes. "Within limits" is no warnings. */
export const joinAssessment = z.strictObject({
  warnings: z.array(z.enum(joinWarnings)),
  notes: z.array(z.enum(joinNotes)),
});
export type JoinAssessment = z.infer<typeof joinAssessment>;

/**
 * Judges one request from its signals (research R10). The one place that decides the warnings, so
 * the app never works one out on its own. Feature 8 adds health and cost, judged by `assessHealth`'s
 * own rules (`costWarning`).
 */
export function assessJoinRequest(signals: JoinSignals): JoinAssessment {
  const warnings: JoinWarning[] = [];
  const notes: JoinNote[] = [];
  if (signals.users >= signals.limit) warnings.push("over_limit");
  if (signals.backer?.blocked) warnings.push("backer_blocked");
  if (signals.backer && signals.backer.broughtInBlocked > 0) warnings.push("brought_in_blocked");
  if (signals.backer === null) notes.push("no_backer");
  if (signals.listGone) notes.push("list_gone");
  if (signals.health.warnings.length > 0) warnings.push("health");
  const cost = costWarning(signals.cost);
  if (cost) warnings.push(cost);
  if (signals.cost.state !== "ok") notes.push("cost_unavailable");
  return { warnings, notes };
}
