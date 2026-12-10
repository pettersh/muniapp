import { z } from "zod";

/** Response of `GET /api/session-status` (contracts/http-api.md). */
export const sessionStatusResponse = z.object({
  signIn: z.enum(["available", "not_configured"]),
});

export type SessionStatusResponse = z.infer<typeof sessionStatusResponse>;
