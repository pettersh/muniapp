import { fluentIcons, type IconName } from "./fluent-icons";

export type { IconName };

/**
 * One of Microsoft's Fluent UI System Icons (feature 3b research R1, FR-013), in the current text
 * color. It is hidden from screen readers: the control around it carries the name (FR-012).
 */
export function Icon({ name, size = "1.25em" }: { name: IconName; size?: string }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {fluentIcons[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
