import { useEffect, useState } from "react";
import { Link } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "../api";
import { Page } from "../components/page";

/** The administrator's page (US6). The server decides: anyone else gets 403 and "not available". */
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
    <Page title={t("admin.title")}>
      <div role="status">
        {state === "loading" ? <p>{t("common.loading")}</p> : null}
        {state === "ok" ? <p>{t("admin.moreToCome")}</p> : null}
        {state === "forbidden" ? <p>{t("admin.notAvailable")}</p> : null}
        {state === "failed" ? <p>{t("signIn.error.unavailable")}</p> : null}
      </div>
      <Link href="/" className="link">
        {t("common.backHome")}
      </Link>
    </Page>
  );
}
