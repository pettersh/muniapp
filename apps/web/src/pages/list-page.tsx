import type { ListRow } from "@muni/shared";
import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { CompletedSection } from "../components/completed-section";
import { BackIcon } from "../components/icons";
import { ListMenu } from "../components/list-menu";
import { Page } from "../components/page";
import { TaskList } from "../components/sortable-tasks";
import { TaskInput } from "../components/task-input";
import { listColorStyle } from "../lists/color-style";
import { useSession } from "../session";
import { storeMessages } from "../store/events";
import { useIncompleteTasks, useList, useMembership } from "../store/queries";
import { sortTasks } from "../store/sort";

function BackHome() {
  const { t } = useTranslation();
  return (
    <Link href="/" className="link back-link">
      <BackIcon />
      {t("list.allLists")}
    </Link>
  );
}

/** "Not found", with a link home, for a list that is not on the device. */
export function ListNotFound() {
  const { t } = useTranslation();
  return (
    <Page title={t("list.notFound.title")}>
      <p>{t("list.notFound.body")}</p>
      <Link href="/" className="link">
        {t("common.backHome")}
      </Link>
    </Page>
  );
}

/**
 * A list (US1): its title and buttons in the list's color (UX-03), the incomplete tasks in the
 * chosen order, the "Completed" section, and the field for new tasks at the bottom.
 */
export function ListPage() {
  const { listId } = useParams();
  const list = useList(listId);
  const shown = useRef<ListRow | null>(null);
  const deletingHere = useRef(false);
  const navigate = useNavigate();

  // The open list disappeared after a sync: it was deleted elsewhere (FR-004, T048).
  useEffect(() => {
    if (list) shown.current = list;
    if (list === null && shown.current) {
      if (!deletingHere.current) {
        storeMessages.emit({ kind: "listDeleted", name: shown.current.name });
      }
      shown.current = null;
      void navigate("/", { replace: true });
    }
  }, [list, navigate]);

  if (list === undefined) return null;
  if (list === null) return deletingHere.current ? null : <ListNotFound />;
  return <ListView list={list} onDeleting={() => (deletingHere.current = true)} />;
}

function ListView({ list, onDeleting }: { list: ListRow; onDeleting: () => void }) {
  const { t, i18n } = useTranslation();
  const { me } = useSession();
  const membership = useMembership(list.id, me?.id);
  const tasks = useIncompleteTasks(list.id);
  const taskSort = membership?.taskSort ?? "manual";
  const sorted = useMemo(
    () => sortTasks(tasks ?? [], taskSort, i18n.language),
    [tasks, taskSort, i18n.language],
  );
  const manual = taskSort === "manual";

  return (
    <Page
      title={list.name}
      heading={list.name}
      className="page-list"
      style={listColorStyle(list.color)}
      before={
        <div className="page-bar">
          <BackHome />
          <ListMenu
            list={list}
            taskSort={taskSort}
            isOwner={membership?.role === "owner"}
            shareTitles={() => sorted.map((task) => task.title)}
            onDeleting={onDeleting}
          />
        </div>
      }
    >
      {!manual ? <p className="muted hint">{t("list.sort.hint")}</p> : null}
      {tasks && sorted.length === 0 ? <p className="muted">{t("list.empty")}</p> : null}
      {sorted.length > 0 ? <TaskList tasks={sorted} manual={manual} /> : null}
      <CompletedSection key={list.id} listId={list.id} />
      <TaskInput listId={list.id} />
    </Page>
  );
}
