import { Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Page } from "../components/page";
import { UserInitials } from "../components/user-initials";
import { useSession } from "../session";

/** The front page. Empty until lists come in feature 3. */
export function HomePage() {
  const { t } = useTranslation();
  const { me } = useSession();
  const name = me?.displayName ?? "";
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
      <p className="muted">{t("home.empty")}</p>
      <nav aria-label={t("app.name")}>
        <Link href="/settings" className="link">
          {t("home.settingsLink")}
        </Link>
      </nav>
    </Page>
  );
}
