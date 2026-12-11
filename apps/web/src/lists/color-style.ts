import type { CSSProperties } from "react";

/** Sets `--list-color` to the list's color token, for the title, buttons and plus button (UX-03). */
export function listColorStyle(color: string): CSSProperties {
  return { "--list-color": `var(--color-list-${color})` } as CSSProperties;
}
