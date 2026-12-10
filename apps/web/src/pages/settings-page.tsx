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
  Text,
  TextField,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { api } from "../api";
import { Page } from "../components/page";
import { UserInitials } from "../components/user-initials";
import { languageInUse, useSession } from "../session";

type Message = { kind: "status" | "error"; text: string } | null;

/** Settings (US4): display name, language, sign out, and sign out on all devices. */
export function SettingsPage() {
  const { t } = useTranslation();
  const session = useSession();
  const me = session.me;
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
    try {
      await api(everywhere ? "/api/auth/revoke-sessions" : "/api/auth/sign-out", {
        method: "POST",
        json: {},
        redirectOnUnauthorized: false,
      });
    } catch {
      // Signed out or not, the user leaves; a session that remains expires on its own.
    }
    // The page that needs a session then sends the user to /sign-in.
    session.clear({ signedOutByUser: true });
  };

  return (
    <Page title={t("settings.title")}>
      <p role="status" className="message">
        {message?.kind === "status" ? message.text : null}
      </p>
      <p role="alert" className="message message-error">
        {message?.kind === "error" ? message.text : null}
      </p>

      <section className="card" aria-labelledby="profile-heading">
        <h2 id="profile-heading">{t("settings.profile")}</h2>
        <p className="profile">
          <UserInitials name={me.displayName} />
          <span>{me.displayName}</span>
        </p>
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
        <h2 id="language-heading">{t("settings.language")}</h2>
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

      <section className="card" aria-labelledby="session-heading">
        <h2 id="session-heading">{t("settings.session")}</h2>
        <div className="actions">
          <Button className="button button-secondary" onPress={() => void signOut(false)}>
            {t("settings.signOut")}
          </Button>
          <DialogTrigger>
            <Button className="button button-secondary">{t("settings.signOutEverywhere")}</Button>
            <Modal className="modal" isDismissable>
              <Dialog role="alertdialog" className="dialog">
                {({ close }) => (
                  <>
                    <Heading slot="title">{t("settings.signOutEverywhere.confirmTitle")}</Heading>
                    <p>{t("settings.signOutEverywhere.confirmBody")}</p>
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

      <nav aria-label={t("settings.title")} className="links">
        {me.isAdmin ? (
          <Link href="/admin" className="link">
            {t("settings.adminLink")}
          </Link>
        ) : null}
        <Link href="/" className="link">
          {t("settings.homeLink")}
        </Link>
      </nav>
    </Page>
  );
}
