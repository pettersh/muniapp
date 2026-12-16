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

/** The longest picture kept: 64 KB as a data URL (feature 3b data-model.md `user.image`). */
export const profilePictureMaxLength = 65_536;

/**
 * The user's own picture from Microsoft, as a JPEG or PNG data URL of at most 64 KB (ADR-025,
 * feature 3b research R3). Anything else is not kept.
 */
export const profilePicture = z
  .string()
  .max(profilePictureMaxLength)
  .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/);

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
  /**
   * The user's picture, or null: initials are shown then (feature 3b contracts/me-api.md). Only
   * ever sent to the user themselves. A `me` stored on the device before 3b has none.
   */
  picture: profilePicture.nullable().default(null),
  /**
   * Open requests to join that have not run out, for the administrator; null for everyone else
   * (feature 7b contracts/join-api.md). A `me` stored before 7b has none.
   */
  openJoinRequests: z.number().int().nonnegative().nullable().default(null),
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
