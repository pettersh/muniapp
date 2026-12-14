import { Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { listColorStyle } from "../lists/color-style";
import { smartListColors, type SmartList } from "../lists/smart-colors";
import type { IconName } from "./fluent-icons";
import { Icon } from "./icon";

const rows: Record<SmartList, { href: string; icon: IconName; name: string }> = {
  myDay: { href: "/my-day", icon: "weatherSunny", name: "smart.myDay" },
  important: { href: "/important", icon: "star", name: "smart.important" },
  planned: { href: "/planned", icon: "calendarLtr", name: "smart.planned" },
};

/**
 * My Day, Important or Planned on the home page (feature 5 FR-006, FR-031): one line in the style of
 * a list's (UX-19), with its icon in its color, its name, and the number of open tasks at the right,
 * shown only above 0. The screen reader hears the count in words, from the link's name.
 */
export function SmartListRow({ kind, open }: { kind: SmartList; open: number }) {
  const { t } = useTranslation();
  const row = rows[kind];
  const name = t(row.name);
  const label =
    open > 0 ? t("home.listRow", { name, count: open }) : t("home.listRowNone", { name });
  return (
    <Link
      href={row.href}
      className="list-row"
      style={listColorStyle(smartListColors[kind])}
      aria-label={label}
    >
      <span className="list-row-icon" aria-hidden="true">
        <Icon name={row.icon} />
      </span>
      <span className="list-row-name" aria-hidden="true">
        {name}
      </span>
      {open > 0 ? (
        <span className="list-row-count" aria-hidden="true">
          {open}
        </span>
      ) : null}
    </Link>
  );
}
