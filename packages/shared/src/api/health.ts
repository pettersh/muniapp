import { z } from "zod";

export const healthStatus = z.enum(["ok", "starting", "drained"]);

export type HealthStatus = z.infer<typeof healthStatus>;

/** Response of `GET /health`, in both `200` and `503` (contracts/http-api.md). */
export const healthResponse = z.strictObject({
  status: healthStatus,
  version: z.string().min(1),
  checks: z.strictObject({
    restored: z.boolean(),
    writable: z.boolean(),
    writerLease: z.boolean(),
    replicating: z.boolean(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponse>;
