import { codePoints, joinMessageMaxLength, type JoinState } from "@muni/shared";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Dialog, Heading, Label, Modal, TextArea, TextField } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { getAbout, useOffline } from "../api";
import { announce } from "../components/announcer";
import { Page } from "../components/page";
import { useSession } from "../session";
import { startSignIn } from "../sign-in-flow";
import {
  acceptMuniInvitation,
  clearPendingMuniInvitation,
  getJoinState,
  leaveJoin,
  sendJoinRequest,
  withdrawJoinRequest,
  type JoinResult,
} from "../store/join";

type View =
  | { kind: "loading" }
  | { kind: "noPass" }
  | { kind: "offline" }
  | { kind: "failed" }
  | { kind: "state"; state: JoinState };

/**
 * The join page (feature 7b contracts/screens.md "The join page"): one page for every state of a
 * person without an account, read from `GET /api/join`. The state, not the way the person came,
 * decides what they see. It needs no session. The administrator's name is never shown here, except
 * on the administrator's own invitation to Muni (FR-003). Asking, withdrawing and joining need a
 * connection (FR-033). A name from another person is plain text, never a link.
 */
export function JoinPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const session = useSession();
  const offline = useOffline();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [runBy, setRunBy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const stateHeading = useRef<HTMLParagraphElement>(null);

  const show = useCallback((result: JoinResult) => {
    if (result.kind === "state") setView({ kind: "state", state: result.state });
    else setView({ kind: result.kind });
  }, []);

  useEffect(() => {
    void getJoinState().then(show);
    // The "Run by" text is public, so it shows even when there is no pass.
    void getAbout()
      .then((about) => setRunBy(about.runBy))
      .catch(() => undefined);
  }, [show]);

  const shown = view.kind === "state" ? view.state.state : view.kind;
  // Focus moves to the state's text when it changes, so a screen reader reads what is new.
  const firstShown = useRef(true);
  useEffect(() => {
    if (shown === "loading") return;
    if (firstShown.current) {
      firstShown.current = false;
      return;
    }
    stateHeading.current?.focus();
  }, [shown]);

  const formatDate = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long" }).format(ms);

  const leave = async () => {
    setBusy(true);
    await leaveJoin();
    clearPendingMuniInvitation();
    void navigate("/sign-in", { replace: true });
  };

  const ask = async () => {
    setProblem(null);
    setBusy(true);
    const result = await sendJoinRequest(message);
    setBusy(false);
    if (result.kind === "offline") return setProblem(t("join.offline"));
    if (result.kind === "failed") return setProblem(t("join.failed"));
    if (result.kind === "noPass") return setView({ kind: "noPass" });
    show(result);
    if (result.state.state === "waiting") announce(t("join.sent"));
  };

  const withdraw = async () => {
    setWithdrawing(false);
    setProblem(null);
    setBusy(true);
    const result = await withdrawJoinRequest();
    setBusy(false);
    if (result.kind === "offline") return setProblem(t("join.offline"));
    if (result.kind === "failed") return setProblem(t("join.failed"));
    show(result);
    announce(t("join.withdrawn"));
  };

  const join = async () => {
    setProblem(null);
    setBusy(true);
    const result = await acceptMuniInvitation();
    setBusy(false);
    if (result === "offline") return setProblem(t("join.offline"));
    if (result === "failed") return setProblem(t("join.failed"));
    if (result === "unavailable") return setProblem(t("join.unavailable"));
    clearPendingMuniInvitation();
    if (result === "member") {
      void navigate("/sign-in", { replace: true });
      return;
    }
    // The server signed the person in: load the session, then the empty home page.
    await session.reload();
    void navigate("/", { replace: true });
  };

  const anotherAccount = async () => {
    setBusy(true);
    await leaveJoin();
    try {
      await startSignIn(null);
    } catch {
      setBusy(false);
      setProblem(t("signIn.error.generic"));
    }
  };

  const state = view.kind === "state" ? view.state : null;
  const needsConnection = offline || view.kind === "offline";
  const left = joinMessageMaxLength - codePoints(message);

  let body: ReactNode = null;
  let text: string | null = null;
  const actions: ReactNode[] = [];
  let withMessage = false;

  if (view.kind === "loading") text = t("common.loading");
  else if (view.kind === "offline") text = t("join.offline");
  else if (view.kind === "failed") text = t("join.failed");
  else if (view.kind === "noPass") {
    text = t("join.noPass");
    actions.push(
      <Button key="signin" className="button" onPress={() => void navigate("/sign-in")}>
        {t("join.signIn")}
      </Button>,
    );
  } else if (state) {
    const gone = "invitationGone" in state && state.invitationGone;
    const noThanks = (
      <Button
        key="no"
        className="button button-secondary"
        onPress={() => void leave()}
        isDisabled={busy}
      >
        {t("join.noThanks")}
      </Button>
    );
    const close = (
      <Button
        key="close"
        className="button button-secondary"
        onPress={() => void leave()}
        isDisabled={busy}
      >
        {t("join.close")}
      </Button>
    );
    switch (state.state) {
      case "ask":
        withMessage = true;
        text =
          state.via.kind === "list"
            ? t("join.ask.list", { inviter: state.via.inviterName, list: state.via.listName })
            : t("join.ask.none");
        body = gone ? <p className="message">{t("join.invitationGone")}</p> : null;
        actions.push(
          noThanks,
          <Button
            key="ask"
            className="button"
            onPress={() => void ask()}
            isPending={busy}
            isDisabled={needsConnection || left < 0}
          >
            {t("join.ask")}
          </Button>,
        );
        break;
      case "closed":
        text = t("join.closed");
        body = gone ? <p className="message">{t("join.invitationGone")}</p> : null;
        actions.push(close);
        break;
      case "waiting":
        text = t("join.waiting", { date: formatDate(state.expiresAt) });
        actions.push(
          <Button
            key="withdraw"
            className="button button-secondary"
            onPress={() => setWithdrawing(true)}
            isDisabled={busy || needsConnection}
          >
            {t("join.withdraw")}
          </Button>,
        );
        break;
      case "declined":
        text = t("join.declined", { date: formatDate(state.canAskAgainAt) });
        actions.push(close);
        break;
      case "expired":
        text = t("join.expired", { date: formatDate(state.canAskAgainAt) });
        actions.push(close);
        break;
      case "welcome":
        if (state.own) {
          text = t("join.welcome", { name: state.inviterName });
          actions.push(
            noThanks,
            <Button
              key="join"
              className="button"
              onPress={() => void join()}
              isPending={busy}
              isDisabled={needsConnection}
            >
              {t("join.join")}
            </Button>,
          );
        } else {
          text = t("join.welcomeNotOwn", { name: state.inviterName });
          actions.push(close);
        }
        break;
      case "member":
        text = t("join.member");
        actions.push(
          <Button key="signin" className="button" onPress={() => void navigate("/sign-in")}>
            {t("join.signIn")}
          </Button>,
        );
        break;
    }
  }

  return (
    <Page title={t("join.pageTitle")} heading={t("join.title")}>
      {runBy ? <p className="run-by">{runBy}</p> : null}
      <section className="card join-card" aria-live="polite">
        {state ? (
          <p className="join-email muted">
            {t("join.signedInAs", { email: state.email })}{" "}
            <Button className="link-button" onPress={() => void anotherAccount()} isDisabled={busy}>
              {t("join.useAnotherAccount")}
            </Button>
          </p>
        ) : null}
        <p ref={stateHeading} tabIndex={-1} className="join-text">
          {text}
        </p>
        {body}
        {withMessage ? (
          <TextField
            value={message}
            onChange={setMessage}
            isInvalid={left < 0}
            className="field"
            isDisabled={busy}
          >
            <Label>{t("join.message")}</Label>
            <TextArea className="input textarea" rows={3} />
            <p
              className={left < 0 ? "message message-error" : "muted"}
              aria-live={left <= 20 ? "polite" : "off"}
            >
              {left < 0 ? t("join.messageTooLong") : t("join.messageLeft", { count: left })}
            </p>
          </TextField>
        ) : null}
        {needsConnection && state ? <p className="muted">{t("join.offline")}</p> : null}
        <p role="alert" className="message message-error">
          {problem}
        </p>
        {actions.length > 0 ? <div className="actions">{actions}</div> : null}
      </section>

      <Modal className="modal" isDismissable isOpen={withdrawing} onOpenChange={setWithdrawing}>
        <Dialog role="alertdialog" className="dialog">
          <Heading slot="title">{t("join.withdraw.confirmTitle")}</Heading>
          <p>{t("join.withdraw.confirmBody")}</p>
          <div className="actions">
            <Button className="button button-secondary" onPress={() => setWithdrawing(false)}>
              {t("common.cancel")}
            </Button>
            <Button className="button button-danger" onPress={() => void withdraw()}>
              {t("join.withdraw.confirm")}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </Page>
  );
}
