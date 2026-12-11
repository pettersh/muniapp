import { NotSavedError } from "../store/changes";
import { storeMessages } from "../store/events";

export type Saved<T> = { saved: true; value: T } | { saved: false };

/**
 * Runs a change from a screen. When the device could not keep it, the user is told it was not
 * saved (FR-036), and `saved` is false. Other errors are thrown.
 */
export async function save<T>(change: Promise<T>): Promise<Saved<T>> {
  try {
    return { saved: true, value: await change };
  } catch (error) {
    if (error instanceof NotSavedError) {
      storeMessages.emit({ kind: "notSaved" });
      return { saved: false };
    }
    throw error;
  }
}
