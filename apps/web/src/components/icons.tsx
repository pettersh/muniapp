/** Small icons, hidden from screen readers: the control around each has its own name. */

const common = {
  "aria-hidden": true,
  focusable: false,
  width: "1.25em",
  height: "1.25em",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function PlusIcon() {
  return (
    <svg {...common}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CalendarIcon() {
  return (
    <svg {...common}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}

/** The check circle: empty when incomplete, filled with a check when completed. */
export function CheckCircleIcon({ checked }: { checked: boolean }) {
  return (
    <svg {...common} width="1.5em" height="1.5em">
      <circle cx="12" cy="12" r="9.5" fill={checked ? "currentColor" : "none"} />
      {checked ? <path d="M7.5 12.5l3 3 6-6.5" stroke="var(--color-background)" /> : null}
    </svg>
  );
}

/** The star: an outline, or filled when the task is important (FR-015). */
export function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg {...common}>
      <path
        d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"
        fill={filled ? "currentColor" : "none"}
      />
    </svg>
  );
}

export function MoreIcon() {
  return (
    <svg {...common}>
      <circle cx="5" cy="12" r="1.5" fill="currentColor" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

export function DragIcon() {
  return (
    <svg {...common}>
      <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="3" />
    </svg>
  );
}

export function BackIcon() {
  return (
    <svg {...common}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}
