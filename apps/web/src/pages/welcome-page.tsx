import { invitationToken } from "@muni/shared";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { api, ApiError, OfflineError } from "../api";
import { Page } from "../components/page";
import { useSession } from "../session";
import { startSignIn } from "../sign-in-flow";
import {
  clearPendingMuniInvitation,
  pendingMuniInvitation,
  setPendingMuniInvitation,
} from "../store/join";

/**
 * Keeps the token from `/welcome#<token>` in this tab before anything else runs, so it survives
 * the sign-in that a visitor goes through first. The fragment never reaches the server (feature 7b
 * contracts/screens.md "The invitation to Muni").
 */
export function useMuniInvitationFromFragment(): void {
  const { hash } = useLocation();
  const token = hash.startsWith("#") ? hash.slice(1) : "";
  if (token && invitationToken.safeParse(token).success && pendingMuniInvitation() !== token) {
    setPendingMuniInvitation(token);
  }
}

/**
 * The invitation to Muni, `/welcome#<token>` (feature 7b US5). It works like feature 4's `/invite`:
 * the token is kept and taken out of the address bar. A visitor is asked to sign in, and the
 * sign-in ends on `/join`, where "Join" creates the account. A person who already has an account is
 * told so, and the link stays unused. No session is needed to see this page.
 */
export function WelcomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const session = useSession();
  const token = pendingMuniInvitation();
  const [state, setState] = useState<"checking" | "none" | "member" | "failed">("checking");
  const [starting, setStarting] = useState(false);
  // A sign-in that could not start keeps the button, so the person can try again.
  const [problem, setProblem] = useState<string | null>(null);

  // The token is taken out of the address bar once it is kept.
  useEffect(() => {
    if (location.hash) void navigate("/welcome", { replace: true });
  }, [location.hash, navigate]);

  const { status } = session;
  useEffect(() => {
    if (!token) {
      setState("none");
      return;
    }
    if (status !== "signedIn") return;
    // A person with an account has access already: the answer is `member` for every token.
    let cancelled = false;
    void api("/api/muni-invitations/lookup", { method: "POST", json: { token } })
      .then(() => {
        if (cancelled) return;
        clearPendingMuniInvitation();
        setState("member");
      })
      .catch(() => !cancelled && setState("failed"));
    return () => {
      cancelled = true;
    };
  }, [token, status]);

  const signIn = async () => {
    setStarting(true);
    setProblem(null);
    try {
      // The sign-in carries the token, and a refused sign-in ends on `/join`.
      await startSignIn("/");
    } catch (error) {
      setStarting(false);
      setProblem(
        error instanceof OfflineError
          ? t("signIn.offline")
          : error instanceof ApiError && error.status === 429
            ? t("signIn.tooManyAttempts")
            : t("signIn.error.generic"),
      );
    }
  };

  let body: ReactNode;
  if (!token && state === "none") {
    body = (
      <>
        <p role="alert" className="message">
          {t("welcome.none")}
        </p>
        <Link href="/" className="button button-secondary">
          {t("welcome.home")}
        </Link>
      </>
    );
  } else if (state === "member") {
    body = (
      <>
        <p role="status">{t("welcome.member")}</p>
        <Link href="/" className="button">
          {t("welcome.home")}
        </Link>
      </>
    );
  } else if (state === "failed") {
    body = (
      <p role="alert" className="message message-error">
        {t("join.failed")}
      </p>
    );
  } else if (status === "signedOut") {
    body = (
      <>
        <p>{t("welcome.signIn")}</p>
        <Button className="button" onPress={() => void signIn()} isPending={starting}>
          {t("welcome.signInButton")}
        </Button>
        <p role="alert" className="message message-error">
          {problem}
        </p>
      </>
    );
  } else {
    body = <p role="status">{t("welcome.checking")}</p>;
  }

  return <Page title={t("welcome.title")}>{body}</Page>;
}

/** `/welcome`: keeps the token first. No session is needed. */
export function WelcomeRoute({ children }: { children: ReactNode }) {
  useMuniInvitationFromFragment();
  return children;
}
