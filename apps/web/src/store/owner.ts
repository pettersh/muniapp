import type { MeResponse } from "@muni/shared";
import { db, getMeta, resetDatabase, setMeta } from "./db";

/**
 * Who owns the device's copy (contracts/local-store.md rule 7, FR-035). The copy is used only for
 * the user `GET /api/me` returned; another user's sign-in deletes it first, so nothing of one user
 * is shown to or sent as another.
 */
export async function claimLocalCopy(me: MeResponse): Promise<void> {
  const owner = await getMeta("userId");
  if (owner !== undefined && owner !== me.id) await resetDatabase();
  await db.transaction("rw", db.meta, async () => {
    await setMeta("userId", me.id);
    await setMeta("me", me);
  });
}

/** The user from the last `GET /api/me`, so the app can start offline (research R5). */
export async function storedMe(): Promise<MeResponse | null> {
  try {
    const [userId, me] = [await getMeta("userId"), await getMeta("me")];
    return me && me.id === userId ? me : null;
  } catch {
    return null;
  }
}

/** Signing out removes the user's lists, tasks and waiting changes from the device. */
export async function signOutLocal(): Promise<void> {
  await resetDatabase();
}
