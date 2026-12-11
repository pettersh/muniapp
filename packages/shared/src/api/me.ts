import { z } from "zod";
import { supportedLanguages } from "../i18n/index.js";

export const displayNameMaxLength = 50;

/**
 * The display name: trimmed, then 1–50 characters counted in code points, so an emoji counts as
 * one (data-model.md User.name, FR-019).
 */
export const displayName = z
  .string()
  .trim()
  .min(1)
  .superRefine((value, ctx) => {
    if ([...value].length > displayNameMaxLength) {
      ctx.addIssue({
        code: "too_big",
        origin: "string",
        maximum: displayNameMaxLength,
        inclusive: true,
        input: value,
      });
    }
  });

export const language = z.enum(supportedLanguages);

/** Response of `GET /api/me` and `PATCH /api/me` (contracts/http-api.md). */
export const meResponse = z.object({
  id: z.string(),
  displayName: z.string(),
  initials: z.string(),
  email: z.string(),
  language: language.nullable(),
  isAdmin: z.boolean(),
  /** "Confirm before deleting" (data-model.md `User.confirm_delete`, FR-014). */
  confirmDelete: z.boolean(),
});

export type MeResponse = z.infer<typeof meResponse>;

/** Body of `PATCH /api/me`. At least one field. */
export const updateMeRequest = z
  .strictObject({
    displayName: displayName.optional(),
    language: language.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.displayName === undefined && value.language === undefined) {
      ctx.addIssue({
        code: "too_small",
        origin: "object",
        minimum: 1,
        inclusive: true,
        input: value,
      });
    }
  });

export type UpdateMeRequest = z.infer<typeof updateMeRequest>;
