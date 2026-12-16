import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

/** One row each time the server starts (data-model.md StartRecord, FR-018). Never changed or deleted. */
export const startRecords = sqliteTable("start_records", {
  id: text("id").primaryKey(),
  startedAt: text("started_at").notNull(),
  appVersion: text("app_version").notNull(),
  revision: text("revision"),
});

export type StartRecord = typeof startRecords.$inferSelect;

// Better Auth's core tables (feature 2, data-model.md), generated with `pnpm dlx auth@latest generate`
// and extended with Muni's fields. Better Auth's schema check requires every core column, so unused
// ones such as `image` and `password` stay, and are always null.

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

/** A person with an account (data-model.md User). */
export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).default(false).notNull(),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(now)
    .$onUpdate(() => new Date())
    .notNull(),
  language: text("language"),
  /**
   * `admin`, `allowlist` or `invitation` (feature 4 data-model.md `user`); from feature 7b also
   * `request` and `muni_invitation`.
   */
  registeredVia: text("registered_via").notNull(),
  lastActiveAt: integer("last_active_at", { mode: "timestamp_ms" }),
  /** Set while the administrator has the user blocked (feature 7 data-model.md `user`). */
  blockedAt: integer("blocked_at", { mode: "timestamp_ms" }),
  /** The administrator who blocked the user; null when not blocked. */
  blockedBy: text("blocked_by").references((): AnySQLiteColumn => user.id),
  /**
   * The invitation's creator, for an account made through an invitation (AD-03); the backer of an
   * approved request, or the creator of an invitation to Muni (feature 7b research R15).
   */
  invitedBy: text("invited_by").references((): AnySQLiteColumn => user.id),
  /** Set when the account is deleted; the row then holds no personal data (feature 4 R8). */
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  /** "Confirm before deleting" (feature 3 data-model.md `User.confirm_delete`, FR-014). */
  confirmDelete: integer("confirm_delete", { mode: "boolean" }).default(true).notNull(),
});

/** One signed-in device (data-model.md Session). */
export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
    /** A coarse platform for the admin's device figure (feature 7 research R10). */
    platform: text("platform", { enum: ["ios", "android", "desktop", "other"] }),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

/** A sign-in identity at a provider (data-model.md Account). */
export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("account_userId_idx").on(table.userId),
    uniqueIndex("account_provider_account_idx").on(table.providerId, table.accountId),
  ],
);

/** Better Auth's short-lived values: here only the OAuth state (data-model.md Verification). */
export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).default(now).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(now)
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] }),
}));

/** Carries a sign-in back to the app from another cookie store (data-model.md SignInHandoff). */
export const signInHandoff = sqliteTable("sign_in_handoff", {
  id: text("id").primaryKey(),
  secretHash: text("secret_hash").notNull(),
  returnTo: text("return_to").notNull(),
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  codeHash: text("code_hash"),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  /**
   * The signed join pass for the app that started the sign-in, with `own` set (feature 7b
   * data-model.md `sign_in_handoff`). Set only when the callback refused a person without an
   * account and landed in another cookie store. Deleted with the handoff.
   */
  joinPass: text("join_pass"),
});

export type SignInHandoffRow = typeof signInHandoff.$inferSelect;

// Feature 3: lists and tasks (specs/003-lists-and-tasks-offline/data-model.md). Times are
// milliseconds since 1970, read as numbers. `version` comes from `sync_counter` (research R2).

/** A list (data-model.md `list`). */
export const list = sqliteTable(
  "list",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    color: text("color").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    version: integer("version").notNull(),
  },
  (table) => [index("list_version_idx").on(table.version)],
);

export type ListRecord = typeof list.$inferSelect;

/** A user's membership of a list, with their sort choice (data-model.md `membership`). */
export const membership = sqliteTable(
  "membership",
  {
    listId: text("list_id")
      .notNull()
      .references(() => list.id),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    role: text("role", { enum: ["owner", "editor"] }).notNull(),
    taskSort: text("task_sort", { enum: ["manual", "alphabetical", "due_date", "important"] })
      .notNull()
      .default("manual"),
    addedAt: integer("added_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    version: integer("version").notNull(),
    /**
     * Who ended the membership: the owner who removed the member, null when they left, or the
     * user's own ID when they deleted their account (feature 4 data-model.md).
     */
    removedBy: text("removed_by").references(() => user.id),
    /**
     * The version at which the membership began, or began again after it ended. A pull sends the
     * whole list to a device whose `since` is older, since the list's rows are older than the
     * membership (feature 4 data-model.md). 0 for memberships from before feature 4.
     */
    joinedVersion: integer("joined_version").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.listId, table.userId] }),
    index("membership_user_idx").on(table.userId),
    index("membership_version_idx").on(table.version),
    uniqueIndex("membership_one_owner_idx")
      .on(table.listId)
      .where(sql`role = 'owner'`),
  ],
);

export type MembershipRecord = typeof membership.$inferSelect;

/** A task in a list (data-model.md `task`). */
export const task = sqliteTable(
  "task",
  {
    id: text("id").primaryKey(),
    listId: text("list_id")
      .notNull()
      .references(() => list.id),
    title: text("title").notNull(),
    dueDate: text("due_date"),
    important: integer("important", { mode: "boolean" }).notNull().default(false),
    sortKey: text("sort_key").notNull(),
    completedAt: integer("completed_at"),
    completedBy: text("completed_by").references(() => user.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    version: integer("version").notNull(),
  },
  (table) => [
    index("task_list_version_idx").on(table.listId, table.version),
    index("task_list_completed_idx").on(table.listId, table.completedAt, table.id),
  ],
);

export type TaskRecord = typeof task.$inferSelect;

/** The one counter that gives every written row its `version` (data-model.md `sync_counter`). */
export const syncCounter = sqliteTable("sync_counter", {
  id: integer("id").primaryKey(),
  value: integer("value").notNull(),
});

/** Changes already applied, so a change sent twice is applied once (research R3). */
export const appliedChange = sqliteTable(
  "applied_change",
  {
    userId: text("user_id").notNull(),
    changeId: text("change_id").notNull(),
    outcome: text("outcome").notNull(),
    appliedAt: integer("applied_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.changeId] }),
    index("applied_change_applied_at_idx").on(table.appliedAt),
  ],
);

// Feature 4: sharing (specs/004-sharing-and-real-time/data-model.md). Neither table is synced.

/** A link that invites someone to a list. Only the token's hash is kept (research R4). */
export const invitation = sqliteTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    listId: text("list_id")
      .notNull()
      .references(() => list.id),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    revokedAt: integer("revoked_at"),
    /** The account created through this link (research R5). */
    claimedBy: text("claimed_by").references(() => user.id),
    usedAt: integer("used_at"),
    usedBy: text("used_by").references(() => user.id),
  },
  (table) => [index("invitation_list_idx").on(table.listId)],
);

export type InvitationRecord = typeof invitation.$inferSelect;

/** An address that may create an account (ADR-024). The address is cleared on removal (FR-042). */
export const allowedEmail = sqliteTable(
  "allowed_email",
  {
    id: text("id").primaryKey(),
    email: text("email"),
    addedBy: text("added_by")
      .notNull()
      .references(() => user.id),
    addedAt: integer("added_at").notNull(),
    removedBy: text("removed_by").references(() => user.id),
    deletedAt: integer("deleted_at"),
  },
  (table) => [
    uniqueIndex("allowed_email_email_idx")
      .on(table.email)
      .where(sql`deleted_at IS NULL`),
  ],
);

// Feature 5: My Day (specs/006-my-day/data-model.md).

/**
 * One task in one user's My Day, reused across days (research R1). `date` is the device's local
 * date the task was added for; an entry whose date is not today is "cleared" (MD-05). Synced only
 * to its owner (MD-06).
 */
export const myDayItem = sqliteTable(
  "my_day_item",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    taskId: text("task_id")
      .notNull()
      .references(() => task.id),
    date: text("date").notNull(),
    addedAt: integer("added_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    version: integer("version").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.taskId] }),
    index("my_day_item_user_version_idx").on(table.userId, table.version),
  ],
);

export type MyDayItemRecord = typeof myDayItem.$inferSelect;

// Feature 6: reminders and push notifications (specs/007-reminders-and-push/data-model.md).

/**
 * One user's reminder on one task (feature 6 data-model.md `reminder`). Synced only to its owner,
 * like `my_day_item`. `claimed_at` is the sender's, and never leaves the server (research R6).
 */
export const reminder = sqliteTable(
  "reminder",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    taskId: text("task_id")
      .notNull()
      .references(() => task.id),
    remindAt: integer("remind_at").notNull(),
    outcome: text("outcome", { enum: ["sent", "missed", "skipped"] }),
    outcomeAt: integer("outcome_at"),
    claimedAt: integer("claimed_at"),
    updatedAt: integer("updated_at").notNull(),
    deletedAt: integer("deleted_at"),
    version: integer("version").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.taskId] }),
    index("reminder_user_version_idx").on(table.userId, table.version),
    // The sender's check every minute reads only waiting reminders (research R6, step 2).
    index("reminder_due_idx")
      .on(table.remindAt)
      .where(sql`outcome IS NULL AND deleted_at IS NULL AND claimed_at IS NULL`),
  ],
);

export type ReminderRecord = typeof reminder.$inferSelect;

/**
 * One device where a user has turned notifications on (feature 6 data-model.md
 * `push_subscription`). Never synced, never in an answer, never logged. Deleted with the session
 * that turned notifications on, so signing out ends the device's notifications (research R9).
 */
export const pushSubscription = sqliteTable(
  "push_subscription",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    sessionId: text("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    /** The push service's address for the device. A secret: never logged. */
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** `nb` or `en`: the device's language when it subscribed (FR-036). */
    language: text("language", { enum: ["nb", "en"] }).notNull(),
    /** The fingerprint of the VAPID public key the device subscribed with (research R9). */
    vapidKey: text("vapid_key").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("push_subscription_user_idx").on(table.userId)],
);

export type PushSubscriptionRecord = typeof pushSubscription.$inferSelect;

// Feature 7: the admin page (specs/008-admin-page/data-model.md).

/** One period a user was blocked. Never synced, never logged (data-model.md `user_block`). */
export const userBlock = sqliteTable(
  "user_block",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    blockedAt: integer("blocked_at", { mode: "timestamp_ms" }).notNull(),
    blockedBy: text("blocked_by")
      .notNull()
      .references(() => user.id),
    unblockedAt: integer("unblocked_at", { mode: "timestamp_ms" }),
    unblockedBy: text("unblocked_by").references(() => user.id),
  },
  (table) => [
    index("user_block_user_idx").on(table.userId),
    uniqueIndex("user_block_open_idx")
      .on(table.userId)
      .where(sql`unblocked_at IS NULL`),
  ],
);

export type UserBlockRow = typeof userBlock.$inferSelect;

// Feature 7b: invite only and requests to join (specs/009-invite-only/data-model.md). None of these
// tables is synced, and none of their rows is logged.

/** The states of a request to join. */
export const joinRequestStatuses = [
  "open",
  "approved",
  "declined",
  "withdrawn",
  "expired",
] as const;
export type JoinRequestStatus = (typeof joinRequestStatuses)[number];

/**
 * A request to join (data-model.md `join_request`). The personal data is cleared when the request
 * leaves `open`; the fingerprint is kept 30 days after a decline or expiry (FR-016).
 */
export const joinRequest = sqliteTable(
  "join_request",
  {
    id: text("id").primaryKey(),
    status: text("status", { enum: joinRequestStatuses }).notNull(),
    name: text("name"),
    email: text("email"),
    provider: text("provider"),
    externalId: text("external_id"),
    identityFingerprint: text("identity_fingerprint"),
    message: text("message"),
    invitationId: text("invitation_id").references(() => invitation.id),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    decidedAt: integer("decided_at"),
    decidedBy: text("decided_by").references(() => user.id),
    userId: text("user_id").references(() => user.id),
  },
  (table) => [
    uniqueIndex("join_request_open_identity_idx")
      .on(table.identityFingerprint)
      .where(sql`status = 'open'`),
    index("join_request_identity_idx").on(table.identityFingerprint),
    index("join_request_status_idx").on(table.status, table.createdAt),
    index("join_request_invitation_idx").on(table.invitationId),
  ],
);

export type JoinRequestRow = typeof joinRequest.$inferSelect;

/** The administrator's invitation to Muni, not tied to a list (data-model.md `muni_invitation`). */
export const muniInvitation = sqliteTable("muni_invitation", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  revokedAt: integer("revoked_at"),
  usedAt: integer("used_at"),
  usedBy: text("used_by").references(() => user.id),
});

export type MuniInvitationRow = typeof muniInvitation.$inferSelect;

/** The administrator's settings for invite only, in exactly one row (data-model.md). */
export const installationSettings = sqliteTable(
  "installation_settings",
  {
    id: integer("id").primaryKey(),
    userLimit: integer("user_limit").notNull(),
    unbackedRequests: integer("unbacked_requests", { mode: "boolean" }).notNull(),
    runBy: text("run_by"),
    updatedAt: integer("updated_at").notNull(),
    updatedBy: text("updated_by").references(() => user.id),
  },
  (table) => [check("installation_settings_one_row", sql`${table.id} = 1`)],
);

export type InstallationSettingsRow = typeof installationSettings.$inferSelect;
