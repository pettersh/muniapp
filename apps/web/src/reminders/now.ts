import { useEffect, useState } from "react";

/**
 * The time now, read again once a minute and at `at` when it is in the future, so a reminder that
 * passes changes from pending without a reload (feature 6 contracts/local-store.md "Queries").
 */
export function useNow(at?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const minute = setInterval(() => setNow(Date.now()), 60 * 1000);
    const wait = at === undefined ? -1 : at - Date.now();
    // setTimeout holds at most about 24.8 days; the minute check covers the rest.
    const exact =
      wait >= 0 && wait < 2 ** 31 - 1 ? setTimeout(() => setNow(Date.now()), wait + 50) : undefined;
    return () => {
      clearInterval(minute);
      clearTimeout(exact);
    };
  }, [at]);
  return now;
}
