import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { todayIso } from "./dates";

/**
 * "Today" on the device, as `YYYY-MM-DD` in local time (feature 5 research R6). My Day, Planned and
 * the suggestions follow it, so a new day re-runs their queries. It moves:
 *
 * - with one timer set to the next local midnight, plus one second;
 * - at once when the page becomes visible or gets focus, as after a phone slept;
 * - and with a check once a minute, for a timer a sleeping device or a clock change made late.
 *
 * One provider owns the timer and the listeners for the whole app (FR-016).
 */

const TodayContext = createContext<string | null>(null);

/** Milliseconds from `now` to one second after the next local midnight. */
export function msUntilNextDay(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  return Math.max(1000, next.getTime() - now.getTime());
}

export const checkEveryMs = 60 * 1000;

export function TodayProvider({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(() => todayIso());

  useEffect(() => {
    let midnight: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      setToday(todayIso());
      clearTimeout(midnight);
      midnight = setTimeout(check, msUntilNextDay());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    midnight = setTimeout(check, msUntilNextDay());
    const minute = setInterval(() => setToday(todayIso()), checkEveryMs);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(midnight);
      clearInterval(minute);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, []);

  return <TodayContext.Provider value={today}>{children}</TodayContext.Provider>;
}

/** Today's local date. Outside the provider (a test of one component), the date when rendered. */
export function useToday(): string {
  return useContext(TodayContext) ?? todayIso();
}
