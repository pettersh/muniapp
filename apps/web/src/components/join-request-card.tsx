import { costShare, type JoinRequestItem, type JoinWarning } from "@muni/shared";
import { useState } from "react";
import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import {
  approveJoinRequest,
  ApiError,
  declineJoinRequest,
  OfflineError,
  overLimitOf,
} from "../api";
import { announce } from "./announcer";
import { formatMoney } from "./health-section";
import { Icon } from "./icon";
import { OverLimitDialog } from "./over-limit-dialog";

/** "2 hours ago", "yesterday": a relative time in the language in use. */
function relativeTime(ms: number, language: string, now = Date.now()): string {
  const formatter = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const seconds = Math.round((ms - now) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return formatter.format(Math.round(seconds / size), unit);
  }
  return formatter.format(0, "minute");
}

/**
 * One request to join (feature 7b contracts/screens.md "1. Requests to join"). The verdict comes
 * first, as text with an icon and never colour alone, then the person, then the numbers behind the
 * verdict, then "Approve" and "Decline", which name the person. The message is plain text in a
 * quote. The verdict and its warnings come from the server's `assessJoinRequest` (research R10);
 * the card only words them. The heading takes focus when the page asks for it.
 */
export function JoinRequestCard({
  request,
  onDecided,
  onAlreadyDecided,
}: {
  request: JoinRequestItem;
  /** Called after an approval or a decline, so the page can focus the next card. */
  onDecided: (id: string) => void;
  /** Called when the server says the request was decided already, so the page reloads. */
  onAlreadyDecided: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [over, setOver] = useState<{ users: number; limit: number } | null>(null);
  const { signals, assessment } = request;
  const backer =
    request.via.kind === "list"
      ? (request.via.backerName ?? t("admin.requests.deletedBacker"))
      : null;
  const others = Math.max(0, signals.ifAllApproved - signals.users - 1);
  const warnings = assessment.warnings.length;

  const formatDate = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long" }).format(ms);
  const formatMonth = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, { month: "long", year: "numeric" }).format(ms);

  const warningText = (warning: JoinWarning) =>
    warning === "over_limit"
      ? t("admin.requests.warning.over_limit", {
          after: signals.users + 1,
          limit: signals.limit,
        })
      : warning === "cost_near_budget"
        ? t("admin.requests.warning.cost_near_budget", {
            percent: Math.floor((costShare(signals.cost) ?? 0) * 100),
          })
        : t(`admin.requests.warning.${warning}`, { backer: backer ?? "" });

  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.status === 409 && error.body?.error === "decided") {
      announce(t("admin.requests.decided"));
      onAlreadyDecided();
    } else {
      announce(t(error instanceof OfflineError ? "admin.offline" : "admin.requests.failed"));
    }
  };

  const approve = async (confirmOverLimit: boolean) => {
    setBusy(true);
    try {
      await approveJoinRequest(request.id, confirmOverLimit);
      setOver(null);
      announce(t("admin.requests.approved", { name: request.name }));
      onDecided(request.id);
    } catch (error) {
      const numbers = overLimitOf(error);
      if (numbers) setOver(numbers);
      else {
        setOver(null);
        failed(error);
      }
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    setDeclining(false);
    setBusy(true);
    try {
      await declineJoinRequest(request.id);
      announce(t("admin.requests.declined"));
      onDecided(request.id);
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="card request-card" id={`request-${request.id}`}>
      <h3 id={`request-heading-${request.id}`} tabIndex={-1} className="request-name">
        {request.name}
      </h3>

      <div className={warnings > 0 ? "verdict verdict-warning" : "verdict verdict-ok"}>
        <p className="verdict-title">
          <Icon name={warnings > 0 ? "warning" : "checkmarkCircleFilled"} />
          {warnings > 0
            ? t("admin.requests.verdict.warnings", { count: warnings })
            : t("admin.requests.verdict.ok")}
        </p>
        {warnings > 0 ? (
          <ul className="verdict-list">
            {assessment.warnings.map((warning) => (
              <li key={warning}>
                {warningText(warning)}
                {warning === "health" ? (
                  <ul>
                    {signals.health.warnings.map((health) => (
                      <li key={health}>{t(`health.warning.${health}`)}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {assessment.notes.map((note) => (
          <p key={note} className="verdict-note">
            {t(`admin.requests.note.${note}`)}
          </p>
        ))}
      </div>

      <dl className="request-person">
        <div>
          <dt>{t("admin.user.email")}</dt>
          <dd>{request.email}</dd>
        </div>
        {request.message ? (
          <div>
            <dt>{t("admin.requests.message")}</dt>
            <dd>
              <blockquote className="request-message">{request.message}</blockquote>
            </dd>
          </div>
        ) : null}
      </dl>
      <p className="muted">
        {t("admin.requests.asked", { when: relativeTime(request.requestedAt, i18n.language) })}
        {" · "}
        {t("admin.requests.expires", { date: formatDate(request.expiresAt) })}
      </p>
      <p>
        {backer !== null
          ? t("admin.requests.via.list", { name: backer })
          : t("admin.requests.via.none")}
      </p>

      <ul className="request-numbers" aria-label={t("admin.requests.numbers")}>
        <li>
          {others === 0
            ? t("admin.requests.usersAlone", {
                users: signals.users,
                limit: signals.limit,
                after: signals.ifAllApproved,
              })
            : t("admin.requests.users", {
                count: others,
                users: signals.users,
                limit: signals.limit,
                after: signals.ifAllApproved,
              })}
        </li>
        <li>{t("admin.requests.active", { active: signals.active, users: signals.users })}</li>
        {signals.backer ? (
          <li>
            {t("admin.requests.backer", {
              name: backer ?? "",
              since: formatMonth(signals.backer.since),
              count: signals.backer.broughtIn,
              active: signals.backer.broughtInActive,
              blocked: signals.backer.broughtInBlocked,
            })}
          </li>
        ) : null}
        <li>
          {signals.health.warnings.length > 0
            ? t("admin.requests.healthWarnings", { count: signals.health.warnings.length })
            : t("admin.requests.health")}
        </li>
        {signals.cost.state === "ok" ? (
          <li>
            {t(
              signals.cost.forecast === null
                ? "admin.requests.cost"
                : "admin.requests.costForecast",
              {
                spent: formatMoney(signals.cost.spent, signals.cost.currency, i18n.language),
                budget: formatMoney(signals.cost.budget, signals.cost.currency, i18n.language),
                forecast: formatMoney(
                  signals.cost.forecast ?? 0,
                  signals.cost.currency,
                  i18n.language,
                ),
              },
            )}
          </li>
        ) : null}
      </ul>

      <div className="actions">
        <Button
          className="button button-secondary"
          aria-label={t("admin.requests.declineLabel", { name: request.name })}
          isDisabled={busy}
          onPress={() => setDeclining(true)}
        >
          {t("admin.requests.decline")}
        </Button>
        <Button
          className="button"
          aria-label={t("admin.requests.approveLabel", { name: request.name })}
          isPending={busy}
          onPress={() => void approve(false)}
        >
          {t("admin.requests.approve")}
        </Button>
      </div>

      <Modal className="modal" isDismissable isOpen={declining} onOpenChange={setDeclining}>
        <Dialog role="alertdialog" className="dialog">
          <Heading slot="title">
            {t("admin.requests.decline.confirmTitle", { name: request.name })}
          </Heading>
          <p>{t("admin.requests.decline.confirmBody")}</p>
          <div className="actions">
            <Button className="button button-secondary" onPress={() => setDeclining(false)}>
              {t("common.cancel")}
            </Button>
            <Button className="button button-danger" onPress={() => void decline()}>
              {t("admin.requests.decline.confirm")}
            </Button>
          </div>
        </Dialog>
      </Modal>

      <OverLimitDialog
        numbers={over}
        action="approve"
        onCancel={() => setOver(null)}
        onConfirm={() => void approve(true)}
      />
    </li>
  );
}
