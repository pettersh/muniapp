import { z } from "zod";

/**
 * The page to return to after sign-in (data-model.md SignInHandoff.returnTo). It must be a path in
 * the app: starting with `/` and not `//` or `/\`. Anything else falls back to `/`.
 */
export const returnTo = z
  .unknown()
  .transform((value) =>
    typeof value === "string" &&
    value.length <= 2000 &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\")
      ? value
      : "/",
  );

/** Body of `POST /api/auth/handoff/start` (contracts/http-api.md). */
export const handoffStartRequest = z.object({ returnTo: returnTo.optional() }).transform((v) => ({
  returnTo: v.returnTo ?? "/",
}));

export type HandoffStartRequest = z.input<typeof handoffStartRequest>;

export const handoffStartResponse = z.object({ handoffId: z.string() });

export type HandoffStartResponse = z.infer<typeof handoffStartResponse>;

export const handoffStatusResponse = z.object({
  state: z.enum(["waiting", "code_needed", "none"]),
});

export type HandoffStatusResponse = z.infer<typeof handoffStatusResponse>;

/** Body of `POST /api/auth/handoff/redeem`: exactly 6 digits. */
export const handoffRedeemRequest = z.object({ code: z.string().regex(/^\d{6}$/) });

export type HandoffRedeemRequest = z.infer<typeof handoffRedeemRequest>;
