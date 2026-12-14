import { deleteAccountBody, sessionStatusResponse } from "@muni/shared";
import { api } from "../api";
import { getMeta, resetDatabase } from "./db";
import { stopLive } from "./live";
import { call, type Outcome } from "./sharing";
import { idle, stopSync } from "./sync";

/**
 * After a `401`: whether the device's user deleted their account, on this device or another
 * (feature 4 contracts/local-store.md "The account is gone", FR-036). False when it cannot tell,
 * so the outbox is kept and the user is asked to sign in, as for an expired session.
 */
export async function accountIsGone(): Promise<boolean> {
  try {
    const userId = await getMeta("userId");
    if (!userId) return false;
    const answer = sessionStatusResponse.parse(
      await api(`/api/session-status?user=${encodeURIComponent(userId)}`, {
        redirectOnUnauthorized: false,
      }),
    );
    return answer.account === "deleted";
  } catch {
    return false;
  }
}

/** Removes everything of a deleted account from the device: lists, tasks and waiting changes. */
export async function forgetAccount(): Promise<void> {
  stopLive();
  stopSync();
  await idle();
  await resetDatabase().catch(() => undefined);
}

/** Deletes the user's own account (FR-032). Needs a connection; the caller then forgets it. */
export async function deleteAccount(): Promise<Outcome<null>> {
  return call(async () => {
    await api("/api/me", {
      method: "DELETE",
      json: deleteAccountBody.parse({ confirm: true }),
      redirectOnUnauthorized: false,
    });
    return null;
  });
}
