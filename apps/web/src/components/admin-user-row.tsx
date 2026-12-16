import type { AdminUser } from "@muni/shared";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { blockUser, OfflineError, unblockUser } from "../api";
import { announce } from "./announcer";
import { UserInitials } from "./user-initials";

const day = 24 * 60 * 60 * 1000;

/** "today", "3 days ago", "2 months ago": whole days, then months and years. */
function relativeTime(then: number, now: number, language: string): string {
  const formatter = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const days = Math.max(0, Math.floor((now - then) / day));
  if (days < 30) return formatter.format(-days, "day");
  if (days < 365) return formatter.format(-Math.floor(days / 30), "month");
  return formatter.format(-Math.floor(days / 365), "year");
}

/**
 * Focuses `target` when it mounts inside a dialog. A child's effect runs before the dialog's own,
 * so the dialog then finds focus inside it and leaves it there.
 */
function FocusOnMount({ target }: { target: RefObject<HTMLElement | null> }) {
  useEffect(() => {
    target.current?.focus();
    // The dialog may still move focus to itself once it has entered. If so, take it back, unless
    // the user has moved on to another control.
    const timer = setTimeout(() => {
      const active = document.activeElement;
      if (active === document.body || active?.getAttribute("role") === "alertdialog") {
        target.current?.focus();
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [target]);
  return null;
}

/**
 * One user on the admin page (feature 7 contracts/screens.md "The user row"): initials, name,
 * email address, how they got in, sign-in method, sign-up date, last active, lists and status,
 * and "Block" or "Unblock" with a confirmation. The administrator has no button (FR-008).
 */
export function AdminUserRow({
  user,
  onChange,
}: {
  user: AdminUser;
  onChange: (user: AdminUser) => void;
}) {
  const { t, i18n } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const blocked = user.blockedAt !== null;
  const cancelRef = useRef<HTMLButtonElement>(null);

  const formatDate = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(ms);

  const via =
    user.via.kind === "admin"
      ? t("admin.via.admin")
      : user.via.kind === "allowlist"
        ? t("admin.via.allowlist")
        : user.via.kind === "request"
          ? user.via.backerName === null
            ? t("admin.via.requestNoBacker")
            : t("admin.via.request", { name: user.via.backerName })
          : user.via.kind === "muniInvitation"
            ? t("admin.via.muniInvitation")
            : user.via.inviterName === null
              ? t("admin.via.invitationDeleted")
              : t("admin.via.invitation", { name: user.via.inviterName });

  const change = async () => {
    setBusy(true);
    try {
      const updated = await (blocked ? unblockUser(user.id) : blockUser(user.id));
      setConfirming(false);
      onChange(updated);
      announce(t(blocked ? "admin.unblocked" : "admin.blocked", { name: user.name }));
    } catch (failure) {
      setConfirming(false);
      announce(t(failure instanceof OfflineError ? "admin.offline" : "admin.blockFailed"));
    } finally {
      setBusy(false);
    }
  };

  const lastActive = user.lastActiveAt;
  return (
    <li className="admin-user" aria-labelledby={`admin-user-${user.id}`}>
      <UserInitials name={user.name} />
      <div className="admin-user-main">
        <p className="admin-user-name">
          <span id={`admin-user-${user.id}`}>{user.name}</span>
          {user.isAdmin ? (
            <>
              {" "}
              <span className="muted">{t("admin.user.you")}</span>{" "}
              <span className="badge">{t("admin.user.administrator")}</span>
            </>
          ) : null}
        </p>
        <dl className="admin-user-details">
          <div>
            <dt>{t("admin.user.email")}</dt>
            <dd className="admin-user-email">{user.email}</dd>
          </div>
          <div>
            <dt>{t("admin.user.method")}</dt>
            <dd>
              {user.methods.map((method) => t(`admin.method.${method}`)).join(", ") || "–"}
              {" · "}
              {via}
            </dd>
          </div>
          <div>
            <dt>{t("admin.user.signedUp")}</dt>
            <dd>{formatDate(user.signedUpAt)}</dd>
          </div>
          <div>
            <dt>{t("admin.user.lastActive")}</dt>
            <dd>
              {lastActive === null ? (
                t("admin.user.neverActive")
              ) : (
                <time dateTime={new Date(lastActive).toISOString()} title={formatDate(lastActive)}>
                  {relativeTime(lastActive, Date.now(), i18n.language)}
                  <span className="visually-hidden"> ({formatDate(lastActive)})</span>
                </time>
              )}
            </dd>
          </div>
        </dl>
        <p className="admin-user-status">
          <span>{t("admin.user.lists", { count: user.listCount })}</span>
          {" · "}
          <span className={blocked ? "admin-user-blocked" : undefined}>
            {blocked
              ? t("admin.status.blocked", { date: formatDate(user.blockedAt!) })
              : t("admin.status.active")}
          </span>
        </p>
      </div>
      {user.isAdmin ? null : (
        <Button
          className="button button-secondary admin-user-action"
          aria-label={t(blocked ? "admin.unblockLabel" : "admin.blockLabel", { name: user.name })}
          onPress={() => setConfirming(true)}
        >
          {t(blocked ? "admin.unblock" : "admin.block")}
        </Button>
      )}
      <Modal
        className="modal"
        isDismissable
        isOpen={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
      >
        <Dialog role="alertdialog" className="dialog">
          <Heading slot="title">
            {t(blocked ? "admin.unblock.confirmTitle" : "admin.block.confirmTitle", {
              name: user.name,
            })}
          </Heading>
          <p>
            {t(blocked ? "admin.unblock.confirmBody" : "admin.block.confirmBody", {
              name: user.name,
            })}
          </p>
          <div className="actions">
            <Button
              ref={cancelRef}
              className="button button-secondary"
              onPress={() => setConfirming(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              className={blocked ? "button" : "button button-danger"}
              isPending={busy}
              onPress={() => void change()}
            >
              {t(blocked ? "admin.unblock.confirm" : "admin.block.confirm")}
            </Button>
          </div>
          <FocusOnMount target={cancelRef} />
        </Dialog>
      </Modal>
    </li>
  );
}
