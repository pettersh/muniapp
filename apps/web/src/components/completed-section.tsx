import { completedPage, encodeCompletedCursor, type TaskRow } from "@muni/shared";
import Dexie from "dexie";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { api, useOffline } from "../api";
import { db, getMeta } from "../store/db";
import { useMembers } from "../store/queries";
import { TaskItem } from "./task-item";

/** How many completed tasks are added at a time (UX-09, research R9). */
export const completedBatch = 50;

const completedOf = (listId: string) =>
  db.tasks
    .where("[listId+completedAt]")
    .between([listId, Dexie.minKey], [listId, Dexie.maxKey])
    .filter((task) => task.deletedAt === null);

/**
 * The "Completed" section at the bottom of a list (TA-03, UX-09, FR-010, research R8 and R9). It is
 * collapsed when the list opens, with the number of completed tasks. Opened, it shows the device's
 * completed tasks 50 at a time, newest first; when they run out, older ones come from the server in
 * pages while online, and are not stored. Offline, it says older tasks need a connection.
 */
export function CompletedSection({
  listId,
  myDay,
}: {
  listId: string;
  /** The tasks in today's My Day, read once by the page (feature 5 research R6). */
  myDay?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const offline = useOffline();
  const shared = (useMembers(listId)?.length ?? 0) > 1;
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(completedBatch);
  const [serverTasks, setServerTasks] = useState<TaskRow[]>([]);
  // `undefined`: not asked yet; a string: the next page; `null`: no more.
  const [next, setNext] = useState<string | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  const serverCount = useLiveQuery(
    async () => (await getMeta("completedCounts"))?.[listId] ?? 0,
    [listId],
    0,
  );
  const localCount = useLiveQuery(() => completedOf(listId).count(), [listId], 0);
  const count = Math.max(serverCount, localCount);

  // One more than shown, to know whether the device has more.
  const local = useLiveQuery(
    () =>
      open
        ? completedOf(listId)
            .reverse()
            .limit(shown + 1)
            .toArray()
        : [],
    [listId, open, shown],
    [],
  );
  const deviceDone = local.length <= shown;
  const localShown = local.slice(0, shown);

  // A task from the server that is on the device now (made incomplete again) is not shown twice.
  const onDevice = useLiveQuery(
    async () =>
      new Set(
        (await db.tasks.bulkGet(serverTasks.map((task) => task.id)))
          .filter((task) => task !== undefined)
          .map((task) => task.id),
      ),
    [serverTasks],
    new Set<string>(),
  );
  const shownIds = new Set(localShown.map((task) => task.id));
  const fromServer = serverTasks.filter((task) => !shownIds.has(task.id) && !onDevice.has(task.id));

  const loadServerPage = async () => {
    if (loading || next === null || offline) return;
    setLoading(true);
    setFailed(false);
    try {
      // The first page starts before the oldest completed task on the device (T036).
      const oldest = local.at(-1);
      const before =
        next ??
        (oldest?.completedAt ? encodeCompletedCursor(oldest.completedAt, oldest.id) : undefined);
      const params = new URLSearchParams({ limit: String(completedBatch) });
      if (before) params.set("before", before);
      const page = completedPage.parse(
        await api(`/api/lists/${listId}/completed?${params.toString()}`),
      );
      setServerTasks((current) => [
        ...current,
        ...page.tasks.filter((task) => !current.some((c) => c.id === task.id)),
      ]);
      setNext(page.next ?? null);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = () => {
    if (!deviceDone) setShown((value) => value + completedBatch);
    else void loadServerPage();
  };

  // The server's count covers every completed task, the device's only the last 30 days: older ones
  // exist when the server counts more. After the first page, the server's `next` says so. A list
  // the server does not know yet counts 0 there, so it is never asked.
  const maybeOlder = next === undefined ? serverCount > localCount : next !== null;
  const canLoadMore = !deviceDone || (maybeOlder && !offline);

  // More are added when the user nears the end of the section (research R9).
  useEffect(() => {
    const element = sentinel.current;
    if (!open || !element || !canLoadMore || failed || loading) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMore();
    });
    observer.observe(element);
    return () => observer.disconnect();
  });

  return (
    <section className="completed" aria-labelledby="completed-heading">
      <h2 id="completed-heading">
        <Button
          className="disclosure"
          aria-expanded={open}
          aria-controls="completed-tasks"
          onPress={() => setOpen((value) => !value)}
        >
          <span className="disclosure-arrow" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
          {t("completed.heading")}
          <span className="count">{count}</span>
        </Button>
      </h2>
      {open ? (
        <div id="completed-tasks" className="stack">
          {localShown.length + fromServer.length > 0 ? (
            <ul className="tasks" aria-label={t("completed.heading")}>
              {localShown.map((task) => (
                <li key={task.id}>
                  <TaskItem
                    task={task}
                    showCompletedBy={shared}
                    inMyDay={myDay?.has(task.id) ?? false}
                  />
                </li>
              ))}
              {deviceDone
                ? fromServer.map((task) => (
                    <li key={task.id}>
                      <TaskItem task={task} fromServer showCompletedBy={shared} />
                    </li>
                  ))
                : null}
            </ul>
          ) : count === 0 ? (
            <p className="muted">{t("completed.none")}</p>
          ) : null}
          <div ref={sentinel} />
          {loading ? (
            <p role="status" className="muted">
              {t("completed.loading")}
            </p>
          ) : null}
          {failed ? <p className="message message-error">{t("completed.loadFailed")}</p> : null}
          {deviceDone && offline && maybeOlder ? (
            <p className="muted">{t("completed.needsConnection")}</p>
          ) : null}
          {canLoadMore ? (
            <Button className="button button-secondary" onPress={loadMore} isPending={loading}>
              {t("completed.showMore")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
