import { z } from "zod";

/**
 * Body of `DELETE /api/me` (data-model.md Validation "Delete account body"): exactly
 * `{ "confirm": true }`, so an account is never deleted by an empty or mistaken request.
 */
export const deleteAccountBody = z.strictObject({ confirm: z.literal(true) });
export type DeleteAccountBody = z.infer<typeof deleteAccountBody>;
