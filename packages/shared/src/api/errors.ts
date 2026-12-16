import { z } from "zod";

/** Error codes in API error bodies (contracts/http-api.md, "Shared rules"). */
export const apiErrorCodes = [
  "not_signed_in",
  "forbidden",
  "invalid",
  "invalid_origin",
  "unsupported_media_type",
  "sign_in_not_configured",
  "unavailable",
  "not_found",
] as const;

export type ApiErrorCode = (typeof apiErrorCodes)[number];

/** A refusal. Never echoes the input. */
export const apiError = z.object({
  error: z.string(),
  issues: z.array(z.object({ path: z.string(), code: z.string() })).optional(),
  attemptsLeft: z.number().int().optional(),
});

export type ApiError = z.infer<typeof apiError>;

/**
 * Sign-in error codes that the sign-in page has its own message for (contracts/http-api.md,
 * "Error codes"). Better Auth's other codes show the generic message.
 */
export const signInErrorCodes = [
  "not_invited",
  "personal_accounts_only",
  "email_not_found",
  "access_denied",
  "state_not_found",
  "state_mismatch",
  "invalid_code",
  "handoff_expired",
  "wrong_code",
  "unavailable",
  "invitation_used",
  "account_blocked",
  "join_needed",
] as const;

export type SignInErrorCode = (typeof signInErrorCodes)[number];

/** The codes that mean the sign-in took too long or was interrupted. */
const interruptedCodes: readonly string[] = [
  "state_not_found",
  "state_mismatch",
  "invalid_code",
  "handoff_expired",
];

/** The translation key for a sign-in error code from `?error=`. Unknown codes get the generic text. */
export function signInErrorMessageKey(
  code: string,
):
  | "signIn.error.notInvited"
  | "signIn.error.personalAccountsOnly"
  | "signIn.error.emailNotFound"
  | "signIn.error.cancelled"
  | "signIn.error.invitationUsed"
  | "signIn.error.blocked"
  | "signIn.error.interrupted"
  | "signIn.error.unavailable"
  | "signIn.error.generic" {
  // `join_needed` sends the sign-in page on to `/join`; the text is only a fallback (feature 7b).
  if (code === "not_invited" || code === "join_needed") return "signIn.error.notInvited";
  if (code === "personal_accounts_only") return "signIn.error.personalAccountsOnly";
  if (code === "email_not_found") return "signIn.error.emailNotFound";
  if (code === "access_denied") return "signIn.error.cancelled";
  if (code === "invitation_used") return "signIn.error.invitationUsed";
  if (code === "account_blocked") return "signIn.error.blocked";
  if (code === "unavailable" || code === "sign_in_not_configured")
    return "signIn.error.unavailable";
  if (interruptedCodes.includes(code)) return "signIn.error.interrupted";
  return "signIn.error.generic";
}
