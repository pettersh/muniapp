import { useTranslation } from "react-i18next";
import { useOffline } from "../api";

/** Shown while requests fail for lack of a connection. Read aloud when it appears. */
export function OfflineNotice() {
  const { t } = useTranslation();
  const offline = useOffline();
  return (
    <div role="status" className="offline-notice" data-visible={offline || undefined}>
      {offline ? t("offline.notice") : null}
    </div>
  );
}
