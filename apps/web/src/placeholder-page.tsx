import { versionResponse } from "@muni/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** Fetches the running version from `/api/version`, parsed with the shared schema. */
function useVersion(): string | undefined {
  const [version, setVersion] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/version", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: unknown) => setVersion(versionResponse.parse(body).version))
      .catch(() => {
        // The version is informational; the page works without it.
      });
    return () => controller.abort();
  }, []);
  return version;
}

export function PlaceholderPage() {
  const { t } = useTranslation();
  const version = useVersion();

  return (
    <main className="placeholder">
      <h1>{t("app.name")}</h1>
      <p>{t("placeholder.comingSoon")}</p>
      <p className="version" aria-live="polite">
        {version ? t("placeholder.version", { version }) : t("placeholder.versionLoading")}
      </p>
    </main>
  );
}
