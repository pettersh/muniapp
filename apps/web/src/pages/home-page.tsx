import { useTranslation } from "react-i18next";
import { useOffline } from "../api";
import { ListRow } from "../components/list-row";
import { NewListDialog } from "../components/new-list-dialog";
import { Page } from "../components/page";
import { ProfileMenu } from "../components/profile-menu";
import { SmartListRow } from "../components/smart-list-row";
import { InstallCard } from "../install/install-card";
import { HomeInstallGuide } from "../install/install-guide";
import { useToday } from "../lists/today";
import { useSession } from "../session";
import { useLists, useMemberCounts, useSmartListCounts } from "../store/queries";
import { useFirstPullDone } from "../store/sync-status";

/**
 * The home page, as in Microsoft To Do (L-03, UX-16, UX-19, feature 3b US1): the profile header,
 * which opens the menu with settings, then My Day, Important and Planned (feature 5 FR-006,
 * FR-031), then one line per list, oldest first, and "New list" at the
 * bottom. The `h1` is there for screen readers only. It reads only the device's copy, so it shows at
 * once, offline too (FR-040). Feature 8 adds the install card under the profile menu, and the iPhone
 * guide, which opens once (FR-005, FR-007).
 */
export function HomePage() {
  const { t } = useTranslation();
  const { me } = useSession();
  const lists = useLists();
  const memberCounts = useMemberCounts();
  const counts = useSmartListCounts(useToday());
  const firstPullDone = useFirstPullDone();
  const offline = useOffline();
  const fetching = firstPullDone === false && !offline && (lists?.length ?? 0) === 0;

  return (
    <Page title={t("home.title")} heading={t("app.name")} hideHeading>
      {me ? <ProfileMenu me={me} /> : null}
      <InstallCard />
      <ul className="list-rows smart-list-rows" aria-label={t("smart.lists")}>
        <li>
          <SmartListRow kind="myDay" open={counts?.myDay ?? 0} />
        </li>
        <li>
          <SmartListRow kind="important" open={counts?.important ?? 0} />
        </li>
        <li>
          <SmartListRow kind="planned" open={counts?.planned ?? 0} />
        </li>
      </ul>
      {fetching ? (
        <p role="status" className="muted">
          {t("home.fetching")}
        </p>
      ) : null}
      {lists && lists.length > 0 ? (
        <ul className="list-rows">
          {lists.map(({ list, incomplete }) => (
            <li key={list.id}>
              <ListRow
                list={list}
                open={incomplete}
                shared={(memberCounts?.get(list.id) ?? 1) > 1}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {lists && lists.length === 0 && !fetching ? <p className="muted">{t("home.empty")}</p> : null}
      <NewListDialog />
      <HomeInstallGuide />
    </Page>
  );
}
