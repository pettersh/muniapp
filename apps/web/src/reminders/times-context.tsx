import { createContext, useContext, type ReactNode } from "react";
import { useReminderTimes } from "../store/queries";

/**
 * The user's pending reminders, from task ID to time, read once for the whole app and given to the
 * task rows, never one query per row (feature 6 research R14, as feature 5's sun mark).
 */
const ReminderTimesContext = createContext<Map<string, number>>(new Map());

export function ReminderTimesProvider({ children }: { children: ReactNode }) {
  const times = useReminderTimes();
  return <ReminderTimesContext.Provider value={times}>{children}</ReminderTimesContext.Provider>;
}

/** The time of the user's pending reminder on the task, if any. */
export function useReminderTime(taskId: string): number | undefined {
  return useContext(ReminderTimesContext).get(taskId);
}
