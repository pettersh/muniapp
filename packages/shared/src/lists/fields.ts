import { z } from "zod";

/**
 * Field rules for lists and tasks (data-model.md "Validation"). The app uses them before it stores
 * a change, and the server before it applies one (SV-04, FR-038). Lengths are counted in code
 * points, so an emoji counts as one.
 */

export const listNameMaxLength = 100;
export const taskTitleMaxLength = 255;

const codePoints = (value: string) => [...value].length;

/** Spaces at the start and end are removed (FR-006). */
export function normalizeListName(value: string): string {
  return value.trim();
}

const lineBreaks = new RegExp("\\r\\n|[\\r\\n\\u2028\\u2029]", "g");

/** Line breaks become spaces, then spaces at the start and end are removed (FR-008). */
export function normalizeTaskTitle(value: string): string {
  return value.replace(lineBreaks, " ").trim();
}

function boundedText(normalize: (value: string) => string, maximum: number) {
  return z
    .string()
    .transform(normalize)
    .superRefine((value, ctx) => {
      if (value.length === 0) {
        ctx.addIssue({
          code: "too_small",
          origin: "string",
          minimum: 1,
          inclusive: true,
          input: value,
        });
      } else if (codePoints(value) > maximum) {
        ctx.addIssue({ code: "too_big", origin: "string", maximum, inclusive: true, input: value });
      }
    });
}

/** data-model.md `List.name`: trimmed, 1–100 code points. */
export const listName = boundedText(normalizeListName, listNameMaxLength);

/** data-model.md `Task.title`: line breaks to spaces, trimmed, 1–255 code points. */
export const taskTitle = boundedText(normalizeTaskTitle, taskTitleMaxLength);

/** Why a name or title was refused, for the app's messages. */
export type TextProblem = "empty" | "tooLong";

export function textProblem(error: z.ZodError): TextProblem {
  return error.issues.some((issue) => issue.code === "too_big") ? "tooLong" : "empty";
}

/** Whether `YYYY-MM-DD` names a real calendar date (no 30 February). */
export function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** data-model.md `Task.due_date`: a calendar date without a time (research R16). */
export const dueDate = z.string().refine(isCalendarDate, { message: "Not a calendar date" });

/** data-model.md `Membership.task_sort` (UX-05). */
export const taskSorts = ["manual", "alphabetical", "due_date", "important"] as const;
export const taskSort = z.enum(taskSorts);
export type TaskSort = z.infer<typeof taskSort>;

/**
 * data-model.md `Task.sort_key`: a key from `fractional-indexing` (research R7), whose digits are
 * 0-9, A-Z and a-z.
 */
export const sortKey = z.string().regex(/^[0-9A-Za-z]{1,64}$/);

/** IDs are UUIDs made in the app (ADR-011). */
export const uuid = z.uuid();
