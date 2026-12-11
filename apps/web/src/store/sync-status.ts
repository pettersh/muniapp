import { useLiveQuery } from "dexie-react-hooks";
import { useSyncExternalStore } from "react";
import { useOffline } from "../api";
import { db } from "./db";
import { getSyncState, subscribeSyncState } from "./sync";

/**
 * The sync status for the banner and settings (contracts/local-store.md "Sync status"). A running
 * sync shows as `pending` while changes wait, to avoid flicker.
 */
export type SyncStatus =
  { kind: "synced" } | { kind: "pending"; count: number } | { kind: "offline"; count: number };

export function syncStatusOf(offline: boolean, waiting: number): SyncStatus {
  if (offline) return { kind: "offline", count: waiting };
  if (waiting > 0) return { kind: "pending", count: waiting };
  return { kind: "synced" };
}

/** The number of waiting changes, live across tabs. */
export function useWaitingCount(): number {
  return useLiveQuery(() => db.outbox.count(), [], 0) ?? 0;
}

export function useSyncStatus(): SyncStatus {
  const offline = useOffline();
  // Re-render when a sync starts or ends, so the count and state are read fresh.
  useSyncExternalStore(subscribeSyncState, getSyncState);
  return syncStatusOf(offline, useWaitingCount());
}

/** Whether the first pull on this device has been stored (research: "the app shows it is fetching"). */
export function useFirstPullDone(): boolean | undefined {
  return useLiveQuery(async () => (await db.meta.get("version")) !== undefined, [], undefined);
}
