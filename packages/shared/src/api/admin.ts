import { z } from "zod";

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
export const usageResponse = z.strictObject({ stats: usageStats });
export type UsageResponse = z.infer<typeof usageResponse>;

/** The four values of `session.platform` (data-model.md). */
export const devicePlatforms = ["ios", "android", "desktop", "other"] as const;
export type DevicePlatform = (typeof devicePlatforms)[number];
