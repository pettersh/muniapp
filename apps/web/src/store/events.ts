import type { RejectionReason } from "@muni/shared";

/**
 * Small event channels between the store, the sync engine and the screens, so that the store does
 * not import React and the engine does not import the screens.
 */

export function channel<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit(value: T) {
      for (const listener of listeners) listener(value);
    },
    subscribe(listener: (value: T) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** A change was written to the device's copy and the outbox. The sync engine sends it soon. */
export const localChanges = channel<void>();

/** Messages for the user about saving and syncing (FR-034, FR-036). */
export type StoreMessage =
  | {
      kind: "rejected";
      reason: RejectionReason;
      /** The list's name or the task's title, read before the row changed; null if unknown. */
      name: string | null;
    }
  | { kind: "notSaved" }
  /** The open list or task disappeared after a sync: deleted on another device. */
  | { kind: "listDeleted"; name: string }
  | { kind: "taskDeleted"; name: string }
  /** A short confirmation, such as "Copied". */
  | { kind: "info"; text: string };

export const storeMessages = channel<StoreMessage>();
