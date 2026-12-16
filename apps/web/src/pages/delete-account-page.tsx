import { useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useOffline } from "../api";
import { Page } from "../components/page";
import { useSession } from "../session";
import { deleteAccount, forgetAccount } from "../store/account";

/**
 * "Delete account" (feature 4 US5, FR-032, research R11): what is deleted, what happens to shared
 * lists, and that it cannot be undone. The button works only once the user has ticked that they
 * understand, and only online. Afterwards nothing of the account is left on the device, and the
 * sign-in page says the account has been deleted.
 */
export function DeleteAccountPage() {
  const { t } = useTranslation();
  const session = useSession();
  const offline = useOffline();
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The deletion could not reach the server. Kept here too, since a background request that does
  // reach it clears the app's offline flag, and the message would then vanish.
  const [unreachable, setUnreachable] = useState(false);

  const remove = async () => {
    setProblem(null);
    setUnreachable(false);
    setBusy(true);
    const result = await deleteAccount();
    if (!result.ok) {
      setBusy(false);
      // Offline, the page says that a connection is needed.
      if (result.reason === "offline") setUnreachable(true);
      else setProblem(t("deleteAccount.failed"));
      return;
    }
    await forgetAccount();
    session.clear({ info: "accountDeleted" });
  };

  return (
    <Page title={t("deleteAccount.title")} back="/settings">
      <div className="card stack">
        <p>{t("deleteAccount.intro")}</p>
        <ul className="explain-list">
          <li>{t("deleteAccount.ownLists")}</li>
          <li>{t("deleteAccount.sharedLists")}</li>
          <li>{t("deleteAccount.tasks")}</li>
          <li>{t("deleteAccount.devices")}</li>
        </ul>
        <p>
          <strong>{t("deleteAccount.final")}</strong>
        </p>
        {offline || unreachable ? (
          <p className="message">{t("deleteAccount.needsConnection")}</p>
        ) : null}
        <label className="check-field">
          <input
            type="checkbox"
            checked={understood}
            onChange={(event) => setUnderstood(event.target.checked)}
          />
          <span>{t("deleteAccount.understand")}</span>
        </label>
        <p role="alert" className="message message-error">
          {problem}
        </p>
        <Button
          className="button button-danger"
          isDisabled={!understood || offline}
          isPending={busy}
          onPress={() => void remove()}
        >
          {t("deleteAccount.confirm")}
        </Button>
      </div>
    </Page>
  );
}
