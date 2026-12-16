import { handoffRedeemRequest, handoffStatusResponse } from "@muni/shared";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, Form, Input, Label, Text, TextField } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { api, ApiError, OfflineError } from "../api";
import { endSignIn, signInInProgress } from "../sign-in-flow";

/**
 * The code field for the sign-in handoff (research R3). When the app becomes visible again during a
 * sign-in, it asks the server how the sign-in went. If Microsoft's callback landed in another cookie
 * store, it shows a field for the 6-digit code that page showed.
 */
export function CodeEntry({ onSignedIn }: { onSignedIn: (returnTo: string) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [needed, setNeeded] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    const returnTo = signInInProgress();
    if (returnTo === null) return;
    try {
      const { state } = handoffStatusResponse.parse(
        await api("/api/auth/handoff/status", { redirectOnUnauthorized: false }),
      );
      if (state === "code_needed") setNeeded(true);
      if (state === "join") {
        // The sign-in was refused because the person has no account: the server has set this
        // browser's join pass, and the join page goes on from there (feature 7b research R3).
        endSignIn();
        void navigate("/join", { replace: true });
        return;
      }
      if (state === "none") {
        endSignIn();
        // The sign-in may have finished in this browser: go on if there is a session.
        try {
          await api("/api/me", { redirectOnUnauthorized: false });
          onSignedIn(returnTo);
        } catch {
          // Not signed in; the sign-in page stays.
        }
      }
    } catch {
      // Offline or unavailable: try again the next time the app becomes visible.
    }
  }, [onSignedIn, navigate]);

  useEffect(() => {
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [check]);

  if (!needed) return null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = handoffRedeemRequest.safeParse({ code: code.replace(/\s/g, "") });
    if (!parsed.success) {
      setError(t("codeEntry.invalidFormat"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/handoff/redeem", {
        method: "POST",
        json: parsed.data,
        redirectOnUnauthorized: false,
      });
      const returnTo = signInInProgress() ?? "/";
      endSignIn();
      onSignedIn(returnTo);
    } catch (failure) {
      if (failure instanceof ApiError && failure.body?.error === "wrong_code") {
        setError(t("codeEntry.wrongCode", { count: failure.body.attemptsLeft ?? 0 }));
      } else if (failure instanceof ApiError && failure.body?.error === "account_blocked") {
        endSignIn();
        setExpired(true);
        setError(t("signIn.error.blocked"));
      } else if (failure instanceof ApiError) {
        endSignIn();
        setExpired(true);
        setError(t("codeEntry.expired"));
      } else if (failure instanceof OfflineError) {
        setError(t("signIn.offline"));
      } else {
        setError(t("signIn.error.generic"));
      }
    } finally {
      setBusy(false);
    }
  };

  if (expired) {
    return (
      <section className="card" aria-labelledby="code-heading">
        <h2 id="code-heading">{t("codeEntry.heading")}</h2>
        <p role="alert" className="message message-error">
          {error}
        </p>
        <Button
          className="button button-secondary"
          onPress={() => {
            setNeeded(false);
            setExpired(false);
            setError(null);
            setCode("");
          }}
        >
          {t("codeEntry.startAgain")}
        </Button>
      </section>
    );
  }

  return (
    <section className="card" aria-labelledby="code-heading">
      <h2 id="code-heading">{t("codeEntry.heading")}</h2>
      <Form onSubmit={submit} validationBehavior="aria" className="form">
        <TextField
          value={code}
          onChange={setCode}
          isInvalid={error !== null}
          autoComplete="one-time-code"
          inputMode="numeric"
          className="field"
        >
          <Label>{t("codeEntry.label")}</Label>
          <Text slot="description">{t("codeEntry.instruction")}</Text>
          <Input className="input input-code" maxLength={7} />
        </TextField>
        <p role="alert" className="message message-error">
          {error}
        </p>
        <Button type="submit" className="button" isPending={busy}>
          {t("codeEntry.submit")}
        </Button>
      </Form>
    </section>
  );
}
