import { z } from "zod";

/**
 * The list colors (data-model.md `List.color`, research R14). A list stores the name; the web app
 * has a light and a dark variant of each, checked for contrast. The order is the order in which new
 * lists get them.
 */
export const listColors = [
  "blue",
  "green",
  "purple",
  "orange",
  "teal",
  "red",
  "pink",
  "brown",
] as const;

export const listColor = z.enum(listColors);
export type ListColor = z.infer<typeof listColor>;

/** The color for a new list: the one after the color of the user's newest list (FR-002). */
export function nextColor(newestListColor: string | null): ListColor {
  const index = listColors.indexOf(newestListColor as ListColor);
  return listColors[(index + 1) % listColors.length]!;
}
