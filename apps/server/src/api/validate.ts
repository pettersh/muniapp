import type { Context } from "hono";
import type { z } from "zod";

/**
 * Reads a JSON body and validates it with a shared schema (research R14, SV-04). A refusal is
 * `400 { error: "invalid", issues: [{ path, code }] }`, and never echoes the input.
 */
export async function validateJson<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<{ ok: true; data: z.output<T> } | { ok: false; response: Response }> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return {
      ok: false,
      response: c.json({ error: "invalid", issues: [{ path: "", code: "invalid_json" }] }, 400),
    };
  }
  return validateValue(c, schema, body);
}

/** Like `validateJson`, for a body that may be left out: an empty body is `{}`. */
export async function validateOptionalJson<T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<{ ok: true; data: z.output<T> } | { ok: false; response: Response }> {
  const raw = await c.req.text();
  let body: unknown = {};
  if (raw.trim() !== "") {
    try {
      body = JSON.parse(raw);
    } catch {
      return {
        ok: false,
        response: c.json({ error: "invalid", issues: [{ path: "", code: "invalid_json" }] }, 400),
      };
    }
  }
  return validateValue(c, schema, body);
}

/** Validates a value already read from the body, with the same answers as `validateJson`. */
export function validateValue<T extends z.ZodType>(
  c: Context,
  schema: T,
  body: unknown,
): { ok: true; data: z.output<T> } | { ok: false; response: Response } {
  const result = schema.safeParse(body);
  if (result.success) return { ok: true, data: result.data };
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    code: issue.code,
  }));
  return { ok: false, response: c.json({ error: "invalid", issues }, 400) };
}
