import {
  sessionStatusResponse,
  signInErrorMessageKey,
  type SessionStatusResponse,
} from "@muni/shared";
import { useCallback, useEffect, useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router";
import { api, ApiError, getAbout, OfflineError } from "../api";
import { CodeEntry } from "../components/code-entry";
import { Page } from "../components/page";
import { useSession } from "../session";
import { startSignIn } from "../sign-in-flow";

/** The sign-in page (US1): the Microsoft button, error messages, and the handoff's code entry. */
export function SignInPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const session = useSession();
  const [signIn, setSignIn] = useState<SessionStatusResponse["signIn"] | "offline" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const next = params.get("next");
  const errorCode = params.get("error");
  const info = params.get("info");
  // The administrator's "Run by" text, for people without an account (feature 7b FR-003).
  const [runBy, setRunBy] = useState<string | null>(null);

  useEffect(() => {
    void getAbout()
      .then((about) => setRunBy(about.runBy))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    api("/api/session-status")
      .then((body) => setSignIn(sessionStatusResponse.parse(body).signIn))
      .catch((error: unknown) =>
        setSignIn(error instanceof OfflineError ? "offline" : "available"),
      );
  }, []);

  const { reload } = session;
  const onSignedIn = useCallback(
    (target: string) => {
      setReturnTo(target);
      void reload();
    },
    [reload],
  );

  if (session.status === "signedIn") return <Navigate to={returnTo ?? next ?? "/"} replace />;
  // A refused sign-in because the person has no account goes on to the join page (feature 7b).
  if (errorCode === "join_needed") return <Navigate to="/join" replace />;

  const start = async () => {
    setFailure(null);
    setStarting(true);
    try {
      await startSignIn(next);
    } catch (error) {
      setStarting(false);
      if (error instanceof OfflineError) setFailure(t("signIn.offline"));
      else if (error instanceof ApiError && error.status === 429)
        setFailure(t("signIn.tooManyAttempts"));
      else if (error instanceof ApiError && error.status === 503)
        setFailure(t("signIn.error.unavailable"));
      else setFailure(t("signIn.error.generic"));
    }
  };

  const message =
    failure ??
    (signIn === "offline"
      ? t("signIn.offline")
      : errorCode
        ? t(signInErrorMessageKey(errorCode))
        : null);
  // After declining an invitation, or deleting the account (feature 4).
  const infoText =
    info === "declined"
      ? t("signIn.info.declined")
      : info === "accountDeleted"
        ? t("signIn.info.accountDeleted")
        : null;

  return (
    <Page title={t("signIn.title")} heading={t("app.name")}>
      <p>{t("signIn.intro")}</p>
      {infoText ? (
        <p role="status" className="message">
          {infoText}
        </p>
      ) : null}
      <p role="alert" className="message message-error">
        {message}
      </p>
      {signIn === "not_configured" ? (
        <p className="message">{t("signIn.notConfigured")}</p>
      ) : (
        <Button
          className="button"
          onPress={() => void start()}
          isPending={starting}
          isDisabled={signIn === null}
        >
          {starting ? t("signIn.redirecting") : t("signIn.button")}
        </Button>
      )}
      <p className="invite-only">{t("inviteOnly.line")}</p>
      {runBy ? <p className="run-by">{runBy}</p> : null}
      <CodeEntry onSignedIn={onSignedIn} />
    </Page>
  );
}
