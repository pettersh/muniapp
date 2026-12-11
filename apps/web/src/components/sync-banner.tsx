import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSyncStatus } from "../store/sync-status";
import { announceSyncStatus } from "./announcer";

/** Waiting changes are shown when they have waited this long online, so each change does not flash. */
export const pendingShownAfterMs = 2000;

/**
 * Shown on every screen (NF-06, FR-033): that the app is offline, and how many changes are
 * waiting. Changes of state are announced politely, at most once every 5 seconds.
 */
export function SyncBanner() {
  const { t } = useTranslation();
  const status = useSyncStatus();
  const [pendingLong, setPendingLong] = useState(false);

  useEffect(() => {
    if (status.kind !== "pending") {
      setPendingLong(false);
      return;
    }
    const timer = setTimeout(() => setPendingLong(true), pendingShownAfterMs);
    return () => clearTimeout(timer);
  }, [status.kind]);

  // Say when the app goes offline, and when everything is synced again.
  const previous = useRef(status.kind);
  useEffect(() => {
    if (previous.current === status.kind) return;
    if (status.kind === "offline") announceSyncStatus(t("sync.offline"));
    if (status.kind === "synced" && previous.current === "offline") {
      announceSyncStatus(t("sync.synced"));
    }
    previous.current = status.kind;
  }, [status.kind, t]);

  let text: string | null = null;
  if (status.kind === "offline") {
    text =
      status.count > 0 ? t("sync.offlinePending", { count: status.count }) : t("offline.notice");
  } else if (status.kind === "pending" && pendingLong) {
    text = t("sync.pending", { count: status.count });
  }
  return (
    <div className="sync-banner" data-kind={status.kind}>
      {text}
    </div>
  );
}
