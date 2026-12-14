import { initials } from "@muni/shared";
import { useTranslation } from "react-i18next";
import { usePerson } from "../store/queries";

/**
 * A person's name from the device's `people` (feature 4 rule 9, FR-049): with their initials in a
 * circle when `withInitials` is set, hidden from the screen reader, which reads the name. A deleted
 * account shows "Deleted user", and a person the device does not know shows nothing.
 */
export function PersonName({
  id,
  withInitials = false,
}: {
  id: string | null | undefined;
  withInitials?: boolean;
}) {
  const { t } = useTranslation();
  const person = usePerson(id);
  if (!person) return null;
  const name = person.deleted ? t("people.deletedUser") : person.name;
  return (
    <span className="person">
      {withInitials ? (
        <span className="initials" aria-hidden="true">
          {person.deleted ? "?" : initials(name)}
        </span>
      ) : null}
      <span className="person-name">{name}</span>
    </span>
  );
}

/** The name as text, for labels and sentences: "Deleted user" for a deleted account. */
export function usePersonName(id: string | null | undefined): string | null {
  const { t } = useTranslation();
  const person = usePerson(id);
  if (!person) return null;
  return person.deleted ? t("people.deletedUser") : person.name;
}
