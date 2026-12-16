import type { MuniInvitationEntry } from "@muni/shared";
import { useCallback, useEffect, useState } from "react";
import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import {
  createMuniInvitation,
  getMuniInvitations,
  OfflineError,
  overLimitOf,
  revokeMuniInvitation,
  useOffline,
} from "../api";
import { useSession } from "../session";
import { announce } from "./announcer";
import { Icon } from "./icon";
import { OverLimitDialog } from "./over-limit-dialog";

/** The device's share menu where there is one, otherwise the clipboard. */
async function shareLink(text: string): Promise<"shared" | "copied" | "failed"> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "shared";
      // Fall back to the clipboard below.
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

/**
 * "Invite to Muni" on the admin page (feature 7b US5, contracts/screens.md "2. Invite to Muni"): a
 * one-time link that is not tied to a list, sent through the device's share menu, and the links that
 * still work with "Revoke". The token is in the answer of the creation only, and the link is built
 * here; it is never kept or logged. Everything needs a connection.
 */
export function MuniInvitations() {
  const { t, i18n } = useTranslation();
  const { me } = useSession();
  const offline = useOffline();
  const [links, setLinks] = useState<MuniInvitationEntry[] | "offline" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState<{ users: number; limit: number } | null>(null);
  const [revoking, setRevoking] = useState<MuniInvitationEntry | null>(null);

  const load = useCallback(async () => {
    try {
      setLinks(await getMuniInvitations());
    } catch (failure) {
      setLinks(failure instanceof OfflineError ? "offline" : "failed");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, offline]);

  const formatDate = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short" }).format(ms);

  const create = async (confirmOverLimit: boolean) => {
    setProblem(null);
    setBusy(true);
    try {
      const created = await createMuniInvitation(confirmOverLimit);
      setOver(null);
      const link = `${window.location.origin}/welcome#${created.token}`;
      const outcome = await shareLink(
        t("admin.muniInvitations.shareText", { name: me?.displayName ?? "", link }),
      );
      if (outcome === "copied") announce(t("admin.muniInvitations.copied"));
      if (outcome === "failed") setProblem(t("admin.muniInvitations.shareFailed"));
      await load();
    } catch (failure) {
      const numbers = overLimitOf(failure);
      if (numbers) setOver(numbers);
      else {
        setOver(null);
        const text = t(
          failure instanceof OfflineError ? "admin.offline" : "admin.muniInvitations.failed",
        );
        setProblem(text);
        announce(text);
      }
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    const entry = revoking;
    setRevoking(null);
    if (!entry) return;
    try {
      await revokeMuniInvitation(entry.id);
      announce(t("admin.muniInvitations.revoked"));
    } catch (failure) {
      setProblem(
        t(failure instanceof OfflineError ? "admin.offline" : "admin.muniInvitations.failed"),
      );
    }
    await load();
  };

  return (
    <section className="card" aria-labelledby="muni-invitations-heading">
      <h2 id="muni-invitations-heading" className="section-heading">
        <Icon name="personAdd" />
        {t("admin.muniInvitations.heading")}
      </h2>
      <p className="muted">{t("admin.muniInvitations.description")}</p>
      <Button className="button" onPress={() => void create(false)} isPending={busy}>
        {t("admin.muniInvitations.create")}
      </Button>
      <p role="alert" className="message message-error">
        {problem}
      </p>

      <h3 id="muni-links-heading">{t("admin.muniInvitations.listHeading")}</h3>
      {links === "offline" ? (
        <p className="muted">{t("admin.offline")}</p>
      ) : links === "failed" ? (
        <p className="message message-error">{t("admin.loadFailed")}</p>
      ) : links && links.length === 0 ? (
        <p className="muted">{t("admin.muniInvitations.none")}</p>
      ) : links ? (
        <ul className="invitations" aria-labelledby="muni-links-heading">
          {links.map((link) => (
            <li key={link.id} className="invitation-row">
              <span>
                {t("admin.muniInvitations.entry", {
                  created: formatDate(link.createdAt),
                  expires: formatDate(link.expiresAt),
                })}
              </span>
              <Button
                className="button button-secondary"
                aria-label={t("admin.muniInvitations.revokeLabel", {
                  created: formatDate(link.createdAt),
                })}
                onPress={() => setRevoking(link)}
              >
                {t("admin.muniInvitations.revoke")}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <Modal
        className="modal"
        isDismissable
        isOpen={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
      >
        <Dialog role="alertdialog" className="dialog">
          <Heading slot="title">{t("admin.muniInvitations.revoke.confirmTitle")}</Heading>
          <p>{t("admin.muniInvitations.revoke.confirmBody")}</p>
          <div className="actions">
            <Button className="button button-secondary" onPress={() => setRevoking(null)}>
              {t("common.cancel")}
            </Button>
            <Button className="button button-danger" onPress={() => void revoke()}>
              {t("admin.muniInvitations.revoke.confirm")}
            </Button>
          </div>
        </Dialog>
      </Modal>

      <OverLimitDialog
        numbers={over}
        action="goOn"
        onCancel={() => setOver(null)}
        onConfirm={() => void create(true)}
      />
    </section>
  );
}
