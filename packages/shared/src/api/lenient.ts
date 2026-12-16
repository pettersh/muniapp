import type { z } from "zod";

/**
 * A copy of a reply schema whose objects drop fields they do not know, at every depth, instead of
 * failing. Everything else is kept: types, lengths, refinements and union variants.
 *
 * The reply schemas of the admin and health pages are strict, so that a field the server adds by
 * mistake, such as an email address or a list name, fails the server's tests (FR-017, FR-027).
 * The web app reads replies through this copy instead: a tab that still runs an older version
 * keeps working when a newer server adds a field (feature 8, the first deploy of `health`).
 */
export function lenient<T extends z.ZodType>(schema: T): T {
  return loosen(schema) as T;
}

function loosen(schema: z.ZodType): z.ZodType {
  const def = schema._zod.def as unknown as Record<string, unknown> & { type: string };
  const clone = (changes: Record<string, unknown>) =>
    schema.clone({ ...def, ...changes } as unknown as typeof schema._zod.def);
  switch (def.type) {
    case "object": {
      const shape: Record<string, z.ZodType> = {};
      for (const [key, value] of Object.entries(def.shape as Record<string, z.ZodType>)) {
        shape[key] = loosen(value);
      }
      // Without a catchall an object strips the fields it does not know.
      return clone({ shape, catchall: undefined });
    }
    case "array":
      return clone({ element: loosen(def.element as z.ZodType) });
    case "nullable":
    case "optional":
    case "default":
    case "readonly":
    case "catch":
      return clone({ innerType: loosen(def.innerType as z.ZodType) });
    case "union":
      return clone({ options: (def.options as z.ZodType[]).map(loosen) });
    case "intersection":
      return clone({ left: loosen(def.left as z.ZodType), right: loosen(def.right as z.ZodType) });
    case "pipe":
      return clone({ in: loosen(def.in as z.ZodType), out: loosen(def.out as z.ZodType) });
    default:
      return schema;
  }
}
