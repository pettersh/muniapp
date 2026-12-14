import { invitationToken } from "@muni/shared";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { announce } from "../components/announcer";
import { Page } from "../components/page";
import { useSession } from "../session";
import { storeMessages } from "../store/events";
import { resetDatabase } from "../store/db";
import {
  acceptInvitation,
  clearPendingInvitation,
  declineInvitation,
  lookupInvitation,
  pendingInvitation,
  setPendingInvitation,
} from "../store/sharing";
import { idle, stopSync } from "../store/sync";

/**
 * Keeps the token from `/invite#<token>` in this tab before anything else runs, so it survives the
 * sign-in that a person without a session goes through first (feature 4 contracts/local-store.md
 * "Pending invitation"). The fragment never reaches the server.
 */
export function useInvitationFromFragment(): void {
  const { hash } = useLocation();
  const token = hash.startsWith("#") ? hash.slice(1) : "";
  if (token && invitationToken.safeParse(token).success && pendingInvitation() !== token) {
    setPendingInvitation(token);
  }
}

type State =
  | { kind: "checking" }
  | { kind: "none" }
  | { kind: "offline" }
  | { kind: "failed" }
  | { kind: "unavailable" }
  | { kind: "valid"; listName: string; inviterName: string };

/**
 * The invitation page (US1, research R11): "«inviter» has invited you to «list»" with "Join" and
 * "No thanks". A member is taken to the list; a link that no longer works says to ask for a new
 * one; offline says joining needs a connection.
 */
export function InvitePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const session = useSession();
  const [state, setState] = useState<State>({ kind: "checking" });
  const [busy, setBusy] = useState(false);
  const token = pendingInvitation();

  // The token is taken out of the address bar once it is kept.
  useEffect(() => {
    if (location.hash) void navigate("/invite", { replace: true });
  }, [location.hash, navigate]);

  useEffect(() => {
    if (!token) {
      setState({ kind: "none" });
      return;
    }
    let cancelled = false;
    void lookupInvitation(token).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setState({ kind: result.reason === "offline" ? "offline" : "failed" });
        return;
      }
      const answer = result.value;
      if (answer.status === "member") {
        clearPendingInvitation();
        storeMessages.emit({ kind: "info", text: t("invite.member") });
        void navigate(`/lists/${answer.listId}`, { replace: true });
        return;
      }
      if (answer.status === "unavailable") {
        clearPendingInvitation();
        setState({ kind: "unavailable" });
        return;
      }
      setState({ kind: "valid", listName: answer.listName, inviterName: answer.inviterName });
    });
    return () => {
      cancelled = true;
    };
    // The token is read once per visit.
  }, []);

  const join = async () => {
    if (!token || state.kind !== "valid") return;
    setBusy(true);
    const result = await acceptInvitation(token);
    setBusy(false);
    if (!result.ok) {
      if (result.reason === "unavailable") clearPendingInvitation();
      setState({
        kind:
          result.reason === "offline"
            ? "offline"
            : result.reason === "unavailable"
              ? "unavailable"
              : "failed",
      });
      return;
    }
    clearPendingInvitation();
    announce(t("invite.joined", { list: state.listName }));
    void navigate(`/lists/${result.value.listId}`, { replace: true });
  };

  const decline = async () => {
    if (!token) return;
    setBusy(true);
    const result = await declineInvitation(token);
    setBusy(false);
    if (!result.ok) {
      setState({ kind: result.reason === "offline" ? "offline" : "failed" });
      return;
    }
    clearPendingInvitation();
    if (result.value.accountDeleted) {
      // The account made through this link is gone: so is everything on the device.
      stopSync();
      await idle();
      await resetDatabase().catch(() => undefined);
      session.clear({ info: "declined" });
      return;
    }
    announce(t("invite.declined"));
    void navigate("/", { replace: true });
  };

  let body: ReactNode;
  switch (state.kind) {
    case "checking":
      body = <p role="status">{t("invite.checking")}</p>;
      break;
    case "none":
    case "unavailable":
    case "offline":
    case "failed":
      body = (
        <>
          <p role="alert" className="message">
            {t(`invite.${state.kind}`)}
          </p>
          {state.kind === "offline" || state.kind === "failed" ? null : (
            <Link href="/" className="button button-secondary">
              {t("invite.home")}
            </Link>
          )}
        </>
      );
      break;
    case "valid":
      body = (
        <>
          <p className="invite-text">
            {t("invite.valid", { inviter: state.inviterName, list: state.listName })}
          </p>
          <div className="actions">
            <Button
              className="button button-secondary"
              onPress={() => void decline()}
              isDisabled={busy}
            >
              {t("invite.decline")}
            </Button>
            <Button className="button" onPress={() => void join()} isPending={busy}>
              {t("invite.join")}
            </Button>
          </div>
        </>
      );
      break;
  }

  return <Page title={t("invite.title")}>{body}</Page>;
}

/** `/invite`: keeps the token first, then needs a session like any page. */
export function InviteRoute({ children }: { children: ReactNode }) {
  useInvitationFromFragment();
  return children;
}
