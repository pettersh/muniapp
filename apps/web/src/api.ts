import {
  aboutResponse,
  adminRequestsResponse,
  adminResponse,
  adminUser,
  allowlistEntry,
  allowlistResponse,
  approveResponse,
  createMuniInvitationResponse,
  installationSettings,
  lenient,
  muniInvitationListResponse,
  usageResponse,
  type AboutResponse,
  type AdminRequestsResponse,
  type AdminResponse,
  type AdminUser,
  type AllowlistEntry,
  type ApproveResponse,
  type CreateMuniInvitationResponse,
  type InstallationSettings,
  type MuniInvitationEntry,
  type UpdateSettingsBody,
  type UsageResponse,
} from "@muni/shared";
import { useSyncExternalStore } from "react";

/**
 * The strict reply schemas, read leniently: a field a newer server adds is dropped, not an error,
 * so a tab that still runs an older version keeps working after a deploy (see `lenient`).
 */
const reply = {
  aboutResponse: lenient(aboutResponse),
  adminRequestsResponse: lenient(adminRequestsResponse),
  adminResponse: lenient(adminResponse),
  adminUser: lenient(adminUser),
  approveResponse: lenient(approveResponse),
  createMuniInvitationResponse: lenient(createMuniInvitationResponse),
  installationSettings: lenient(installationSettings),
  muniInvitationListResponse: lenient(muniInvitationListResponse),
  usageResponse: lenient(usageResponse),
};

/** The request failed before reaching the server: the device is offline (research R15). */
export class OfflineError extends Error {
  override name = "OfflineError";
}

/** The server answered with an error status. `body` is the parsed JSON body, if any. */
export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly body: { error?: string; attemptsLeft?: number; [key: string]: unknown } | null,
  ) {
    super(`API answered ${status}`);
  }
}

// The offline state, shown by the offline notice. A request that reaches the server clears it.
let offline = false;
const listeners = new Set<() => void>();

function setOffline(value: boolean) {
  if (offline === value) return;
  offline = value;
  for (const listener of listeners) listener();
}

export function useOffline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => offline,
  );
}

/** For tests. */
export function resetOffline(): void {
  setOffline(false);
}

let onUnauthorized: (() => void) | null = null;

/** Called on a 401, which sends the user to `/sign-in?next=<path>`. The app sets it. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  json?: unknown;
  /** Set false where a 401 is an answer, not a reason to leave the page. */
  redirectOnUnauthorized?: boolean;
}

/**
 * Calls the server's API with JSON. A network failure is reported as offline and never signs the
 * user out. A 401 sends the user to the sign-in page.
 */
export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", json, redirectOnUnauthorized = true } = options;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers:
        json === undefined
          ? { accept: "application/json" }
          : {
              accept: "application/json",
              "content-type": "application/json",
            },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
  } catch {
    setOffline(true);
    throw new OfflineError("No connection");
  }
  // A gateway answering for a server it cannot reach counts as offline (research R11).
  setOffline(response.status >= 502 && response.status <= 504);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && redirectOnUnauthorized) onUnauthorized?.();
    throw new ApiError(response.status, body as ApiError["body"]);
  }
  return body as T;
}

/**
 * Sends a batch of error reports (feature 8 US8). Gives the answer's status, and throws only when
 * there was no connection. It never calls `setOffline`, never signs anyone out, and never reads the
 * body: error reporting must not change what the user sees.
 */
export async function postClientErrors(reports: unknown[]): Promise<number> {
  const response = await fetch("/api/client-errors", {
    method: "POST",
    credentials: "same-origin",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ reports }),
    keepalive: true,
  });
  return response.status;
}

/** Leaving the app for Microsoft's sign-in page. An object, so tests can replace it. */
export const browserWindow = {
  assign(url: string): void {
    window.location.assign(url);
  },
};

// The allowlist on the admin page (feature 4, ADR-024). Each call needs a connection.

/** The addresses that may create an account, sorted by address. */
export async function getAllowlist(): Promise<AllowlistEntry[]> {
  return allowlistResponse.parse(await api("/api/admin/allowlist")).entries;
}

/**
 * Adds an address. An `ApiError` with status 409 means it is listed already, or, with the body
 * `{ error: "over_limit", users, limit }`, that Muni is at its user limit and the administrator
 * must confirm (feature 7b FR-024).
 */
export async function addToAllowlist(
  email: string,
  confirmOverLimit = false,
): Promise<AllowlistEntry> {
  return allowlistEntry.parse(
    await api("/api/admin/allowlist", {
      method: "POST",
      json: confirmOverLimit ? { email, confirmOverLimit: true } : { email },
    }),
  );
}

export async function removeFromAllowlist(id: string): Promise<void> {
  await api(`/api/admin/allowlist/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// The admin page and the Usage and health page (feature 7). Each call needs a connection.

/** The users of the admin page. */
export async function getAdmin(): Promise<AdminResponse> {
  return reply.adminResponse.parse(await api("/api/admin"));
}

/** Blocks a user, and answers the user as the page shows them. */
export async function blockUser(id: string): Promise<AdminUser> {
  return reply.adminUser.parse(
    await api(`/api/admin/users/${encodeURIComponent(id)}/block`, { method: "PUT", json: {} }),
  );
}

export async function unblockUser(id: string): Promise<AdminUser> {
  return reply.adminUser.parse(
    await api(`/api/admin/users/${encodeURIComponent(id)}/block`, { method: "DELETE" }),
  );
}

/** The statistics and the health figures, with completed tasks put on the dates of `timeZone`. */
export async function getUsage(timeZone: string): Promise<UsageResponse> {
  const query = new URLSearchParams({ timeZone });
  return reply.usageResponse.parse(await api(`/api/admin/usage?${query.toString()}`));
}

// Invite only (feature 7b). The public "About" answer, and the administrator's requests to join,
// invitations to Muni and settings. Each call needs a connection (FR-033).

/** The "Run by" text, and the administrator's name for a signed-in user. */
export async function getAbout(): Promise<AboutResponse> {
  return reply.aboutResponse.parse(await api("/api/about", { redirectOnUnauthorized: false }));
}

/** The open requests to join, with their decision support. */
export async function getJoinRequests(): Promise<AdminRequestsResponse> {
  return reply.adminRequestsResponse.parse(await api("/api/admin/requests"));
}

/**
 * Approves a request. An `ApiError` with status 409 has `{ error: "over_limit", users, limit }`
 * when Muni is at its limit and `confirmOverLimit` was not sent, or `{ error: "decided", status }`.
 */
export async function approveJoinRequest(
  id: string,
  confirmOverLimit = false,
): Promise<ApproveResponse> {
  return reply.approveResponse.parse(
    await api(`/api/admin/requests/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      json: confirmOverLimit ? { confirmOverLimit: true } : {},
    }),
  );
}

export async function declineJoinRequest(id: string): Promise<void> {
  await api(`/api/admin/requests/${encodeURIComponent(id)}/decline`, { method: "POST", json: {} });
}

/** The invitations to Muni that still work, newest first. */
export async function getMuniInvitations(): Promise<MuniInvitationEntry[]> {
  return reply.muniInvitationListResponse.parse(await api("/api/admin/invitations")).invitations;
}

/** Creates an invitation to Muni; the token is in the answer only. 409 `over_limit` as above. */
export async function createMuniInvitation(
  confirmOverLimit = false,
): Promise<CreateMuniInvitationResponse> {
  return reply.createMuniInvitationResponse.parse(
    await api("/api/admin/invitations", {
      method: "POST",
      json: confirmOverLimit ? { confirmOverLimit: true } : {},
    }),
  );
}

export async function revokeMuniInvitation(id: string): Promise<void> {
  await api(`/api/admin/invitations/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function getInstallationSettings(): Promise<InstallationSettings> {
  return reply.installationSettings.parse(await api("/api/admin/settings"));
}

export async function updateInstallationSettings(
  changes: UpdateSettingsBody,
): Promise<InstallationSettings> {
  return reply.installationSettings.parse(
    await api("/api/admin/settings", { method: "PATCH", json: changes }),
  );
}

/** The numbers in a `409 over_limit` answer, or null for any other error. */
export function overLimitOf(error: unknown): { users: number; limit: number } | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = error.body;
  if (body?.error !== "over_limit") return null;
  return typeof body.users === "number" && typeof body.limit === "number"
    ? { users: body.users, limit: body.limit }
    : null;
}
