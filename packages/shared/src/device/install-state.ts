import { z } from "zod";

/**
 * What the device remembers about installing, in `localStorage` under `muni.install` (feature 8
 * data-model.md, Install prompt state). Read with `safeParse` inside `try`: a value that does not
 * parse counts as absent.
 */
export const installState = z.object({
  /** When the install card on the home page was last closed (ms). */
  cardClosedAt: z.number().optional(),
  /** When the iPhone guide was last closed (ms). */
  guideClosedAt: z.number().optional(),
});
export type InstallState = z.infer<typeof installState>;
