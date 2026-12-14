import { z } from "zod";

/**
 * Invitations (feature 4 contracts/http-api.md "Invitations"). The token is 32 random bytes in
 * base64url, so 43 characters without padding (data-model.md Validation "Invitation token"). It
 * travels only in request bodies and the link's fragment, never in a URL the server sees.
 */
export const invitationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Body of `POST /api/invitations/lookup`, `/accept` and `/decline`. */
export const invitationTokenBody = z.strictObject({ token: invitationToken });
export type InvitationTokenBody = z.infer<typeof invitationTokenBody>;

/** Answer of `POST /api/lists/:listId/invitations`. The token is returned only here. */
export const createInvitationResponse = z.object({
  id: z.string(),
  token: invitationToken,
  expiresAt: z.number().int(),
});
export type CreateInvitationResponse = z.infer<typeof createInvitationResponse>;

/** One active invitation, as the owner sees it. */
export const invitationEntry = z.object({
  id: z.string(),
  createdAt: z.number().int(),
  expiresAt: z.number().int(),
});
export type InvitationEntry = z.infer<typeof invitationEntry>;

/** Answer of `GET /api/lists/:listId/invitations`: active invitations, newest first. */
export const invitationListResponse = z.object({ invitations: z.array(invitationEntry) });
export type InvitationListResponse = z.infer<typeof invitationListResponse>;

/** Answer of `POST /api/invitations/lookup`. */
export const invitationLookupResponse = z.discriminatedUnion("status", [
  z.object({ status: z.literal("valid"), listName: z.string(), inviterName: z.string() }),
  z.object({ status: z.literal("member"), listId: z.string() }),
  z.object({ status: z.literal("unavailable") }),
]);
export type InvitationLookupResponse = z.infer<typeof invitationLookupResponse>;

/**
 * Answer of `POST /api/invitations/accept` when it succeeds or the user is already a member. A link
 * that no longer works is `409 { error: "unavailable" }`.
 */
export const invitationAcceptResponse = z.union([
  z.object({ status: z.literal("member"), listId: z.string() }),
  z.object({ listId: z.string() }),
]);
export type InvitationAcceptResponse = z.infer<typeof invitationAcceptResponse>;

/** Answer of `POST /api/invitations/decline`. */
export const invitationDeclineResponse = z.object({ accountDeleted: z.boolean() });
export type InvitationDeclineResponse = z.infer<typeof invitationDeclineResponse>;
