import { allowlistEmail, allowlistEmailMaxLength, type AllowlistEntry } from "@muni/shared";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  Form,
  Heading,
  Input,
  Label,
  Modal,
  TextField,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import {
  addToAllowlist,
  ApiError,
  getAllowlist,
  OfflineError,
  overLimitOf,
  removeFromAllowlist,
  useOffline,
} from "../api";
import { announce } from "./announcer";
import { Icon } from "./icon";
import { OverLimitDialog } from "./over-limit-dialog";

/** Why an address was refused, as a translation key. */
function refusal(email: string): string | null {
  if (email.trim() === "") return "allowlist.error.empty";
  if (email.trim().length > allowlistEmailMaxLength) return "allowlist.error.tooLong";
  return allowlistEmail.safeParse(email).success ? null : "allowlist.error.invalid";
}

/**
 * The allowlist on the admin page (feature 4 US6, ADR-024, research R11): the addresses with the
 * date each was added, a field to add one, and "Remove" with a confirmation. A change works at the
 * next sign-in. Everything here needs a connection.
 */
export function Allowlist() {
  const { t, i18n } = useTranslation();
  const offline = useOffline();
  const [entries, setEntries] = useState<AllowlistEntry[] | "offline" | "failed" | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<AllowlistEntry | null>(null);
  // The numbers of a `409 over_limit`: the user limit is soft, so the administrator confirms first
  // (feature 7b FR-024).
  const [over, setOver] = useState<{ users: number; limit: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await getAllowlist());
    } catch (failure) {
      setEntries(failure instanceof OfflineError ? "offline" : "failed");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, offline]);

  const formatDate = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(ms);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void add(false);
  };

  const add = async (confirmOverLimit: boolean) => {
    const problem = refusal(email);
    if (problem) {
      setError(t(problem));
      return;
    }
    setBusy(true);
    try {
      const entry = await addToAllowlist(email, confirmOverLimit);
      setEmail("");
      setError(null);
      setOver(null);
      announce(t("allowlist.added", { email: entry.email }));
      await load();
    } catch (failure) {
      const numbers = overLimitOf(failure);
      if (numbers) {
        setOver(numbers);
        return;
      }
      setOver(null);
      setError(
        t(
          failure instanceof OfflineError
            ? "allowlist.error.offline"
            : failure instanceof ApiError && failure.status === 409
              ? "allowlist.error.listed"
              : failure instanceof ApiError && failure.status === 400
                ? "allowlist.error.invalid"
                : "allowlist.error.failed",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const entry = removing;
    setRemoving(null);
    if (!entry) return;
    try {
      await removeFromAllowlist(entry.id);
      announce(t("allowlist.removed", { email: entry.email }));
    } catch (failure) {
      setError(
        t(failure instanceof OfflineError ? "allowlist.error.offline" : "allowlist.error.failed"),
      );
    }
    await load();
  };

  return (
    <section className="card" aria-labelledby="allowlist-heading">
      <h2 id="allowlist-heading" className="section-heading">
        <Icon name="personShield" />
        {t("allowlist.title")}
      </h2>
      <p className="muted">{t("allowlist.description")}</p>

      <Form onSubmit={submit} validationBehavior="aria" className="allowlist-add">
        <TextField
          value={email}
          onChange={setEmail}
          type="email"
          isInvalid={error !== null}
          className="field"
          aria-describedby={error ? "allowlist-error" : undefined}
        >
          <Label>{t("allowlist.email")}</Label>
          <Input className="input" autoComplete="off" />
        </TextField>
        <Button type="submit" className="button" isPending={busy}>
          {t("allowlist.add")}
        </Button>
      </Form>
      <p role="alert" id="allowlist-error" className="message message-error">
        {error}
      </p>

      {entries === "offline" ? (
        <p className="muted">{t("allowlist.offline")}</p>
      ) : entries === "failed" ? (
        <p className="message message-error">{t("allowlist.error.failed")}</p>
      ) : entries && entries.length === 0 ? (
        <p className="muted">{t("allowlist.none")}</p>
      ) : entries ? (
        <ul className="allowlist" aria-labelledby="allowlist-heading">
          {entries.map((entry) => (
            <li key={entry.id} className="allowlist-row">
              <span className="allowlist-email">{entry.email}</span>
              <span className="muted">
                {t("allowlist.addedAt", { date: formatDate(entry.addedAt) })}
              </span>
              <Button
                className="button button-secondary"
                aria-label={t("allowlist.removeLabel", { email: entry.email })}
                onPress={() => setRemoving(entry)}
              >
                {t("allowlist.remove")}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <Modal
        className="modal"
        isDismissable
        isOpen={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
      >
        <Dialog role="alertdialog" className="dialog">
          <Heading slot="title">
            {t("allowlist.remove.confirmTitle", { email: removing?.email ?? "" })}
          </Heading>
          <p>{t("allowlist.remove.confirmBody")}</p>
          <div className="actions">
            <Button className="button button-secondary" onPress={() => setRemoving(null)}>
              {t("common.cancel")}
            </Button>
            <Button className="button button-danger" onPress={() => void remove()}>
              {t("allowlist.remove.confirm")}
            </Button>
          </div>
        </Dialog>
      </Modal>

      <OverLimitDialog
        numbers={over}
        action="goOn"
        onCancel={() => setOver(null)}
        onConfirm={() => void add(true)}
      />
    </section>
  );
}
