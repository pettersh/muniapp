import { initials } from "@muni/shared";

/**
 * The user's initials in a circle (FR-035). Next to the visible name they are hidden from screen
 * readers; standing alone they are labelled with the name.
 */
export function UserInitials({ name, standalone = false }: { name: string; standalone?: boolean }) {
  return standalone ? (
    <span className="initials" role="img" aria-label={name}>
      {initials(name)}
    </span>
  ) : (
    <span className="initials" aria-hidden="true">
      {initials(name)}
    </span>
  );
}
