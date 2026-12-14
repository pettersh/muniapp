import type { ListRow } from "@muni/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { CompletedSection } from "../components/completed-section";
import { ListMenu } from "../components/list-menu";
import { SharingButton } from "../components/sharing-button";
import { Page } from "../components/page";
import { TaskList } from "../components/sortable-tasks";
import { TaskInput } from "../components/task-input";
import { listColorStyle } from "../lists/color-style";
import { useToday } from "../lists/today";
import { useSession } from "../session";
import { listLeft, storeMessages } from "../store/events";
import { useIncompleteTasks, useList, useMembership, useMyDayTaskIds } from "../store/queries";
import { sortTasks } from "../store/sort";

/** "Not found", with the arrow home, for a list that is not on the device. */
export function ListNotFound() {
  const { t } = useTranslation();
  return (
    <Page title={t("list.notFound.title")} back="/">
      <p>{t("list.notFound.body")}</p>
    </Page>
  );
}

/**
 * A list (US1): the arrow home and the list menu (feature 3b US2), its title and icons in the
 * list's color (UX-03), the incomplete tasks in the chosen order, the "Completed" section, and the
 * field for new tasks at the bottom.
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
      if (!deletingHere.current && !listLeft(shown.current.id)) {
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
  const myDay = useMyDayTaskIds(useToday());
  const taskSort = membership?.taskSort ?? "manual";
  const sorted = useMemo(
    () => sortTasks(tasks ?? [], taskSort, i18n.language),
    [tasks, taskSort, i18n.language],
  );
  const manual = taskSort === "manual";
  const [added, setAdded] = useState<string | null>(null);

  // A new task is shown where it landed, at the top in manual sorting, without taking the focus
  // from the field (feature 3b FR-015).
  useEffect(() => {
    if (!added || !sorted.some((task) => task.id === added)) return;
    const row = document.querySelector(`[data-task-id="${added}"]`);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    row?.scrollIntoView?.({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    setAdded(null);
  }, [added, sorted]);

  return (
    <Page
      title={list.name}
      heading={list.name}
      className="page-list"
      style={listColorStyle(list.color)}
      back="/"
      headingInBar
      actions={
        <>
          <SharingButton listId={list.id} />
          <ListMenu
            list={list}
            taskSort={taskSort}
            isOwner={membership?.role === "owner"}
            shareTitles={() => sorted.map((task) => task.title)}
            onDeleting={onDeleting}
          />
        </>
      }
    >
      {!manual ? <p className="muted hint">{t("list.sort.hint")}</p> : null}
      {tasks && sorted.length === 0 ? <p className="muted">{t("list.empty")}</p> : null}
      {sorted.length > 0 ? <TaskList tasks={sorted} manual={manual} myDay={myDay} /> : null}
      <CompletedSection key={list.id} listId={list.id} myDay={myDay} />
      <TaskInput listId={list.id} onAdded={setAdded} />
    </Page>
  );
}
