import type { ListColor } from "@muni/shared";

/**
 * The fixed colors of My Day, Important and Planned (feature 5 FR-012, FR-039): list colors, so
 * they already meet the contrast checks in both themes.
 */
export const smartListColors = {
  myDay: "blue",
  important: "red",
  planned: "teal",
} as const satisfies Record<string, ListColor>;

export type SmartList = keyof typeof smartListColors;
