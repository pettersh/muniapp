import {
  createInvitationResponse,
  invitationAcceptResponse,
  invitationDeclineResponse,
  invitationListResponse,
  invitationLookupResponse,
  invitationToken,
  type CreateInvitationResponse,
  type InvitationEntry,
  type InvitationLookupResponse,
} from "@muni/shared";
import { api, ApiError, OfflineError } from "../api";
import { allTables, db } from "./db";
import { markListLeft } from "./events";
import { syncNow } from "./sync";

/**
 * The online-only actions of feature 4 (contracts/local-store.md rule 11): they call the server
 * directly, never the outbox, because the server must decide at once who may see a list. Offline, or
 * on a network failure, they change nothing on the device and say a connection is needed.
 */

export type Failure = "offline" | "notSynced" | "unavailable" | "failed";
export type Outcome<T> = { ok: true; value: T } | { ok: false; reason: Failure };

export async function call<T>(work: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof OfflineError) return { ok: false, reason: "offline" };
    if (error instanceof ApiError && error.status >= 502 && error.status <= 504) {
      return { ok: false, reason: "offline" };
    }
    if (error instanceof ApiError && error.status === 409)
      return { ok: false, reason: "unavailable" };
    return { ok: false, reason: "failed" };
  }
}

// The pending invitation (contracts/local-store.md "Pending invitation"): the token from
// `/invite#<token>`, kept in this tab while the person signs in. Never written to Dexie or logged.

export const invitationKey = "muni.invitation";

export function pendingInvitation(): string | null {
  try {
    const value = sessionStorage.getItem(invitationKey);
    return value && invitationToken.safeParse(value).success ? value : null;
  } catch {
    return null;
  }
}

export function setPendingInvitation(token: string): void {
  try {
    sessionStorage.setItem(invitationKey, token);
  } catch {
    // Without storage the invitation still works while the page stays open.
  }
}

export function clearPendingInvitation(): void {
  try {
    sessionStorage.removeItem(invitationKey);
  } catch {
    // Nothing to remove.
  }
}

/**
 * Creates an invitation for a list. Refused while the list's creation still waits in the outbox,
 * since the server does not know the list yet (FR-002).
 */
export async function createInvitation(listId: string): Promise<Outcome<CreateInvitationResponse>> {
  const waiting = await db.outbox
    .where("rowKey")
    .equals(`list:${listId}`)
    .filter((entry) => entry.change.type === "list.create")
    .count();
  if (waiting > 0) return { ok: false, reason: "notSynced" };
  return call(async () =>
    createInvitationResponse.parse(
      await api(`/api/lists/${listId}/invitations`, { method: "POST", json: {} }),
    ),
  );
}

export function lookupInvitation(token: string): Promise<Outcome<InvitationLookupResponse>> {
  return call(async () =>
    invitationLookupResponse.parse(
      await api("/api/invitations/lookup", { method: "POST", json: { token } }),
    ),
  );
}

/** Joins the list, then syncs at once so the list is on the device (rule 11). */
export async function acceptInvitation(
  token: string,
): Promise<Outcome<{ listId: string; alreadyMember: boolean }>> {
  const result = await call(async () =>
    invitationAcceptResponse.parse(
      await api("/api/invitations/accept", { method: "POST", json: { token } }),
    ),
  );
  if (!result.ok) return result;
  await syncNow();
  return {
    ok: true,
    value: { listId: result.value.listId, alreadyMember: "status" in result.value },
  };
}

export function declineInvitation(token: string): Promise<Outcome<{ accountDeleted: boolean }>> {
  return call(async () =>
    invitationDeclineResponse.parse(
      await api("/api/invitations/decline", {
        method: "POST",
        json: { token },
        redirectOnUnauthorized: false,
      }),
    ),
  );
}

/** The working invitations of a list, newest first: for the owner, online only. */
export function listInvitations(listId: string): Promise<Outcome<InvitationEntry[]>> {
  return call(
    async () =>
      invitationListResponse.parse(await api(`/api/lists/${listId}/invitations`)).invitations,
  );
}

export function revokeInvitation(listId: string, invitationId: string): Promise<Outcome<null>> {
  return call(async () => {
    await api(`/api/lists/${listId}/invitations/${invitationId}`, { method: "DELETE" });
    return null;
  });
}

/** Removes an editor from the list (SH-06). */
export async function removeMember(listId: string, userId: string): Promise<Outcome<null>> {
  const result = await call(async () => {
    await api(`/api/lists/${listId}/members/${userId}`, { method: "DELETE" });
    return null;
  });
  if (result.ok) void syncNow();
  return result;
}

/** Makes another member the owner (FR-017). */
export async function transferOwnership(listId: string, userId: string): Promise<Outcome<null>> {
  const result = await call(async () => {
    await api(`/api/lists/${listId}/owner`, { method: "PUT", json: { userId } });
    return null;
  });
  if (result.ok) void syncNow();
  return result;
}

/**
 * Leaves the list (SH-07). On success the list, its tasks, memberships and waiting changes leave
 * the device at once, without waiting for the pull (rule 11), and a sync starts.
 */
export async function leaveList(listId: string): Promise<Outcome<null>> {
  const result = await call(async () => {
    await api(`/api/lists/${listId}/leave`, { method: "POST", json: {} });
    return null;
  });
  if (!result.ok) return result;
  await removeListFromDevice(listId);
  void syncNow();
  return result;
}

/** Removes a list with its tasks, memberships and waiting changes from the device. */
export async function removeListFromDevice(listId: string): Promise<void> {
  markListLeft(listId);
  await db.transaction("rw", allTables(), async () => {
    const taskIds = await db.tasks.where("listId").equals(listId).primaryKeys();
    await db.lists.delete(listId);
    await db.tasks.where("listId").equals(listId).delete();
    await db.memberships.where("listId").equals(listId).delete();
    const rowKeys = [`list:${listId}`, ...taskIds.map((id) => `task:${id}`)];
    await db.outbox.where("rowKey").anyOf(rowKeys).delete();
  });
}
