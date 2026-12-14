import { z } from "zod";

/**
 * The live stream `GET /api/live` (feature 4 contracts/live-updates.md). Events say only that
 * something the user may see has changed, with the sync version; the app then pulls.
 */
export const liveEventNames = ["hello", "changed"] as const;
export type LiveEventName = (typeof liveEventNames)[number];

/** The data of a `hello` or `changed` event. */
export const liveEventData = z.object({ version: z.number().int().nonnegative() });
export type LiveEventData = z.infer<typeof liveEventData>;
