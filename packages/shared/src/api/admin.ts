import { z } from "zod";
import { installationHealth } from "./health.js";
import { invitationToken } from "./invitations.js";
import { joinAssessment, joinSignals, runByText, userLimitMax, userLimitMin } from "./join.js";

const count = z.number().int().nonnegative();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * One user on the admin page (feature 7 contracts/admin-api.md). Strict, so a field added by
 * mistake, such as a list name, fails the tests (FR-017).
 */
export const adminUser = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  /** The sign-in methods linked to the account: today always `["microsoft"]`. */
  methods: z.array(z.enum(["microsoft", "google", "apple"])),
  signedUpAt: z.number().int(),
  /** Null when unknown or never recorded. */
  lastActiveAt: z.number().int().nullable(),
  /** Lists the user is a member of now, not deleted (FR-002). */
  listCount: count,
  isAdmin: z.boolean(),
  via: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("admin") }),
    z.strictObject({ kind: z.literal("allowlist") }),
    z.strictObject({
      kind: z.literal("invitation"),
      /** The inviter's current display name, or null when their account is deleted. */
      inviterName: z.string().nullable(),
    }),
    /**
     * An approved request to join (feature 7b research R15). `backerName` is null without a backer,
     * or when the backer's account is deleted.
     */
    z.strictObject({ kind: z.literal("request"), backerName: z.string().nullable() }),
    /** The administrator's invitation to Muni (feature 7b). */
    z.strictObject({ kind: z.literal("muniInvitation") }),
  ]),
  /** When the current block began, or null when the user is active. */
  blockedAt: z.number().int().nullable(),
});
export type AdminUser = z.infer<typeof adminUser>;

/** Answer of `GET /api/admin`. */
export const adminResponse = z.strictObject({ users: z.array(adminUser) });
export type AdminResponse = z.infer<typeof adminResponse>;

export const usageStats = z.strictObject({
  users: z.strictObject({ total: count, active: count, blocked: count }),
  activeUsers: z.strictObject({ day: count, week: count, month: count }),
  lists: count,
  openTasks: count,
  completedTasks: count,
  /** Exactly 7 entries, oldest first, the last one today in the requested time zone. */
  completedPerDay: z.array(z.strictObject({ date: isoDate, count })).length(7),
  features: z.strictObject({ sharing: count, myDay: count, reminders: count }),
  devices: z.strictObject({ ios: count, android: count, desktop: count, other: count }),
});
export type UsageStats = z.infer<typeof usageStats>;

/** Answer of `GET /api/admin/usage`. Feature 8 adds `health` beside `stats`. */
export const usageResponse = z.strictObject({ stats: usageStats, health: installationHealth });
export type UsageResponse = z.infer<typeof usageResponse>;

/** The four values of `session.platform` (data-model.md). */
export const devicePlatforms = ["ios", "android", "desktop", "other"] as const;
export type DevicePlatform = (typeof devicePlatforms)[number];

// Feature 7b: requests to join, invitations to Muni and the invite-only settings
// (specs/009-invite-only/contracts/admin-api.md). Every schema is strict, so a field added by
// mistake, such as a list name, fails the tests (FR-011, AD-05).

/** One open request to join, with its decision support. */
export const joinRequestItem = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  message: z.string().nullable(),
  requestedAt: z.number().int(),
  expiresAt: z.number().int(),
  /** How the person came. The list's name is never sent (AD-05). */
  via: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("list"), backerName: z.string().nullable() }),
    z.strictObject({ kind: z.literal("none") }),
  ]),
  signals: joinSignals,
  assessment: joinAssessment,
});
export type JoinRequestItem = z.infer<typeof joinRequestItem>;

/** Answer of `GET /api/admin/requests`: open requests, oldest first. */
export const adminRequestsResponse = z.strictObject({
  requests: z.array(joinRequestItem),
  /** Open requests without a backer, against the fixed limit of 10. */
  unbackedOpen: count,
});
export type AdminRequestsResponse = z.infer<typeof adminRequestsResponse>;

/**
 * Body of the actions the user limit warns about: approving a request and creating an invitation
 * to Muni (FR-024). `confirmOverLimit` goes ahead at or over the limit.
 */
export const confirmOverLimitBody = z.strictObject({ confirmOverLimit: z.boolean().optional() });
export type ConfirmOverLimitBody = z.infer<typeof confirmOverLimitBody>;

/** Body of `POST /api/admin/requests/:id/approve`. */
export const approveRequestBody = confirmOverLimitBody;
export type ApproveRequestBody = ConfirmOverLimitBody;

/** Answer of `POST /api/admin/requests/:id/approve`. */
export const approveResponse = z.strictObject({
  outcome: z.enum(["approved", "existing_account"]),
  joinedList: z.boolean(),
});
export type ApproveResponse = z.infer<typeof approveResponse>;

/** `409` when Muni is at or over its user limit and the action was not confirmed (research R13). */
export const overLimitError = z.strictObject({
  error: z.literal("over_limit"),
  users: count,
  limit: count,
});
export type OverLimitError = z.infer<typeof overLimitError>;

/** `409` when a request is no longer open, with what it is now. */
export const decidedError = z.strictObject({
  error: z.literal("decided"),
  status: z.enum(["open", "approved", "declined", "withdrawn", "expired"]),
});
export type DecidedError = z.infer<typeof decidedError>;

/** One invitation to Muni that still works. */
export const muniInvitationEntry = z.strictObject({
  id: z.uuid(),
  createdAt: z.number().int(),
  expiresAt: z.number().int(),
});
export type MuniInvitationEntry = z.infer<typeof muniInvitationEntry>;

/** Answer of `GET /api/admin/invitations`: newest first. */
export const muniInvitationListResponse = z.strictObject({
  invitations: z.array(muniInvitationEntry),
});
export type MuniInvitationListResponse = z.infer<typeof muniInvitationListResponse>;

/** Answer of `POST /api/admin/invitations`. The token is sent only here. */
export const createMuniInvitationResponse = z.strictObject({
  id: z.uuid(),
  token: invitationToken,
  expiresAt: z.number().int(),
});
export type CreateMuniInvitationResponse = z.infer<typeof createMuniInvitationResponse>;

/** The user limit: an integer from 1 to 1,000 (FR-023). */
export const userLimit = z.number().int().min(userLimitMin).max(userLimitMax);

/** Answer of `GET` and `PATCH /api/admin/settings`. */
export const installationSettings = z.strictObject({
  userLimit,
  unbackedRequests: z.boolean(),
  runBy: z.string().nullable(),
  /** Live users now, so the page can show the limit against it. */
  users: count,
});
export type InstallationSettings = z.infer<typeof installationSettings>;

/** Body of `PATCH /api/admin/settings`: at least one field. A `runBy` of null or "" clears it. */
export const updateSettingsBody = z
  .strictObject({
    userLimit: userLimit.optional(),
    unbackedRequests: z.boolean().optional(),
    runBy: runByText.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.userLimit === undefined &&
      value.unbackedRequests === undefined &&
      value.runBy === undefined
    ) {
      ctx.addIssue({
        code: "too_small",
        origin: "object",
        minimum: 1,
        inclusive: true,
        input: value,
      });
    }
  });
export type UpdateSettingsBody = z.input<typeof updateSettingsBody>;

/** The problems `POST /api/admin/alert-test` can act out (feature 8 research R12). */
export const alertTestKinds = ["replication", "late-reminder", "reminder-check", "server-errors"] as const;
export type AlertTestKind = (typeof alertTestKinds)[number];

/** Body of `POST /api/admin/alert-test`. */
export const alertTestBody = z.strictObject({ alert: z.enum(alertTestKinds) });
export type AlertTestBody = z.infer<typeof alertTestBody>;
