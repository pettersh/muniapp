import {
  codePoints,
  runByMaxLength,
  unbackedRequestLimit,
  userLimitMax,
  userLimitMin,
  type InstallationSettings,
} from "@muni/shared";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, Form, Input, Label, Switch, Text, TextField } from "react-aria-components";
import { useTranslation } from "react-i18next";
import {
  getInstallationSettings,
  OfflineError,
  updateInstallationSettings,
  useOffline,
} from "../api";
import { announce } from "./announcer";
import { Icon } from "./icon";

/**
 * "Invite-only settings" on the admin page (feature 7b contracts/screens.md "3. Invite-only
 * settings"): the user limit, the switch for requests without an invitation, and the "Run by" text.
 * The limit and the text are saved with their own "Save"; the switch saves at once and announces
 * the result. Changing them never touches a user or a request. Everything needs a connection.
 */
export function InviteOnlySettings({
  unbackedOpen,
  onChanged,
}: {
  /** Open requests without a backer, for "n of 10 such requests waiting". */
  unbackedOpen: number;
  /** Called after a change, so the page can show the new numbers. */
  onChanged?: () => void;
}) {
  const { t } = useTranslation();
  const offline = useOffline();
  const [settings, setSettings] = useState<InstallationSettings | "offline" | "failed" | null>(
    null,
  );
  const [limit, setLimit] = useState("");
  const [runBy, setRunBy] = useState("");
  const [limitError, setLimitError] = useState<string | null>(null);
  const [runByError, setRunByError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"limit" | "runBy" | "switch" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const apply = useCallback((value: InstallationSettings) => {
    setSettings(value);
    setLimit(String(value.userLimit));
    setRunBy(value.runBy ?? "");
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await getInstallationSettings());
    } catch (failure) {
      setSettings(failure instanceof OfflineError ? "offline" : "failed");
    }
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load, offline]);

  const save = async (
    which: "limit" | "runBy" | "switch",
    changes: Parameters<typeof updateInstallationSettings>[0],
    saved: string,
  ) => {
    setProblem(null);
    setBusy(which);
    try {
      apply(await updateInstallationSettings(changes));
      announce(saved);
      onChanged?.();
    } catch (failure) {
      const text = t(failure instanceof OfflineError ? "admin.offline" : "admin.settings.failed");
      setProblem(text);
      // The page reloads itself when the connection changes, which can remove the message above.
      announce(text);
      // A switch that did not save goes back to what the server has.
      void load();
    } finally {
      setBusy(null);
    }
  };

  const saveLimit = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(limit);
    if (!/^\d+$/.test(limit.trim()) || value < userLimitMin || value > userLimitMax) {
      setLimitError(t("admin.settings.userLimitInvalid"));
      return;
    }
    setLimitError(null);
    void save("limit", { userLimit: value }, t("admin.settings.saved"));
  };

  const saveRunBy = (event: FormEvent) => {
    event.preventDefault();
    if (codePoints(runBy.trim()) > runByMaxLength) {
      setRunByError(t("admin.settings.runByTooLong"));
      return;
    }
    setRunByError(null);
    void save("runBy", { runBy: runBy.trim() }, t("admin.settings.saved"));
  };

  const ready = settings !== null && typeof settings === "object";

  return (
    <section className="card" aria-labelledby="invite-settings-heading">
      <h2 id="invite-settings-heading" className="section-heading">
        <Icon name="settings" />
        {t("admin.settings.heading")}
      </h2>
      {settings === "offline" ? <p className="muted">{t("admin.offline")}</p> : null}
      {settings === "failed" ? (
        <p className="message message-error">{t("admin.loadFailed")}</p>
      ) : null}
      {ready ? (
        <>
          <Form onSubmit={saveLimit} validationBehavior="aria" className="settings-field">
            <TextField
              value={limit}
              onChange={setLimit}
              isInvalid={limitError !== null}
              className="field"
            >
              <Label>{t("admin.settings.userLimit")}</Label>
              <Input className="input" inputMode="numeric" autoComplete="off" />
              <Text slot="description">{t("admin.settings.users", { count: settings.users })}</Text>
            </TextField>
            <Button type="submit" className="button" isPending={busy === "limit"}>
              {t("common.save")}
            </Button>
          </Form>
          <p role="alert" className="message message-error">
            {limitError}
          </p>

          <Switch
            className="switch"
            isSelected={settings.unbackedRequests}
            isDisabled={busy === "switch"}
            onChange={(on) =>
              void save(
                "switch",
                { unbackedRequests: on },
                t(on ? "admin.settings.unbackedOn" : "admin.settings.unbackedOff"),
              )
            }
          >
            <span className="switch-track" aria-hidden="true" />
            {t("admin.settings.unbacked")}
          </Switch>
          <p className="muted">
            {t("admin.settings.unbackedOpen", {
              count: unbackedOpen,
              max: unbackedRequestLimit,
            })}
          </p>

          <Form onSubmit={saveRunBy} validationBehavior="aria" className="settings-field">
            <TextField
              value={runBy}
              onChange={setRunBy}
              isInvalid={runByError !== null}
              className="field"
            >
              <Label>{t("admin.settings.runBy")}</Label>
              <Input className="input" autoComplete="off" />
              <Text slot="description">{t("admin.settings.runByHint")}</Text>
            </TextField>
            <Button type="submit" className="button" isPending={busy === "runBy"}>
              {t("common.save")}
            </Button>
          </Form>
          <p role="alert" className="message message-error">
            {runByError ?? problem}
          </p>
        </>
      ) : null}
    </section>
  );
}
