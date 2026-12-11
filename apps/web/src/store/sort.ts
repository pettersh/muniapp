import type { TaskRow, TaskSort } from "@muni/shared";

/**
 * The order of a list's incomplete tasks (UX-05, FR-018, research R7 and R16). Every order ends
 * with the manual order, so all devices show ties the same way.
 */

export type TaskComparator = (a: TaskRow, b: TaskRow) => number;

/** Fractional keys compare as plain text; tasks with the same key are ordered by ID (R7). */
export const compareManual: TaskComparator = (a, b) => {
  if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
};

export function comparatorFor(sort: TaskSort, language: string): TaskComparator {
  switch (sort) {
    case "manual":
      return compareManual;
    case "alphabetical": {
      const collator = new Intl.Collator(language, { sensitivity: "base", numeric: true });
      return (a, b) => collator.compare(a.title, b.title) || compareManual(a, b);
    }
    case "due_date":
      return (a, b) => {
        if (a.dueDate !== b.dueDate) {
          if (a.dueDate === null) return 1;
          if (b.dueDate === null) return -1;
          return a.dueDate < b.dueDate ? -1 : 1;
        }
        return compareManual(a, b);
      };
    case "important":
      return (a, b) => Number(b.important) - Number(a.important) || compareManual(a, b);
  }
}

export function sortTasks(tasks: TaskRow[], sort: TaskSort, language: string): TaskRow[] {
  return [...tasks].sort(comparatorFor(sort, language));
}
