import { z } from "zod";
import { taskRow } from "./sync.js";

/** Query of `GET /api/lists/:listId/completed` (contracts/sync-api.md). */
export const completedQuery = z.object({
  before: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Answer of `GET /api/lists/:listId/completed`: older completed tasks, newest first. */
export const completedPage = z.object({
  tasks: z.array(taskRow),
  next: z.string().optional(),
});

export type CompletedPage = z.infer<typeof completedPage>;

/**
 * The cursor for `before`: the `completed_at` and ID of the last task shown, in base64url. The app
 * makes the first one from the oldest completed task on the device, so the server's pages start
 * where the device's tasks end, whatever the device's clock says.
 */
export function encodeCompletedCursor(completedAt: number, id: string): string {
  const text = `${completedAt}|${id}`;
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCompletedCursor(cursor: string): { completedAt: number; id: string } | null {
  try {
    const binary = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    const text = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    const [time, id] = text.split("|");
    const completedAt = Number(time);
    if (!id || !Number.isSafeInteger(completedAt)) return null;
    return { completedAt, id };
  } catch {
    return null;
  }
}
