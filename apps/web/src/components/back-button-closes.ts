import { useEffect } from "react";

/** Marks the history entry pushed while a sheet is open. */
const sheetState = "muniSheet";

/**
 * Lets the device's back button close a sheet (FR-004): a history entry is pushed while it is open,
 * and going back closes it. When it closes another way, that entry is taken off again, unless a
 * link in it has already replaced the entry with the page it opened.
 */
export function useBackButtonCloses(isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    window.history.pushState({ ...window.history.state, [sheetState]: true }, "");
    let popped = false;
    const onPop = () => {
      popped = true;
      close();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      const state = window.history.state as Record<string, unknown> | null;
      if (!popped && state?.[sheetState]) window.history.back();
    };
  }, [isOpen, close]);
}
