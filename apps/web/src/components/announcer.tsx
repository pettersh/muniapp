import { useEffect, useState } from "react";
import { channel } from "../store/events";

/**
 * A polite live region for things that happen without a page change: completing, deleting, undo,
 * moving tasks, and changes of sync status (FR-043). Sync status messages are held back to at most
 * one every 5 seconds, so a flaky connection does not keep talking.
 */

const messages = channel<string>();

/** Says `text` through the screen reader. */
export function announce(text: string): void {
  messages.emit(text);
}

export const syncAnnouncementGapMs = 5000;
let lastSyncAnnouncement = -Infinity;
let heldSyncText: string | null = null;
let heldTimer: ReturnType<typeof setTimeout> | undefined;

/** Says a sync status, at most once every 5 seconds; the latest held text is said when allowed. */
export function announceSyncStatus(text: string, now = Date.now()): void {
  const wait = lastSyncAnnouncement + syncAnnouncementGapMs - now;
  if (wait <= 0) {
    lastSyncAnnouncement = now;
    clearTimeout(heldTimer);
    heldSyncText = null;
    announce(text);
    return;
  }
  heldSyncText = text;
  clearTimeout(heldTimer);
  heldTimer = setTimeout(() => {
    if (heldSyncText !== null) announceSyncStatus(heldSyncText);
  }, wait);
}

/** For tests. */
export function resetAnnouncer(): void {
  lastSyncAnnouncement = -Infinity;
  heldSyncText = null;
  clearTimeout(heldTimer);
}

export function Announcer() {
  const [message, setMessage] = useState({ text: "", n: 0 });
  useEffect(
    () => messages.subscribe((text) => setMessage((current) => ({ text, n: current.n + 1 }))),
    [],
  );
  return (
    <div className="visually-hidden" aria-live="polite" aria-atomic="true" data-testid="announcer">
      {/* A new key makes the same text be read again. */}
      <span key={message.n}>{message.text}</span>
    </div>
  );
}
