import { meResponse, supportedLanguages, updateMeRequest, type Language } from "@muni/shared";
import { useEffect, useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  DialogTrigger,
  Form,
  Heading,
  Input,
  Label,
  Link,
  Modal,
  Radio,
  RadioGroup,
  Switch,
  Text,
  TextField,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { api } from "../api";
import { AboutCard } from "../components/about-card";
import { Icon } from "../components/icon";
import { InstallSettingsCard } from "../components/install-settings-card";
import { NotificationsCard } from "../components/notifications-card";
import { Page } from "../components/page";
import { Avatar } from "../components/profile-header";
import { save } from "../lists/save";
import { unsubscribeHere } from "../notifications/subscribe";
import { languageInUse, useSession } from "../session";
import { updateSettings } from "../store/changes";
import { signOutLocal } from "../store/owner";
import { useSettings } from "../store/queries";
import { stopLive } from "../store/live";
import { idle, stopSync } from "../store/sync";
import { useSyncStatus, type SyncStatus } from "../store/sync-status";

type Message = { kind: "status" | "error"; text: string } | null;

function useSyncStatusText(status: SyncStatus): string {
  const { t } = useTranslation();
  if (status.kind === "offline") {
    return status.count > 0
      ? `${t("sync.offline")}. ${t("sync.pending", { count: status.count })}`
      : t("sync.offline");
  }
  if (status.kind === "pending") return t("sync.pending", { count: status.count });
  return t("sync.synced");
}

/**
 * Settings: display name, language, "Confirm before deleting" (UX-08), the sync status (UX-07),
 * sign out, and sign out on all devices. Signing out with changes waiting asks first (FR-035). It is
 * reached from the profile menu, and each section has an icon (feature 3b research R8).
 */
export function SettingsPage() {
  const { t } = useTranslation();
  const session = useSession();
  const me = session.me;
  const settings = useSettings();
  const syncStatus = useSyncStatus();
  const syncText = useSyncStatusText(syncStatus);
  const waiting = syncStatus.kind === "synced" ? 0 : syncStatus.count;
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [name, setName] = useState(me?.displayName ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);

  useEffect(() => {
    if (me) setName(me.displayName);
  }, [me]);

  if (!me) return null;

  const saveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);
    const parsed = updateMeRequest.safeParse({ displayName: name });
    if (!parsed.success) {
      const tooLong = parsed.error.issues.some((issue) => issue.code === "too_big");
      setNameError(t(tooLong ? "validation.displayName.tooLong" : "validation.displayName.empty"));
      return;
    }
    setNameError(null);
    try {
      session.setMe(meResponse.parse(await api("/api/me", { method: "PATCH", json: parsed.data })));
      setMessage({ kind: "status", text: t("settings.displayName.saved") });
    } catch {
      setMessage({ kind: "error", text: t("settings.saveFailed") });
    }
  };

  const saveLanguage = async (value: string) => {
    const language = value as Language;
    setMessage(null);
    try {
      const updated = meResponse.parse(
        await api("/api/me", { method: "PATCH", json: { language } }),
      );
      session.setMe(updated);
      setMessage({ kind: "status", text: t("settings.language.saved", { lng: language }) });
    } catch {
      setMessage({ kind: "error", text: t("settings.saveFailed") });
    }
  };

  const signOut = async (everywhere: boolean) => {
    // Nothing more is sent, and the user's lists, tasks and waiting changes leave the device.
    stopLive();
    stopSync();
    await idle();
    // This device stops getting notifications; the server drops its row with the session
    // (feature 6 research R9), so the server is not waited for.
    await unsubscribeHere().catch(() => null);
    try {
      await api(everywhere ? "/api/auth/revoke-sessions" : "/api/auth/sign-out", {
        method: "POST",
        json: {},
        redirectOnUnauthorized: false,
      });
    } catch {
      // Signed out or not, the user leaves; a session that remains expires on its own.
    }
    await signOutLocal().catch(() => undefined);
    // The page that needs a session then sends the user to /sign-in.
    session.clear({ signedOutByUser: true });
  };

  return (
    <Page title={t("settings.title")} back="/">
      <p role="status" className="message">
        {message?.kind === "status" ? message.text : null}
      </p>
      <p role="alert" className="message message-error">
        {message?.kind === "error" ? message.text : null}
      </p>

      <section className="card" aria-labelledby="profile-heading">
        <h2 id="profile-heading" className="section-heading">
          <Icon name="person" />
          {t("settings.profile")}
        </h2>
        <div className="profile">
          <Avatar me={me} />
          <div className="profile-text">
            <span className="profile-name">{me.displayName}</span>
            <span className="profile-email">{me.email}</span>
          </div>
        </div>
        <Form onSubmit={(event) => void saveName(event)} validationBehavior="aria" className="form">
          <TextField
            value={name}
            onChange={setName}
            isInvalid={nameError !== null}
            className="field"
            name="displayName"
            aria-describedby={nameError ? "name-error" : undefined}
          >
            <Label>{t("settings.displayName")}</Label>
            <Text slot="description">{t("settings.displayName.description")}</Text>
            <Input className="input" />
          </TextField>
          <p role="alert" id="name-error" className="message message-error">
            {nameError}
          </p>
          <Button type="submit" className="button">
            {t("settings.displayName.save")}
          </Button>
        </Form>
      </section>

      <section className="card" aria-labelledby="language-heading">
        <h2 id="language-heading" className="section-heading">
          <Icon name="localLanguage" />
          {t("settings.language")}
        </h2>
        <RadioGroup
          value={languageInUse(me)}
          onChange={(value) => void saveLanguage(value)}
          className="radio-group"
          aria-labelledby="language-heading"
        >
          {supportedLanguages.map((language) => (
            <Radio key={language} value={language} className="radio" lang={language}>
              {t(`language.${language}`)}
            </Radio>
          ))}
        </RadioGroup>
      </section>

      <section className="card" aria-labelledby="lists-heading">
        <h2 id="lists-heading" className="section-heading">
          <Icon name="delete" />
          {t("settings.lists")}
        </h2>
        <Switch
          isSelected={settings.confirmDelete}
          onChange={(value) => void save(updateSettings(value))}
          className="switch"
          aria-describedby="confirm-delete-description"
        >
          <span className="switch-track" aria-hidden="true" />
          {t("settings.confirmDelete")}
        </Switch>
        <p id="confirm-delete-description" className="muted">
          {t("settings.confirmDelete.description")}
        </p>
      </section>

      <NotificationsCard />

      <InstallSettingsCard />

      <section className="card" aria-labelledby="sync-heading">
        <h2 id="sync-heading" className="section-heading">
          <Icon name="arrowSync" />
          {t("settings.sync")}
        </h2>
        <p data-testid="sync-status" data-kind={syncStatus.kind}>
          {syncText}
        </p>
      </section>

      <section className="card" aria-labelledby="session-heading">
        <h2 id="session-heading" className="visually-hidden">
          {t("settings.session")}
        </h2>
        <div className="stack">
          <Button
            className="row-button"
            onPress={() => (waiting > 0 ? setConfirmSignOut(true) : void signOut(false))}
          >
            <Icon name="signOut" />
            {t("settings.signOut")}
          </Button>
          <Modal
            className="modal"
            isDismissable
            isOpen={confirmSignOut}
            onOpenChange={setConfirmSignOut}
          >
            <Dialog role="alertdialog" className="dialog">
              <Heading slot="title">{t("settings.signOut.pendingTitle")}</Heading>
              <p>{t("settings.signOut.pendingBody", { count: waiting })}</p>
              <div className="actions">
                <Button
                  className="button button-secondary"
                  onPress={() => setConfirmSignOut(false)}
                >
                  {t("settings.cancel")}
                </Button>
                <Button
                  className="button button-danger"
                  onPress={() => {
                    setConfirmSignOut(false);
                    void signOut(false);
                  }}
                >
                  {t("settings.signOut.pendingConfirm")}
                </Button>
              </div>
            </Dialog>
          </Modal>
          <DialogTrigger>
            <Button className="row-button">
              <Icon name="signOut" />
              {t("settings.signOutEverywhere")}
            </Button>
            <Modal className="modal" isDismissable>
              <Dialog role="alertdialog" className="dialog">
                {({ close }) => (
                  <>
                    <Heading slot="title">{t("settings.signOutEverywhere.confirmTitle")}</Heading>
                    <p>{t("settings.signOutEverywhere.confirmBody")}</p>
                    {waiting > 0 ? (
                      <p className="message-error">
                        {t("settings.signOut.pendingBody", { count: waiting })}
                      </p>
                    ) : null}
                    <div className="actions">
                      <Button className="button button-secondary" onPress={close}>
                        {t("settings.cancel")}
                      </Button>
                      <Button
                        className="button button-danger"
                        onPress={() => {
                          close();
                          void signOut(true);
                        }}
                      >
                        {t("settings.signOutEverywhere.confirm")}
                      </Button>
                    </div>
                  </>
                )}
              </Dialog>
            </Modal>
          </DialogTrigger>
        </div>
        <p className="muted">{t("settings.signOutEverywhere.description")}</p>
      </section>

      <section className="card" aria-labelledby="account-heading">
        <h2 id="account-heading" className="section-heading">
          <Icon name="person" />
          {t("settings.account")}
        </h2>
        <Link href="/settings/delete-account" className="row-button row-button-danger">
          <Icon name="delete" />
          {t("deleteAccount.title")}
        </Link>
      </section>

      <AboutCard />
    </Page>
  );
}
