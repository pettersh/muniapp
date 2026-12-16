import type { AdminUser } from "@muni/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { ApiError, getAdmin, OfflineError, useOffline } from "../api";
import { AdminUserRow } from "../components/admin-user-row";
import { Allowlist } from "../components/allowlist";
import { Icon } from "../components/icon";
import { Page } from "../components/page";

type State =
  | { kind: "loading" }
  | { kind: "ok"; users: AdminUser[] }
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

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      setState({ kind: "ok", users: (await getAdmin()).users });
    } catch (failure) {
      setState(
        failure instanceof OfflineError
          ? { kind: "offline" }
          : failure instanceof ApiError && failure.status === 403
            ? { kind: "forbidden" }
            : { kind: "failed" },
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, offline]);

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
        ? { kind: "ok", users: current.users.map((u) => (u.id === updated.id ? updated : u)) }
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
