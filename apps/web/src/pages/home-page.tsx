import { Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useOffline } from "../api";
import { NewListDialog } from "../components/new-list-dialog";
import { listColorStyle } from "../lists/color-style";
import { Page } from "../components/page";
import { UserInitials } from "../components/user-initials";
import { useSession } from "../session";
import { useLists } from "../store/queries";
import { useFirstPullDone } from "../store/sync-status";

/**
 * The home page (L-03, FR-005): every list the user owns or is a member of, oldest first, with its
 * color, name and number of incomplete tasks, and "New list". It reads only the device's copy, so
 * it shows at once, offline too (FR-040).
 */
export function HomePage() {
  const { t } = useTranslation();
  const { me } = useSession();
  const lists = useLists();
  const firstPullDone = useFirstPullDone();
  const offline = useOffline();
  const name = me?.displayName ?? "";
  const fetching = firstPullDone === false && !offline && (lists?.length ?? 0) === 0;

  return (
    <Page
      title={t("home.title")}
      heading={
        <span className="greeting">
          <UserInitials name={name} />
          <span>{t("home.greeting", { name })}</span>
        </span>
      }
    >
      <section aria-labelledby="lists-heading" className="stack">
        <h2 id="lists-heading">{t("home.listsHeading")}</h2>
        {fetching ? (
          <p role="status" className="muted">
            {t("home.fetching")}
          </p>
        ) : null}
        {lists && lists.length > 0 ? (
          <ul className="list-links">
            {lists.map(({ list, incomplete }) => (
              <li key={list.id}>
                <Link
                  href={`/lists/${list.id}`}
                  className="list-link"
                  style={listColorStyle(list.color)}
                >
                  <span className="list-mark" aria-hidden="true" />
                  <span className="list-link-name">{list.name}</span>
                  <span className="list-link-count">
                    {t("home.incomplete", { count: incomplete })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {lists && lists.length === 0 && !fetching ? (
          <p className="muted">{t("home.empty")}</p>
        ) : null}
        <NewListDialog />
      </section>
      <nav aria-label={t("app.name")}>
        <Link href="/settings" className="link">
          {t("home.settingsLink")}
        </Link>
      </nav>
    </Page>
  );
}
