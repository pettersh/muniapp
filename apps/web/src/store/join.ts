import {
  invitationToken,
  joinAcceptResponse,
  joinNotAllowed,
  joinState,
  type JoinState,
} from "@muni/shared";
import { api, ApiError, OfflineError } from "../api";

/**
 * The calls of a person without an account (feature 7b contracts/join-api.md). They never use the
 * outbox: the server decides at once, and each needs a connection (FR-033). A 401 here means "no
 * join pass", not an expired session, so it never sends the person to the sign-in page.
 */

export type JoinResult =
  | { kind: "state"; state: JoinState }
  | { kind: "noPass" }
  | { kind: "offline" }
  | { kind: "failed" };

function failure(error: unknown): JoinResult {
  if (error instanceof OfflineError) return { kind: "offline" };
  if (error instanceof ApiError && error.status === 401) return { kind: "noPass" };
  if (error instanceof ApiError && error.status >= 502 && error.status <= 504) {
    return { kind: "offline" };
  }
  return { kind: "failed" };
}

/** The state of the person: ask, waiting, declined, welcome and so on. */
export async function getJoinState(): Promise<JoinResult> {
  try {
    const state = joinState.parse(await api("/api/join", { redirectOnUnauthorized: false }));
    return { kind: "state", state };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Asks to join. A `409 not_allowed` answers with the state as it is now, so the page can show what
 * changed, such as a request already waiting.
 */
export async function sendJoinRequest(message: string): Promise<JoinResult> {
  try {
    const state = joinState.parse(
      await api("/api/join/request", {
        method: "POST",
        json: message.trim() === "" ? {} : { message },
        redirectOnUnauthorized: false,
      }),
    );
    return { kind: "state", state };
  } catch (error) {
    return conflictOr(error);
  }
}

export async function withdrawJoinRequest(): Promise<JoinResult> {
  try {
    const state = joinState.parse(
      await api("/api/join/request", { method: "DELETE", redirectOnUnauthorized: false }),
    );
    return { kind: "state", state };
  } catch (error) {
    return conflictOr(error);
  }
}

function conflictOr(error: unknown): JoinResult {
  if (error instanceof ApiError && error.status === 409) {
    const parsed = joinNotAllowed.safeParse(error.body);
    if (parsed.success) return { kind: "state", state: parsed.data.state };
  }
  return failure(error);
}

/** "No thanks": clears the join pass on this device. Nothing else changes. */
export async function leaveJoin(): Promise<void> {
  try {
    await api("/api/join", { method: "DELETE", redirectOnUnauthorized: false });
  } catch {
    // Offline: the pass runs out by itself after 30 minutes.
  }
}

export type AcceptResult = "joined" | "member" | "unavailable" | "offline" | "failed";

/** Joins through the administrator's invitation to Muni; on success the person is signed in. */
export async function acceptMuniInvitation(): Promise<AcceptResult> {
  try {
    const answer = joinAcceptResponse.parse(
      await api("/api/auth/join/accept", {
        method: "POST",
        json: {},
        redirectOnUnauthorized: false,
      }),
    );
    return "ok" in answer ? "joined" : "member";
  } catch (error) {
    if (error instanceof OfflineError) return "offline";
    if (error instanceof ApiError && error.status === 409) return "unavailable";
    if (error instanceof ApiError && error.status >= 502 && error.status <= 504) return "offline";
    return "failed";
  }
}

// The pending invitation to Muni: the token from `/welcome#<token>`, kept in this tab while the
// person signs in, under its own key. Never written to Dexie or logged.

export const muniInvitationKey = "muni.muniInvitation";

export function pendingMuniInvitation(): string | null {
  try {
    const value = sessionStorage.getItem(muniInvitationKey);
    return value && invitationToken.safeParse(value).success ? value : null;
  } catch {
    return null;
  }
}

export function setPendingMuniInvitation(token: string): void {
  try {
    sessionStorage.setItem(muniInvitationKey, token);
  } catch {
    // Without storage the invitation still works while the page stays open.
  }
}

export function clearPendingMuniInvitation(): void {
  try {
    sessionStorage.removeItem(muniInvitationKey);
  } catch {
    // Nothing to remove.
  }
}
