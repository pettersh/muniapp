import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../api";
import { Allowlist } from "../components/allowlist";
import { Page } from "../components/page";

/** The administrator's page (US6), with the allowlist since feature 4 (ADR-024). The server decides: anyone else gets 403 and "not available". */
export function AdminPage() {
  const { t } = useTranslation();
  const [state, setState] = useState<"loading" | "ok" | "forbidden" | "failed">("loading");

  useEffect(() => {
    api("/api/admin")
      .then(() => setState("ok"))
      .catch((error: unknown) =>
        setState(error instanceof ApiError && error.status === 403 ? "forbidden" : "failed"),
      );
  }, []);

  return (
    <Page title={t("admin.title")} back="/">
      <div role="status">
        {state === "loading" ? <p>{t("common.loading")}</p> : null}
        {state === "ok" ? <p>{t("admin.moreToCome")}</p> : null}
        {state === "forbidden" ? <p>{t("admin.notAvailable")}</p> : null}
        {state === "failed" ? <p>{t("signIn.error.unavailable")}</p> : null}
      </div>
      {state === "ok" ? <Allowlist /> : null}
    </Page>
  );
}
