import { z } from "zod";

/** Response of `GET /api/version` (contracts/http-api.md). */
export const versionResponse = z.object({
  version: z.string().min(1),
});

export type VersionResponse = z.infer<typeof versionResponse>;
