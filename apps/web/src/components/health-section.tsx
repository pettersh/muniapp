import type { HealthWarning, InstallationHealth } from "@muni/shared";
import { useTranslation } from "react-i18next";
import { Icon } from "./icon";

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;
const day = 24 * hour;

/** "30 seconds ago", "2 minutes ago", "3 hours ago", "2 days ago". */
export function relativeAgo(then: number, now: number, language: string): string {
  const formatter = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const age = Math.max(0, now - then);
  if (age < minute) return formatter.format(-Math.floor(age / second), "second");
  if (age < hour) return formatter.format(-Math.floor(age / minute), "minute");
  if (age < day) return formatter.format(-Math.floor(age / hour), "hour");
  return formatter.format(-Math.floor(age / day), "day");
}

/** "3.4 MB": the size in the units of 1,000, as file sizes are usually told. */
function megabytes(bytes: number, language: string): string {
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  if (bytes < 1_000_000) return `${format.format(bytes / 1000)} kB`;
  return `${format.format(bytes / 1_000_000)} MB`;
}

/** An amount in the currency Azure gives, in whole units, in the language in use. */
export function formatMoney(amount: number, currency: string, language: string): string {
  try {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${new Intl.NumberFormat(language).format(Math.round(amount))}`;
  }
}

/**
 * The health section of the Usage and health page (feature 8 US6, contracts/screens.md): a summary
 * first, then each figure as a row. Warnings come from the server's `assessHealth`; the app never
 * judges on its own. A warning shows as an icon with the warning's text as its name, never colour
 * alone. Counts and times only (FR-027).
 */
export function HealthSection({
  health,
  now = Date.now(),
}: {
  health: InstallationHealth;
  now?: number;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const warnings = health.assessment.warnings;
  const number = new Intl.NumberFormat(language);
  const exact = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });

  const flag = (...which: HealthWarning[]) =>
    which
      .filter((warning) => warnings.includes(warning))
      .map((warning) => (
        <span
          key={warning}
          role="img"
          aria-label={t(`health.warning.${warning}`)}
          className="health-flag"
        >
          <Icon name="warning" />
        </span>
      ));

  const ago = (at: number) => (
    <time dateTime={new Date(at).toISOString()} title={exact.format(at)}>
      {relativeAgo(at, now, language)}
      <span className="visually-hidden"> ({exact.format(at)})</span>
    </time>
  );

  const row = (label: string, value: React.ReactNode, icons?: React.ReactNode) => (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        {icons}
      </dd>
    </div>
  );

  const money = (amount: number, currency: string) => formatMoney(amount, currency, language);

  const duration = (seconds: number) => {
    const [value, unit] =
      seconds < 60
        ? [Math.round(seconds), "second"]
        : seconds < 3600
          ? [Math.round(seconds / 60), "minute"]
          : [Math.round(seconds / 3600), "hour"];
    return new Intl.NumberFormat(language, {
      style: "unit",
      unit,
      unitDisplay: "long",
    }).format(value as number);
  };

  const { backup, reminders, errors, cost } = health;

  return (
    <section aria-labelledby="health-heading" className="health">
      <h2 id="health-heading">{t("health.heading")}</h2>

      <div
        className={warnings.length > 0 ? "verdict verdict-warning" : "verdict verdict-ok"}
        role="status"
      >
        <p className="verdict-title">
          <Icon name={warnings.length > 0 ? "warning" : "checkmarkCircleFilled"} />
          {warnings.length > 0
            ? t("health.summary.warnings", { count: warnings.length })
            : t("health.summary.ok")}
        </p>
        {warnings.length > 0 ? (
          <ul className="verdict-list">
            {warnings.map((warning) => (
              <li key={warning}>{t(`health.warning.${warning}`)}</li>
            ))}
          </ul>
        ) : null}
      </div>

      <h3>{t("health.server")}</h3>
      <dl className="health-rows">
        {row(t("health.release"), health.release)}
        {row(t("health.started"), ago(health.startedAt))}
        {row(t("health.live"), number.format(health.liveConnections))}
      </dl>

      <h3>{t("health.backup")}</h3>
      <dl className="health-rows">
        {backup.state === "off"
          ? row(t("health.backup"), t("health.backup.off"))
          : [
              <div key="copy">
                <dt>{t("health.backup.lastCopy")}</dt>
                <dd>
                  {backup.lastCopyAt === null ? t("health.backup.noCopy") : ago(backup.lastCopyAt)}
                  {flag("backup_error")}
                </dd>
              </div>,
              backup.lagSeconds > 0 ? (
                <div key="wait">
                  <dt>{t("health.backup.waiting")}</dt>
                  <dd>
                    {duration(backup.lagSeconds)}
                    {flag("backup_behind")}
                  </dd>
                </div>
              ) : null,
            ]}
      </dl>

      <h3>{t("health.database")}</h3>
      <dl className="health-rows">
        {row(t("health.databaseSize"), megabytes(health.databaseBytes, language))}
      </dl>

      <h3>{t("health.reminders")}</h3>
      <dl className="health-rows">
        {row(
          t("health.reminders.lastCheck"),
          reminders.lastCheckAt === null ? t("health.reminders.never") : ago(reminders.lastCheckAt),
          flag("reminders_stopped"),
        )}
        {row(t("health.reminders.late"), number.format(reminders.late), flag("reminders_late"))}
        {row(t("health.reminders.missed"), number.format(reminders.missed))}
      </dl>

      <h3>{t("health.errors")}</h3>
      <dl className="health-rows">
        {row(t("health.errors.server"), number.format(errors.server), flag("server_errors"))}
        {row(t("health.errors.client"), number.format(errors.client), flag("client_errors"))}
        {row(t("health.errors.push"), number.format(errors.pushFailed))}
      </dl>
      {errors.countedSince !== null ? (
        <p className="muted">
          {t("health.errors.countedSince", {
            time: new Intl.DateTimeFormat(language, { timeStyle: "short" }).format(
              errors.countedSince,
            ),
          })}
        </p>
      ) : null}

      <h3>{t("health.cost")}</h3>
      <dl className="health-rows">
        {cost.state === "ok" ? (
          <div>
            <dt>{t("health.cost")}</dt>
            <dd className="health-lines">
              <span>
                {t("health.cost.ok", {
                  spent: money(cost.spent, cost.currency),
                  budget: money(cost.budget, cost.currency),
                })}
                {flag("cost_near_budget", "cost_over_budget")}
              </span>
              <span>
                {cost.forecast === null
                  ? t("health.cost.noForecast")
                  : t("health.cost.forecast", { amount: money(cost.forecast, cost.currency) })}
              </span>
              <span title={exact.format(cost.readAt)}>
                {t("health.cost.readAt", { time: relativeAgo(cost.readAt, now, language) })}
                <span className="visually-hidden"> ({exact.format(cost.readAt)})</span>
              </span>
            </dd>
          </div>
        ) : cost.state === "unavailable" ? (
          <div>
            <dt>{t("health.cost")}</dt>
            <dd className="health-lines">
              <span>{t("health.cost.unavailable")}</span>
              {cost.readAt !== null ? (
                <span title={exact.format(cost.readAt)}>
                  {t("health.cost.lastReading", {
                    time: relativeAgo(cost.readAt, now, language),
                  })}
                  <span className="visually-hidden"> ({exact.format(cost.readAt)})</span>
                </span>
              ) : null}
            </dd>
          </div>
        ) : (
          row(t("health.cost"), t("health.cost.notConfigured"))
        )}
      </dl>
    </section>
  );
}
