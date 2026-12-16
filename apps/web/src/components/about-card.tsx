import { aboutResponse, lenient, type AboutResponse } from "@muni/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getAbout } from "../api";
import { Icon } from "./icon";

/** The last answer of `GET /api/about`, kept so "About this Muni" shows offline too. */
export const aboutStorageKey = "muni.about";

/** Read leniently, like the live answer: a field a newer version stored is dropped. */
const storedSchema = lenient(aboutResponse);

function storedAbout(): AboutResponse | null {
  try {
    const raw = localStorage.getItem(aboutStorageKey);
    const parsed = raw ? storedSchema.safeParse(JSON.parse(raw)) : null;
    return parsed?.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * "About this Muni", at the bottom of Settings (feature 7b contracts/screens.md "Settings"): that
 * Muni is by invitation only, who the administrator is, and the "Run by" text if it is set. The
 * administrator's name goes only to signed-in users (FR-003). Offline, it shows the last answer it
 * got, or leaves the name out.
 */
export function AboutCard() {
  const { t } = useTranslation();
  const [about, setAbout] = useState<AboutResponse | null>(storedAbout);

  useEffect(() => {
    void getAbout()
      .then((answer) => {
        setAbout(answer);
        try {
          localStorage.setItem(aboutStorageKey, JSON.stringify(answer));
        } catch {
          // Storage may be unavailable; the answer still shows for this visit.
        }
      })
      .catch(() => undefined);
  }, []);

  return (
    <section className="card" aria-labelledby="about-heading">
      <h2 id="about-heading" className="section-heading">
        <Icon name="personShield" />
        {t("settings.about.heading")}
      </h2>
      <p>
        {about?.adminName
          ? t("settings.about.body", { name: about.adminName })
          : t("settings.about.bodyNoName")}
      </p>
      {about?.runBy ? <p className="run-by">{about.runBy}</p> : null}
    </section>
  );
}
