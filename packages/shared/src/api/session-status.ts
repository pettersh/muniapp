import { z } from "zod";

/** Response of `GET /api/session-status` (contracts/http-api.md). */
export const sessionStatusResponse = z.object({
  signIn: z.enum(["available", "not_configured"]),
  /**
   * Set when `?user=<id>` names an account that has been deleted, so a device can delete its copy
   * (feature 4 FR-036). Absent otherwise.
   */
  account: z.literal("deleted").optional(),
});

export type SessionStatusResponse = z.infer<typeof sessionStatusResponse>;
