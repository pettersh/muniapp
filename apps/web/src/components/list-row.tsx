import type { ListRow as List } from "@muni/shared";
import { Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { listColorStyle } from "../lists/color-style";
import { Icon } from "./icon";

/**
 * A list on the home page (FR-005, FR-006, research R6): one line with the list icon in the list's
 * color, the name, the "Shared" icon when the list has more than one member (L-04, feature 4
 * FR-021), and the number of open tasks at the right, shown only above 0. The screen reader hears
 * the whole name, "Shared" and the count in words, from the link's name.
 */
export function ListRow({
  list,
  open,
  shared = false,
}: {
  list: List;
  open: number;
  shared?: boolean;
}) {
  const { t } = useTranslation();
  const counted =
    open > 0
      ? t("home.listRow", { name: list.name, count: open })
      : t("home.listRowNone", { name: list.name });
  const label = shared ? `${counted}, ${t("home.shared")}` : counted;
  return (
    <Link
      href={`/lists/${list.id}`}
      className="list-row"
      style={listColorStyle(list.color)}
      aria-label={label}
    >
      <span className="list-row-icon" aria-hidden="true">
        <Icon name="textBulletListLtr" />
      </span>
      <span className="list-row-name" aria-hidden="true">
        {list.name}
      </span>
      {shared ? (
        <span className="list-row-shared" aria-hidden="true" title={t("home.shared")}>
          <Icon name="people" />
        </span>
      ) : null}
      {open > 0 ? (
        <span className="list-row-count" aria-hidden="true">
          {open}
        </span>
      ) : null}
    </Link>
  );
}
