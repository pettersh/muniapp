import { z } from "zod";

/** The longest address on the allowlist (data-model.md `allowed_email.email`). */
export const allowlistEmailMaxLength = 254;

/**
 * An address on the allowlist (ADR-024, data-model.md Validation "Allowlist address"): trimmed and
 * lower-cased, then a valid email address of at most 254 characters.
 */
export const allowlistEmail = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.email().max(allowlistEmailMaxLength));

/**
 * Body of `POST /api/admin/allowlist`. `confirmOverLimit` goes ahead when Muni is at its user limit
 * (feature 7b FR-024); without it the server answers `409 over_limit` then.
 */
export const addAllowlistBody = z.strictObject({
  email: allowlistEmail,
  confirmOverLimit: z.boolean().optional(),
});
export type AddAllowlistBody = z.infer<typeof addAllowlistBody>;

/** One address on the allowlist. */
export const allowlistEntry = z.object({
  id: z.string(),
  email: z.string(),
  addedAt: z.number().int(),
});
export type AllowlistEntry = z.infer<typeof allowlistEntry>;

/** Answer of `GET /api/admin/allowlist`, sorted by address. */
export const allowlistResponse = z.object({ entries: z.array(allowlistEntry) });
export type AllowlistResponse = z.infer<typeof allowlistResponse>;
