import type { AdminRequestsResponse, AdminUser } from "@muni/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Label,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { ApiError, getAdmin, getJoinRequests, OfflineError, useOffline } from "../api";
import { AdminUserRow } from "../components/admin-user-row";
import { Allowlist } from "../components/allowlist";
import { announce } from "../components/announcer";
import { Icon } from "../components/icon";
import { InviteOnlySettings } from "../components/invite-only-settings";
import { JoinRequestCard } from "../components/join-request-card";
import { MuniInvitations } from "../components/muni-invitations";
import { Page } from "../components/page";
import { useSession } from "../session";

type State =
  | { kind: "loading" }
  | { kind: "ok"; users: AdminUser[]; requests: AdminRequestsResponse }
  | { kind: "forbidden" }
  | { kind: "offline" }
  | { kind: "failed" };

type Sort = "newest" | "name" | "lastActive";

const day = 24 * 60 * 60 * 1000;

/**
 * The administrator's page (feature 7 US1 to US4, contracts/screens.md): the users who are new,
 * every user with how each got in and a block button, and the allowlist (feature 4, ADR-024). The
 * page holds counts and names of users, never what they keep (FR-017). The server decides:
 * anyone else gets 403 and "not available". It needs a connection (FR-022).
 */
export function AdminPage() {
  const { t, i18n } = useTranslation();
  const offline = useOffline();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [sort, setSort] = useState<Sort>("newest");
  const [params] = useSearchParams();
  const { reload: reloadSession } = useSession();
  const requestHeading = useRef<HTMLHeadingElement>(null);
  // The heading to move focus to once the list has changed after a decision.
  const [focusId, setFocusId] = useState<string | null>(null);
  const linked = params.get("request");
  const [linkedDone, setLinkedDone] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState({ kind: "loading" });
    // Both answers are read, and the first failure that says something decides: a 403 for anyone
    // but the administrator, offline when the device is, otherwise a failure.
    const [admin, requests] = await Promise.allSettled([getAdmin(), getJoinRequests()]);
    if (admin.status === "fulfilled" && requests.status === "fulfilled") {
      setState({ kind: "ok", users: admin.value.users, requests: requests.value });
      return;
    }
    const failures = [admin, requests].flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    setState(
      failures.some((f) => f instanceof ApiError && f.status === 403)
        ? { kind: "forbidden" }
        : failures.some((f) => f instanceof OfflineError)
          ? { kind: "offline" }
          : { kind: "failed" },
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load, offline]);

  // `/admin?request=<id>` scrolls to that card and focuses its heading (a notification opens it),
  // or says the request was already decided (feature 7b contracts/screens.md).
  const requests = state.kind === "ok" ? state.requests.requests : null;
  useEffect(() => {
    if (!linked || !requests || linkedDone) return;
    setLinkedDone(true);
    const heading = document.getElementById(`request-heading-${linked}`);
    if (heading) {
      heading.scrollIntoView?.({ block: "start" });
      heading.focus();
    } else {
      announce(t("admin.requests.decided"));
      setLinkedDone(true);
    }
  }, [linked, requests, linkedDone, t]);

  // After a decision, focus goes to the next card's heading, or to the section's heading.
  useEffect(() => {
    if (!focusId) return;
    (focusId === "section"
      ? requestHeading.current
      : document.getElementById(`request-heading-${focusId}`)
    )?.focus();
    setFocusId(null);
  }, [focusId, requests]);

  const decided = (id: string) => {
    if (state.kind !== "ok") return;
    const list = state.requests.requests;
    const at = list.findIndex((request) => request.id === id);
    const next = list[at + 1] ?? list[at - 1];
    const remaining = list.filter((request) => request.id !== id);
    const wasUnbacked = list[at]?.via.kind === "none";
    setState({
      ...state,
      requests: {
        requests: remaining,
        unbackedOpen: Math.max(0, state.requests.unbackedOpen - (wasUnbacked ? 1 : 0)),
      },
    });
    setFocusId(next ? next.id : "section");
    // The badge on the Admin link follows.
    void reloadSession();
    // An approval adds a user to the lists below.
    void load(true);
  };

  const users = state.kind === "ok" ? state.users : null;
  const sorted = useMemo(() => {
    if (!users) return [];
    const collator = new Intl.Collator(i18n.language);
    const copy = [...users];
    if (sort === "name") copy.sort((a, b) => collator.compare(a.name, b.name));
    else if (sort === "lastActive") {
      copy.sort((a, b) => (b.lastActiveAt ?? -Infinity) - (a.lastActiveAt ?? -Infinity));
    } else copy.sort((a, b) => b.signedUpAt - a.signedUpAt);
    return copy;
  }, [users, sort, i18n.language]);
  const fresh = useMemo(() => {
    const since = Date.now() - 30 * day;
    return (users ?? [])
      .filter((user) => user.signedUpAt >= since)
      .sort((a, b) => b.signedUpAt - a.signedUpAt);
  }, [users]);

  const replace = (updated: AdminUser) =>
    setState((current) =>
      current.kind === "ok"
        ? {
            ...current,
            users: current.users.map((u) => (u.id === updated.id ? updated : u)),
          }
        : current,
    );

  return (
    <Page title={t("admin.title")} back="/">
      <div role="status">
        {state.kind === "loading" ? <p>{t("common.loading")}</p> : null}
        {state.kind === "forbidden" ? <p>{t("admin.notAvailable")}</p> : null}
        {state.kind === "offline" ? <p className="muted">{t("admin.offline")}</p> : null}
        {state.kind === "failed" ? (
          <p className="message message-error">{t("admin.loadFailed")}</p>
        ) : null}
      </div>
      {state.kind === "failed" || state.kind === "offline" ? (
        <Button className="button button-secondary" onPress={() => void load()}>
          {t("admin.retry")}
        </Button>
      ) : null}

      {state.kind === "ok" ? (
        <>
          <section className="card" aria-labelledby="admin-requests-heading">
            <h2
              id="admin-requests-heading"
              ref={requestHeading}
              tabIndex={-1}
              className="section-heading"
            >
              <Icon name="personAdd" />
              {t("admin.requests.heading", { count: state.requests.requests.length })}
            </h2>
            {state.requests.requests.length === 0 ? (
              <p className="muted">{t("admin.requests.none")}</p>
            ) : (
              <ul className="request-list" aria-labelledby="admin-requests-heading">
                {state.requests.requests.map((request) => (
                  <JoinRequestCard
                    key={request.id}
                    request={request}
                    onDecided={decided}
                    onAlreadyDecided={() => void load(true)}
                  />
                ))}
              </ul>
            )}
          </section>

          <MuniInvitations />

          <InviteOnlySettings
            unbackedOpen={state.requests.unbackedOpen}
            onChanged={() => void load(true)}
          />

          <section className="card" aria-labelledby="admin-new-heading">
            <h2 id="admin-new-heading">
              {t("admin.new.heading")} ({fresh.length})
            </h2>
            {fresh.length === 0 ? (
              <p className="muted">{t("admin.new.none")}</p>
            ) : (
              <ul className="admin-users">
                {fresh.map((user) => (
                  <AdminUserRow key={user.id} user={user} onChange={replace} />
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="admin-users-heading">
            <h2 id="admin-users-heading">
              {t("admin.users.heading")} ({state.users.length})
            </h2>
            <Select
              className="field admin-sort"
              selectedKey={sort}
              onSelectionChange={(key) => setSort(key as Sort)}
            >
              <Label>{t("admin.users.sort")}</Label>
              <Button className="button button-secondary select-button">
                <SelectValue />
                <Icon name="chevronDown" />
              </Button>
              <Popover className="popover">
                <ListBox className="listbox">
                  <ListBoxItem id="newest" className="listbox-item">
                    {t("admin.users.sort.newest")}
                  </ListBoxItem>
                  <ListBoxItem id="name" className="listbox-item">
                    {t("admin.users.sort.name")}
                  </ListBoxItem>
                  <ListBoxItem id="lastActive" className="listbox-item">
                    {t("admin.users.sort.lastActive")}
                  </ListBoxItem>
                </ListBox>
              </Popover>
            </Select>
            <ul className="admin-users">
              {sorted.map((user) => (
                <AdminUserRow key={user.id} user={user} onChange={replace} />
              ))}
            </ul>
          </section>

          <Allowlist />
        </>
      ) : null}
    </Page>
  );
}
