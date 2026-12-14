import { Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useMembers } from "../store/queries";
import { Icon } from "./icon";

/**
 * The sharing control in a list's header (UX-04, FR-022): "Add person" while the list has one
 * member, and the people icon with the number of members when it has more. It opens the members
 * page.
 */
export function SharingButton({ listId }: { listId: string }) {
  const { t } = useTranslation();
  const members = useMembers(listId);
  const count = members?.length ?? 1;
  const shared = count > 1;
  return (
    <Link
      href={`/lists/${listId}/members`}
      className="icon-button sharing-button"
      aria-label={shared ? t("sharing.members", { count }) : t("sharing.addPerson")}
    >
      <Icon name={shared ? "people" : "personAdd"} />
      {shared ? (
        <span className="sharing-count" aria-hidden="true">
          {count}
        </span>
      ) : null}
    </Link>
  );
}
