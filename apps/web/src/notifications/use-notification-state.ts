import { useEffect, useState } from "react";
import { useNotificationsMeta, usePushStatus } from "../store/queries";
import { currentSubscription, refreshPushStatus } from "./subscribe";
import { notificationState, readSupport, type NotificationState } from "./support";

/**
 * This device's notification state for the screens, and the last known number of the user's devices
 * with notifications on. Opening a screen that uses it asks the server again when online (feature 6
 * contracts/local-store.md `refreshPushStatus`).
 */
export function useNotificationState(): {
  state: NotificationState | undefined;
  devices: number | null;
  recheck: () => void;
} {
  const push = usePushStatus();
  const turnedOn = useNotificationsMeta();
  const [subscribed, setSubscribed] = useState<boolean | undefined>(undefined);
  const [checks, setChecks] = useState(0);

  useEffect(() => {
    void refreshPushStatus().catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void currentSubscription()
      .catch(() => null)
      .then((subscription) => {
        if (!cancelled) setSubscribed(subscription !== null);
      });
    return () => {
      cancelled = true;
    };
  }, [turnedOn, checks]);

  if (push === undefined || turnedOn === undefined || subscribed === undefined) {
    return { state: undefined, devices: null, recheck: () => setChecks((n) => n + 1) };
  }
  const state = notificationState({
    publicKey: push === null ? undefined : push.publicKey,
    support: readSupport(),
    turnedOn: turnedOn === "on",
    subscribed,
  });
  return {
    state,
    devices: push?.devices ?? null,
    recheck: () => setChecks((n) => n + 1),
  };
}
