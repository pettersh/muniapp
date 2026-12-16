import type { UsageResponse, UsageStats } from "@muni/shared";
import { useCallback, useEffect, useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { ApiError, getUsage, OfflineError, useOffline } from "../api";
import { BarChart } from "../components/bar-chart";
import { HealthSection } from "../components/health-section";
import { Page } from "../components/page";

type State =
  | { kind: "loading" }
  | { kind: "ok"; usage: UsageResponse }
  | { kind: "forbidden" }
  | { kind: "offline" }
  | { kind: "failed" };

/**
 * Usage and health (feature 7 US5, research R16): the administrator's figures as counts and small
 * charts. It holds no user, list or task. The server decides: anyone else gets 403 and "not
 * available". It needs a connection (FR-022).
 */
export function UsagePage() {
  const { t, i18n } = useTranslation();
  const offline = useOffline();
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      setState({ kind: "ok", usage: await getUsage(timeZone) });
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

  const format = new Intl.NumberFormat(i18n.language);
  const n = (value: number) => format.format(value);

  return (
    <Page title={t("usage.title")} back="/">
      <div role="status">
        {state.kind === "loading" ? <p>{t("common.loading")}</p> : null}
        {state.kind === "forbidden" ? <p>{t("admin.notAvailable")}</p> : null}
        {state.kind === "offline" ? <p className="muted">{t("usage.offline")}</p> : null}
        {state.kind === "failed" ? (
          <p className="message message-error">{t("usage.loadFailed")}</p>
        ) : null}
      </div>
      {state.kind === "failed" || state.kind === "offline" ? (
        <Button className="button button-secondary" onPress={() => void load()}>
          {t("admin.retry")}
        </Button>
      ) : null}
      {state.kind === "ok" ? (
        <>
          <Figures stats={state.usage.stats} n={n} />
          <HealthSection health={state.usage.health} />
        </>
      ) : null}
    </Page>
  );
}

function Figures({ stats, n }: { stats: UsageStats; n: (value: number) => string }) {
  const { t, i18n } = useTranslation();
  const total = stats.users.total;
  const share = (count: number) => t("usage.share", { count: n(count), total: n(total) });
  const deviceTotal =
    stats.devices.ios + stats.devices.android + stats.devices.desktop + stats.devices.other;
  const weekday = new Intl.DateTimeFormat(i18n.language, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

  return (
    <div className="usage">
      <section>
        <BarChart
          caption={t("usage.users")}
          rows={[
            { key: "total", label: t("usage.users"), value: total },
            {
              key: "month",
              label: t("usage.active.month"),
              value: stats.activeUsers.month,
              text: share(stats.activeUsers.month),
            },
            {
              key: "week",
              label: t("usage.active.week"),
              value: stats.activeUsers.week,
              text: share(stats.activeUsers.week),
            },
            {
              key: "day",
              label: t("usage.active.day"),
              value: stats.activeUsers.day,
              text: share(stats.activeUsers.day),
            },
          ]}
        />
        <p className="muted">
          {t("usage.activeBlocked", {
            active: n(stats.users.active),
            blocked: n(stats.users.blocked),
          })}
        </p>
      </section>

      <section aria-labelledby="usage-lists">
        <h2 id="usage-lists">{t("usage.listsAndTasks")}</h2>
        <dl className="usage-numbers">
          <div>
            <dt>{t("usage.lists")}</dt>
            <dd>{n(stats.lists)}</dd>
          </div>
          <div>
            <dt>{t("usage.openTasks")}</dt>
            <dd>{n(stats.openTasks)}</dd>
          </div>
          <div>
            <dt>{t("usage.completedTasks")}</dt>
            <dd>{n(stats.completedTasks)}</dd>
          </div>
        </dl>
      </section>

      <section>
        <BarChart
          columns
          caption={t("usage.completedPerDay")}
          rows={stats.completedPerDay.map((day, index) => ({
            key: day.date,
            label:
              index === stats.completedPerDay.length - 1
                ? `${weekday.format(new Date(`${day.date}T00:00:00Z`))}, ${t("usage.today")}`
                : weekday.format(new Date(`${day.date}T00:00:00Z`)),
            value: day.count,
          }))}
        />
      </section>

      <section>
        <BarChart
          caption={t("usage.features")}
          rows={[
            {
              key: "sharing",
              label: t("usage.feature.sharing"),
              value: stats.features.sharing,
              text: share(stats.features.sharing),
            },
            {
              key: "myDay",
              label: t("usage.feature.myDay"),
              value: stats.features.myDay,
              text: share(stats.features.myDay),
            },
            {
              key: "reminders",
              label: t("usage.feature.reminders"),
              value: stats.features.reminders,
              text: share(stats.features.reminders),
            },
          ]}
        />
      </section>

      <section>
        <BarChart
          caption={t("usage.devices", { total: n(deviceTotal) })}
          rows={(["ios", "android", "desktop", "other"] as const).map((platform) => ({
            key: platform,
            label: t(`usage.device.${platform}`),
            value: stats.devices[platform],
          }))}
        />
      </section>
    </div>
  );
}
