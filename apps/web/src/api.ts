import {
  adminResponse,
  adminUser,
  allowlistEntry,
  allowlistResponse,
  usageResponse,
  type AdminResponse,
  type AdminUser,
  type AllowlistEntry,
  type UsageStats,
} from "@muni/shared";
import { useSyncExternalStore } from "react";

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

/** Adds an address; an `ApiError` with status 409 means it is listed already. */
export async function addToAllowlist(email: string): Promise<AllowlistEntry> {
  return allowlistEntry.parse(
    await api("/api/admin/allowlist", { method: "POST", json: { email } }),
  );
}

export async function removeFromAllowlist(id: string): Promise<void> {
  await api(`/api/admin/allowlist/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// The admin page and the Usage and health page (feature 7). Each call needs a connection.

/** The users of the admin page. */
export async function getAdmin(): Promise<AdminResponse> {
  return adminResponse.parse(await api("/api/admin"));
}

/** Blocks a user, and answers the user as the page shows them. */
export async function blockUser(id: string): Promise<AdminUser> {
  return adminUser.parse(
    await api(`/api/admin/users/${encodeURIComponent(id)}/block`, { method: "PUT", json: {} }),
  );
}

export async function unblockUser(id: string): Promise<AdminUser> {
  return adminUser.parse(
    await api(`/api/admin/users/${encodeURIComponent(id)}/block`, { method: "DELETE" }),
  );
}

/** The statistics, with completed tasks put on the dates of `timeZone`. */
export async function getUsage(timeZone: string): Promise<UsageStats> {
  const query = new URLSearchParams({ timeZone });
  return usageResponse.parse(await api(`/api/admin/usage?${query.toString()}`)).stats;
}
